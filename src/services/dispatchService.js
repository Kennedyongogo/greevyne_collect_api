const { Op } = require("sequelize");
const {
  Booking,
  Quote,
  TransportRequest,
  DriverProfile,
  User,
  JobOffer,
  Delivery,
  Notification,
  Vehicle,
  VehicleType,
  Transporter,
  sequelize,
} = require("../models");
const { emitToUser } = require("./realtime");
const { drivingRoute, haversineKm } = require("./geoService");
const { generateOtp } = require("./policy");

const OFFER_TTL_MS = Number(process.env.JOB_OFFER_TTL_SECONDS || 300) * 1000;
const ACTIVE_DELIVERY_STATUSES = ["assigned", "picked_up", "in_transit"];

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function num(value) {
  return value == null ? null : Number(value);
}

function offerDto(offer) {
  return {
    id: offer.id,
    booking_id: offer.booking_id,
    status: offer.status,
    expires_at: offer.expires_at,
    pickup_address_text: offer.pickup_address_text,
    pickup_latitude: num(offer.pickup_latitude),
    pickup_longitude: num(offer.pickup_longitude),
    delivery_address_text: offer.delivery_address_text,
    delivery_latitude: num(offer.delivery_latitude),
    delivery_longitude: num(offer.delivery_longitude),
    cargo_summary: offer.cargo_summary,
    total_amount: num(offer.total_amount),
    currency: offer.currency,
    created_at: offer.created_at,
  };
}

/**
 * Called after a booking is created. Sends the job offer ONLY to the driver the
 * customer picked (the owner of the booked transporter). Offers last 5 minutes.
 * Failures here must not block the booking itself.
 */
async function createOffersForBooking(booking) {
  const quote = await Quote.findByPk(booking.quote_id, {
    include: [{ model: TransportRequest, as: "transport_request" }],
  });
  const request = quote?.transport_request || null;

  const transporter = await Transporter.findByPk(booking.transporter_id, {
    attributes: ["id", "owner_user_id"],
  });
  const driverId = transporter?.owner_user_id || null;
  if (!driverId) return { created: 0, reason: "no_driver_for_booking" };

  const [profile, driver] = await Promise.all([
    DriverProfile.findOne({
      where: { user_id: driverId, verification_status: "verified" },
      attributes: ["user_id"],
    }),
    User.findOne({
      where: { id: driverId, is_active: true, account_status: "active" },
      attributes: ["id"],
    }),
  ]);
  if (!profile || !driver) return { created: 0, reason: "driver_not_verified_or_inactive" };

  const driverIds = [driverId];
  const expiresAt = new Date(Date.now() + OFFER_TTL_MS);
  const cargo = request?.requested_service || "business_freight";

  const created = await JobOffer.bulkCreate(
    driverIds.map((driverId) => ({
      booking_id: booking.id,
      driver_user_id: driverId,
      transporter_id: booking.transporter_id,
      status: "pending",
      expires_at: expiresAt,
      pickup_address_text: request?.pickup_address_text || null,
      pickup_latitude: request?.pickup_latitude ?? null,
      pickup_longitude: request?.pickup_longitude ?? null,
      delivery_address_text: request?.delivery_address_text || null,
      delivery_latitude: request?.delivery_latitude ?? null,
      delivery_longitude: request?.delivery_longitude ?? null,
      cargo_summary: cargo,
      total_amount: booking.total_amount,
      currency: booking.currency || "KES",
    })),
    { ignoreDuplicates: true }
  );

  const title = "New job offer";
  await Notification.bulkCreate(
    created.map((offer) => ({
      user_id: offer.driver_user_id,
      channel: "in_app",
      type: "job_offer",
      title,
      body: `${offer.pickup_address_text || "Pickup"} · ${offer.currency} ${Number(
        offer.total_amount || 0
      ).toLocaleString()}`,
      metadata_json: { offer_id: offer.id, booking_id: offer.booking_id },
      sent_at: new Date(),
    }))
  );

  for (const offer of created) {
    emitToUser(offer.driver_user_id, "job:offer", offerDto(offer));
  }

  return { created: created.length };
}

