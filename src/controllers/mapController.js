const { Op } = require("sequelize");
const {
  User,
  Vehicle,
  VehicleType,
  DriverProfile,
  Transporter,
  Delivery,
  Booking,
} = require("../models");
const { emitToUser } = require("../services/realtime");

const ACTIVE_DELIVERY_STATUSES = ["assigned", "picked_up", "in_transit"];

/**
 * Push live GPS to customers tracking this trip, and echo to the driver
 * so simulated / server-side location updates move the driver map too (Uber-like).
 */
async function broadcastDriverLocationToCustomers(driverUserId, latitude, longitude) {
  const at = new Date().toISOString();
  // Driver map: follow server GPS (needed for demos + any non-browser location source).
  emitToUser(driverUserId, "map:location", {
    latitude,
    longitude,
    source: "server",
    last_location_at: at,
  });

  const deliveries = await Delivery.findAll({
    where: {
      driver_user_id: driverUserId,
      status: { [Op.in]: ACTIVE_DELIVERY_STATUSES },
    },
    attributes: ["id", "booking_id", "status"],
    include: [
      {
        model: Booking,
        as: "booking",
        attributes: ["id", "customer_id"],
        required: true,
      },
    ],
    limit: 20,
  });

  for (const delivery of deliveries) {
    const customerId = delivery.booking?.customer_id;
    if (!customerId) continue;
    emitToUser(customerId, "driver:location", {
      booking_id: delivery.booking_id,
      delivery_id: delivery.id,
      delivery_status: delivery.status,
      driver_id: driverUserId,
      latitude,
      longitude,
      last_location_at: at,
    });
  }
}

exports.searchPlaces = async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (q.length < 2) {
      return res.json({ success: true, data: [] });
    }

    const fetchNominatim = async (countryCode) => {
      const params = new URLSearchParams({
        q,
        format: "json",
        addressdetails: "1",
        limit: "6",
      });
      if (countryCode) params.set("countrycodes", countryCode);
      const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
      const resp = await fetch(url, {
        headers: {
          "User-Agent": "LODIT-Logistics/1.0 (https://lodit.co.ke)",
          Accept: "application/json",
          "Accept-Language": "en",
        },
      });
      if (!resp.ok) return [];
      const rows = await resp.json();
      return Array.isArray(rows) ? rows : [];
    };

    let rows = await fetchNominatim("ke");
    if (!rows.length) {
      rows = await fetchNominatim(null);
    }

    const data = rows
      .map((r) => {
        const lat = Number(r.lat);
        const lng = Number(r.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const parts = String(r.display_name || "").split(",").map((s) => s.trim());
        const primary = parts[0] || r.name || q;
        const secondary = parts.slice(1, 4).join(", ");
        return {
          id: String(r.place_id || `${lat},${lng}`),
          primary,
          secondary,
          label: r.display_name || primary,
          latitude: Number(lat.toFixed(7)),
          longitude: Number(lng.toFixed(7)),
        };
      })
      .filter(Boolean);

    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
};

async function syncDriverVehicleLocations(userId, latitude, longitude) {
  const owned = await Transporter.findAll({
    where: { owner_user_id: userId, is_active: true },
    attributes: ["id"],
  });
  const profile = await DriverProfile.findOne({ where: { user_id: userId } });
  const transporterIds = new Set(owned.map((row) => row.id));
  if (profile?.transporter_id) transporterIds.add(profile.transporter_id);

  if (!transporterIds.size) return;

  await Vehicle.update(
    {
      current_latitude: latitude,
      current_longitude: longitude,
    },
    {
      where: {
        transporter_id: { [Op.in]: [...transporterIds] },
        is_active: true,
      },
    }
  );
}

exports.updateMyLocation = async (req, res, next) => {
  try {
    const latitude = Number(req.body.latitude);
    const longitude = Number(req.body.longitude);
    const accuracy_m = req.body.accuracy_m != null ? Number(req.body.accuracy_m) : null;
    const heading = req.body.heading != null ? Number(req.body.heading) : null;
    const speed_mps = req.body.speed_mps != null ? Number(req.body.speed_mps) : null;

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return res.status(400).json({ success: false, message: "latitude and longitude are required" });
    }
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      return res.status(400).json({ success: false, message: "Invalid coordinates" });
    }

    const user = await User.findByPk(req.userId);
    if (!user) return res.status(404).json({ success: false, message: "User not found" });

    const updates = {
      last_latitude: latitude,
      last_longitude: longitude,
      last_location_at: new Date(),
      last_seen_at: new Date(),
    };
    // Fresh GPS while signed in keeps the driver online for matching.
    if (user.role === "driver") {
      updates.is_online = true;
    }
    await user.update(updates);

    if (user.role === "driver") {
      await syncDriverVehicleLocations(user.id, latitude, longitude);
      // Fire-and-forget: customers watching this trip should see the pin move.
      broadcastDriverLocationToCustomers(user.id, latitude, longitude).catch((err) => {
        console.warn("driver location broadcast failed:", err.message);
      });
    }

    return res.json({
      success: true,
      data: {
        id: user.id,
        role: user.role,
        latitude,
        longitude,
        accuracy_m: Number.isFinite(accuracy_m) ? accuracy_m : null,
        heading: Number.isFinite(heading) ? heading : null,
        speed_mps: Number.isFinite(speed_mps) ? speed_mps : null,
        last_location_at: user.last_location_at,
      },
    });
  } catch (error) {
    return next(error);
  }
};