/** Pending (still open) offers plus accepted jobs that are not finished yet. */
async function listDriverJobs(userId) {
  const now = new Date();

  await JobOffer.update(
    { status: "expired" },
    {
      where: {
        driver_user_id: userId,
        status: "pending",
        expires_at: { [Op.lte]: now },
      },
    }
  );

  const offers = await JobOffer.findAll({
    where: { driver_user_id: userId, status: "pending", expires_at: { [Op.gt]: now } },
    order: [["created_at", "DESC"]],
    limit: 20,
  });

  const accepted = await JobOffer.findAll({
    where: { driver_user_id: userId, status: "accepted" },
    order: [["responded_at", "DESC"]],
    limit: 20,
  });

  const bookingIds = accepted.map((o) => o.booking_id);
  const deliveries = accepted.length
    ? await Delivery.findAll({
        where: {
          driver_user_id: userId,
          booking_id: bookingIds,
          status: ACTIVE_DELIVERY_STATUSES,
        },
        attributes: ["id", "booking_id", "status"],
      })
    : [];
  const deliveryByBooking = new Map(deliveries.map((d) => [d.booking_id, d]));

  const { Payment } = require("../models");
  const paidRows = bookingIds.length
    ? await Payment.findAll({
        where: { booking_id: bookingIds, status: "paid" },
        attributes: ["booking_id"],
      })
    : [];
  const paidBookingIds = new Set(paidRows.map((p) => p.booking_id));

  const active = accepted
    .filter((o) => deliveryByBooking.has(o.booking_id))
    .map((o) => {
      const delivery = deliveryByBooking.get(o.booking_id);
      return {
        ...offerDto(o),
        delivery_id: delivery.id,
        delivery_status: delivery.status,
        payment_status: paidBookingIds.has(o.booking_id) ? "paid" : "unpaid",
      };
    });

  return {
    offers: offers.map(offerDto),
    active,
  };
}

/**
 * Accept an offer. Runs in a transaction and locks the booking row, so when two
 * drivers accept at the same moment only the first one gets the Delivery.
 */