exports.getMapPresence = async (req, res, next) => {
  try {
    const maxAgeMinutes = Number(req.query.max_age_minutes || 30);
    const since = new Date(Date.now() - maxAgeMinutes * 60 * 1000);

    const drivers = await User.findAll({
      where: {
        role: "driver",
        is_active: true,
        account_status: "active",
        last_latitude: { [Op.ne]: null },
        last_longitude: { [Op.ne]: null },
        [Op.or]: [{ is_online: true }, { last_location_at: { [Op.gte]: since } }],
      },
      attributes: [
        "id",
        "full_name",
        "is_online",
        "phone",
        "role",
        "profile_image_url",
        "last_latitude",
        "last_longitude",
        "last_location_at",
      ],
      include: [
        {
          model: DriverProfile,
          as: "driver_profile",
          required: true,
          attributes: ["id", "verification_status", "transporter_id"],
          where: { verification_status: "verified", is_active: true },
        },
      ],
      order: [["last_location_at", "DESC"]],
      limit: 500,
    });

    const driverIds = drivers.map((d) => d.id);
    const vehicleByDriverId = new Map();

    if (driverIds.length) {
      const transporters = await Transporter.findAll({
        where: { owner_user_id: { [Op.in]: driverIds }, is_active: true },
        attributes: ["id", "owner_user_id"],
        include: [
          {
            model: Vehicle,
            as: "vehicles",
            required: false,
            where: { is_active: true },
            attributes: [
              "id",
              "registration_number",
              "make",
              "model",
              "image_url",
              "updated_at",
            ],
            include: [
              {
                model: VehicleType,
                as: "vehicle_type",
                attributes: ["id", "name", "code"],
              },
            ],
          },
        ],
      });

      for (const transporter of transporters) {
        const ownerId = transporter.owner_user_id;
        const vehicles = transporter.vehicles || [];
        if (!vehicles.length) continue;
        // Prefer a vehicle that has an image; otherwise first vehicle.
        const ranked = [...vehicles].sort((a, b) => {
          const aImg = a.image_url ? 1 : 0;
          const bImg = b.image_url ? 1 : 0;
          if (bImg !== aImg) return bImg - aImg;
          const aTime = a.updated_at ? new Date(a.updated_at).getTime() : 0;
          const bTime = b.updated_at ? new Date(b.updated_at).getTime() : 0;
          return bTime - aTime;
        });
        const chosen = ranked[0];
        if (!vehicleByDriverId.has(ownerId) || chosen.image_url) {
          vehicleByDriverId.set(ownerId, chosen);
        }
      }
    }

    const me = await User.findByPk(req.userId, {
      attributes: ["id", "full_name", "phone", "role", "last_latitude", "last_longitude", "last_location_at"],
    });

    return res.json({
      success: true,
      data: {
        me: me
          ? {
              id: me.id,
              full_name: me.full_name,
              role: me.role,
              latitude: me.last_latitude ? Number(me.last_latitude) : null,
              longitude: me.last_longitude ? Number(me.last_longitude) : null,
              last_location_at: me.last_location_at,
            }
          : null,
        drivers: drivers.map((driver) => {
          const vehicle = vehicleByDriverId.get(driver.id) || null;
          return {
            id: driver.id,
            full_name: driver.full_name,
            phone: driver.phone,
            role: driver.role,
            profile_image_url: driver.profile_image_url || null,
            is_online: Boolean(driver.is_online),
            latitude: Number(driver.last_latitude),
            longitude: Number(driver.last_longitude),
            last_location_at: driver.last_location_at,
            vehicle: vehicle
              ? {
                  id: vehicle.id,
                  registration_number: vehicle.registration_number,
                  make: vehicle.make,
                  model: vehicle.model,
                  image_url: vehicle.image_url || null,
                  vehicle_type:
                    vehicle.vehicle_type?.name || vehicle.vehicle_type?.code || null,
                }
              : null,
          };
        }),
        focus: {
          country: "Kenya",
          center: { latitude: 0.0236, longitude: 37.9062 },
          zoom: 6,
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};