async function acceptOffer(userId, offerId) {
  const result = await sequelize.transaction(async (t) => {
    const offer = await JobOffer.findOne({
      where: { id: offerId, driver_user_id: userId },
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!offer) throw httpError(404, "Job offer not found");

    if (offer.status === "accepted") {
      return { offer, delivery: null, alreadyAccepted: true, takenDriverIds: [] };
    }
    if (offer.status !== "pending") {
      throw httpError(409, "This job has already been taken or is no longer available");
    }
    if (new Date(offer.expires_at) <= new Date()) {
      await offer.update({ status: "expired" }, { transaction: t });
      throw httpError(410, "This job offer has expired");
    }

    const booking = await Booking.findByPk(offer.booking_id, {
      transaction: t,
      lock: t.LOCK.UPDATE,
    });
    if (!booking) throw httpError(404, "Booking not found");

    const existing = await Delivery.findOne({
      where: { booking_id: booking.id },
      transaction: t,
    });
    if (existing) {
      await offer.update({ status: "taken", responded_at: new Date() }, { transaction: t });
      throw httpError(409, "This job has already been taken");
    }

    const delivery = await Delivery.create(
      {
        booking_id: booking.id,
        transporter_id: booking.transporter_id,
        vehicle_id: booking.vehicle_id,
        driver_user_id: userId,
        status: "assigned",
        receiver_otp: generateOtp(),
      },
      { transaction: t }
    );

    const now = new Date();
    await offer.update({ status: "accepted", responded_at: now }, { transaction: t });

    const losers = await JobOffer.findAll({
      where: {
        booking_id: booking.id,
        status: "pending",
        id: { [Op.ne]: offer.id },
      },
      attributes: ["id", "driver_user_id"],
      transaction: t,
    });
    await JobOffer.update(
      { status: "taken", responded_at: now },
      {
        where: { id: losers.map((l) => l.id) },
        transaction: t,
      }
    );

    return {
      offer,
      delivery,
      booking,
      alreadyAccepted: false,
      takenDriverIds: losers.map((l) => l.driver_user_id),
    };
  });

  if (!result.alreadyAccepted) {
    const { offer, booking, takenDriverIds } = result;

    for (const driverId of takenDriverIds) {
      emitToUser(driverId, "job:offer:closed", { offer_id: offer.id, booking_id: booking.id });
    }

    await Notification.create({
      user_id: userId,
      channel: "in_app",
      type: "job_assigned",
      title: "Job assigned",
      body: `${offer.pickup_address_text || "Pickup"} → ${offer.delivery_address_text || "Drop-off"}`,
      metadata_json: { offer_id: offer.id, booking_id: booking.id },
      sent_at: new Date(),
    });

    const customerId = booking.customer_id;
    if (customerId) {
      await Notification.create({
        user_id: customerId,
        channel: "in_app",
        type: "driver_assigned",
        title: "Driver assigned",
        body: "A driver has accepted your move and is heading to pickup.",
        metadata_json: { booking_id: booking.id },
        sent_at: new Date(),
      });
      emitToUser(customerId, "booking:update", { booking_id: booking.id, status: "driver_assigned" });
    }

    for (const driverId of takenDriverIds) {
      emitToUser(driverId, "job:update", { booking_id: booking.id });
    }
    emitToUser(userId, "job:update", { booking_id: booking.id });
  }

  return result;
}

async function declineOffer(userId, offerId) {
  const offer = await JobOffer.findOne({ where: { id: offerId, driver_user_id: userId } });
  if (!offer) throw httpError(404, "Job offer not found");
  if (offer.status === "pending") {
    await offer.update({ status: "declined", responded_at: new Date() });
  }
  return offer;
}

// ---- Routes -------------------------------------------------------------

const ROUTE_TTL_MS = 60 * 1000;
const routeCache = new Map();

function cacheGet(key) {
  const hit = routeCache.get(key);
  if (hit && Date.now() - hit.at < ROUTE_TTL_MS) return hit.value;
  return null;
}

function cacheSet(key, value) {
  routeCache.set(key, { at: Date.now(), value });
  if (routeCache.size > 500) routeCache.delete(routeCache.keys().next().value);
}

function isCoord(p) {
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
}

function coordsOf(offer) {
  return {
    pickup: {
      lat: Number(offer.pickup_latitude),
      lng: Number(offer.pickup_longitude),
      address: offer.pickup_address_text || "Pickup",
    },
    dropoff: {
      lat: Number(offer.delivery_latitude),
      lng: Number(offer.delivery_longitude),
      address: offer.delivery_address_text || "Drop-off",
    },
  };
}

/** One road leg. Falls back to a straight line when OSRM is unavailable. */
async function routeLeg(from, to) {
  const road = await drivingRoute(from.lat, from.lng, to.lat, to.lng);
  if (road?.geometry?.coordinates?.length) {
    return {
      points: road.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      km: road.km,
      minutes: road.duration_minutes,
      steps: road.steps || [],
      provider: "osrm",
    };
  }
  return {
    points: [
      [from.lat, from.lng],
      [to.lat, to.lng],
    ],
    km: Number(haversineKm(from.lat, from.lng, to.lat, to.lng).toFixed(2)),
    minutes: null,
    steps: [],
    provider: "straight",
  };
}

/**
 * Uber-style routing:
 * - Stable corridor geometry for map-matching the vehicle (does not shrink each GPS tick)
 * - Remaining ETA/line from live GPS for the customer/driver HUD
 */
async function buildJobRoute({ from, pickup, dropoff, cacheKey, phase = "to_pickup" }) {
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const value = {
    phase,
    to_pickup: null,
    to_pickup_km: null,
    to_pickup_minutes: null,
    to_pickup_steps: [],
    // Stable pickup → drop-off corridor (vehicle snaps to this after pickup).
    pickup_to_dropoff: null,
    pickup_to_dropoff_km: null,
    pickup_to_dropoff_minutes: null,
    pickup_to_dropoff_steps: [],
    // Remaining live navigation from current GPS (ETA + drawn “ahead” line).
    to_dropoff: null,
    to_dropoff_km: null,
    to_dropoff_minutes: null,
    to_dropoff_steps: [],
    // Alias used by clients for map-matching.
    nav_line: null,
    remaining_km: null,
    remaining_minutes: null,
    provider: null,
  };

  // Corridor is cached separately so GPS movement does not rebuild it every tick.
  const corridorKey =
    isCoord(pickup) && isCoord(dropoff)
      ? `corridor:${pickup.lat.toFixed(5)},${pickup.lng.toFixed(5)}:${dropoff.lat.toFixed(5)},${dropoff.lng.toFixed(5)}`
      : null;
  let corridor = corridorKey ? cacheGet(corridorKey) : null;
  if (!corridor && corridorKey) {
    corridor = await routeLeg(pickup, dropoff);
    cacheSet(corridorKey, corridor);
  }
  if (corridor) {
    value.pickup_to_dropoff = corridor.points;
    value.pickup_to_dropoff_km = corridor.km;
    value.pickup_to_dropoff_minutes = corridor.minutes;
    value.pickup_to_dropoff_steps = corridor.steps;
    value.provider = corridor.provider;
  }

  if (phase === "to_dropoff") {
    value.nav_line = value.pickup_to_dropoff;
    if (isCoord(from) && isCoord(dropoff)) {
      const leg = await routeLeg(from, dropoff);
      value.to_dropoff = leg.points;
      value.to_dropoff_km = leg.km;
      value.to_dropoff_minutes = leg.minutes;
      value.to_dropoff_steps = leg.steps;
      value.remaining_km = leg.km;
      value.remaining_minutes = leg.minutes;
      value.provider = value.provider || leg.provider;
      // If far off the stable corridor, remaining path becomes the snap line.
      if (isCoord(from) && value.pickup_to_dropoff?.length) {
        const nearest = value.pickup_to_dropoff.reduce(
          (best, pt) => {
            const d = haversineKm(from.lat, from.lng, pt[0], pt[1]);
            return d < best.d ? { d, pt } : best;
          },
          { d: Infinity, pt: null }
        );
        if (nearest.d > 0.18) {
          value.nav_line = leg.points;
        }
      }
    }
  } else {
    if (isCoord(from) && isCoord(pickup)) {
      const leg = await routeLeg(from, pickup);
      value.to_pickup = leg.points;
      value.to_pickup_km = leg.km;
      value.to_pickup_minutes = leg.minutes;
      value.to_pickup_steps = leg.steps;
      value.remaining_km = leg.km;
      value.remaining_minutes = leg.minutes;
      value.nav_line = leg.points;
      value.provider = value.provider || leg.provider;
    }
  }

  cacheSet(cacheKey, value);
  return value;
}

function roundKey(from) {
  // ~40 m cells so remaining routes refresh as the driver moves (Uber-like).
  return isCoord(from) ? `${from.lat.toFixed(4)},${from.lng.toFixed(4)}` : "none";
}

function routePhaseForDeliveryStatus(status) {
  return status === "picked_up" || status === "in_transit" ? "to_dropoff" : "to_pickup";
}

/** Driver's route for one of their offers (open or accepted). */
async function getDriverJobRoute(userId, offerId, from) {
  const offer = await JobOffer.findOne({ where: { id: offerId, driver_user_id: userId } });
  if (!offer) throw httpError(404, "Job offer not found");
  if (!["pending", "accepted"].includes(offer.status)) {
    throw httpError(409, "Route is only available for open or accepted jobs");
  }

  const { pickup, dropoff } = coordsOf(offer);
  if (!isCoord(pickup)) throw httpError(422, "Pickup location is not set for this job");

  let phase = "to_pickup";
  if (offer.status === "accepted") {
    const delivery = await Delivery.findOne({
      where: {
        booking_id: offer.booking_id,
        driver_user_id: userId,
        status: { [Op.in]: ACTIVE_DELIVERY_STATUSES },
      },
      attributes: ["status"],
      order: [["created_at", "DESC"]],
    });
    phase = routePhaseForDeliveryStatus(delivery?.status);
  }

  const fromCoord = isCoord(from) ? from : null;
  return buildJobRoute({
    from: fromCoord,
    pickup,
    dropoff: isCoord(dropoff) ? dropoff : null,
    phase,
    cacheKey: `offer:${offer.id}:${phase}:${roundKey(fromCoord)}`,
  });
}

/** Live tracking for the customer's deliveries that are in progress. */
async function getCustomerTracking(customerId) {
  const deliveries = await Delivery.findAll({
    where: { status: { [Op.in]: ACTIVE_DELIVERY_STATUSES } },
    include: [
      {
        model: Booking,
        as: "booking",
        where: { customer_id: customerId },
        attributes: ["id", "vehicle_id", "customer_id", "booking_number"],
      },
    ],
    order: [["created_at", "DESC"]],
    limit: 10,
  });

  return Promise.all(
    deliveries.map(async (delivery) => {
      const booking = delivery.booking;
      const offer = await JobOffer.findOne({
        where: { booking_id: booking.id, status: "accepted" },
        order: [["responded_at", "DESC"]],
      });
      const driver = await User.findByPk(delivery.driver_user_id, {
        attributes: ["id", "full_name", "last_latitude", "last_longitude", "last_location_at"],
      });
      const vehicle = await Vehicle.findByPk(delivery.vehicle_id, {
        attributes: ["id", "make", "model", "registration_number", "image_url"],
        include: [{ model: VehicleType, as: "vehicle_type", attributes: ["code", "name"] }],
      });

      const driverPos =
        driver?.last_latitude != null && driver?.last_longitude != null
          ? { lat: Number(driver.last_latitude), lng: Number(driver.last_longitude) }
          : null;

      const { pickup, dropoff } = offer ? coordsOf(offer) : { pickup: null, dropoff: null };
      const phase = routePhaseForDeliveryStatus(delivery.status);
      const route =
        pickup && isCoord(pickup)
          ? await buildJobRoute({
              from: driverPos,
              pickup,
              dropoff: isCoord(dropoff) ? dropoff : null,
              phase,
              cacheKey: `booking:${booking.id}:${phase}:${roundKey(driverPos)}`,
            })
          : null;

      return {
        booking_id: booking.id,
        booking_number: booking.booking_number || null,
        delivery_id: delivery.id,
        delivery_status: delivery.status,
        // Shown to the customer only, so they can give the code to the receiver.
        receiver_code: delivery.receiver_otp || null,
        driver: {
          id: driver?.id || null,
          full_name: driver?.full_name || "Your driver",
          latitude: driverPos?.lat ?? null,
          longitude: driverPos?.lng ?? null,
          last_location_at: driver?.last_location_at || null,
          vehicle: vehicle
            ? {
                make: vehicle.make,
                model: vehicle.model,
                registration_number: vehicle.registration_number,
                image_url: vehicle.image_url || null,
                vehicle_type_code: vehicle.vehicle_type?.code || null,
                vehicle_type_name: vehicle.vehicle_type?.name || null,
              }
            : null,
        },
        pickup: pickup && isCoord(pickup) ? pickup : null,
        dropoff: dropoff && isCoord(dropoff) ? dropoff : null,
        route,
      };
    })
  );
}

module.exports = {
  httpError,
  createOffersForBooking,
  listDriverJobs,
  acceptOffer,
  declineOffer,
  offerDto,
  getDriverJobRoute,
  getCustomerTracking,
};
