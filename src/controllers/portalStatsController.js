const { Op } = require("sequelize");
const { sequelize } = require("../config/database");
const {
  User,
  DriverProfile,
  Transporter,
  Vehicle,
  VehicleCostProfile,
  VehicleDocument,
  Booking,
  Delivery,
  JobOffer,
  Payment,
  Invoice,
  Review,
  Quote,
  TransportRequest,
  Route,
  PricingRule,
} = require("../models");

const SERVICE_LABELS = {
  household: "Household",
  parcel: "Parcel",
  business_freight: "Freight",
  construction: "Construction",
  agri: "Agri",
};

const ACTIVE_STATUS_LABELS = {
  assigned: "Assigned",
  picked_up: "Picked up",
  in_transit: "In transit",
};

async function activeCommissionPct() {
  const rule = await PricingRule.findOne({
    where: { is_active: true, scope: "global" },
    order: [["updated_at", "DESC"]],
  });
  return num(rule?.commission_pct ?? 8);
}

function driverShareOf(booking, commissionPct) {
  const total = num(booking?.total_amount);
  const commissionFromQuote =
    booking?.quote?.commission_amount != null ? num(booking.quote.commission_amount) : null;
  const commission =
    commissionFromQuote != null ? commissionFromQuote : round2((total * commissionPct) / 100);
  return round2(Math.max(total - commission, 0));
}

function tripKm(delivery) {
  return num(delivery?.booking?.quote?.route?.distance_km);
}

function tripService(delivery) {
  return delivery?.booking?.quote?.transport_request?.requested_service || "business_freight";
}

function deltaPct(current, previous) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 100);
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

function dayKey(d) {
  return new Date(d).toISOString().slice(0, 10);
}

function shortDayLabel(isoDay) {
  const dt = new Date(`${isoDay}T00:00:00Z`);
  return dt.toLocaleDateString("en-KE", { month: "short", day: "numeric" });
}

function build14DaySeries(nowMs) {
  const days = [];
  const map = new Map();
  for (let i = 13; i >= 0; i -= 1) {
    const key = dayKey(nowMs - i * 86400 * 1000);
    const row = { date: key, label: shortDayLabel(key), count: 0, amount: 0 };
    days.push(row);
    map.set(key, row);
  }
  return { days, map };
}

function expiryWarning(label, dateVal) {
  if (!dateVal) return null;
  const ms = new Date(dateVal).getTime() - Date.now();
  const daysLeft = Math.ceil(ms / (86400 * 1000));
  if (daysLeft <= 0) return { label, status: "expired", days_left: daysLeft };
  if (daysLeft <= 30) return { label, status: "expiring_soon", days_left: daysLeft };
  return null;
}

/**
 * GET /api/drivers/me/stats
 * Scoped stats dashboard for the logged-in driver.
 */
exports.getDriverMyStats = async (req, res, next) => {
  try {
    const driverId = req.user.id;
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(now - 7 * 86400 * 1000);
    const startOfPrevWeek = new Date(now - 14 * 86400 * 1000);
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

    const [user, profile, transporter, deliveries, offers, reviews, commissionPct] = await Promise.all([
      User.findByPk(driverId, { attributes: ["id", "profile_image_url"] }),
      DriverProfile.findOne({ where: { user_id: driverId } }),
      Transporter.findOne({ where: { owner_user_id: driverId } }),
      Delivery.findAll({
        where: { driver_user_id: driverId },
        attributes: ["id", "booking_id", "status", "delivered_at", "updated_at", "created_at", "vehicle_id"],
        include: [
          {
            model: Booking,
            as: "booking",
                attributes: ["id", "booking_number", "total_amount"],
            include: [
              {
                model: Quote,
                as: "quote",
                attributes: ["id", "commission_amount", "route_id"],
                include: [
                  {
                    model: TransportRequest,
                    as: "transport_request",
                    attributes: ["pickup_address_text", "delivery_address_text", "requested_service"],
                  },
                  {
                    model: Route,
                    as: "route",
                    attributes: ["distance_km", "duration_minutes"],
                    required: false,
                  },
                ],
              },
              {
                model: Review,
                as: "reviews",
                attributes: ["id", "rating", "comment", "created_at", "reviewee_driver_user_id"],
                required: false,
              },
            ],
          },
        ],
        order: [["created_at", "DESC"]],
      }),
      JobOffer.findAll({
        where: { driver_user_id: driverId },
        attributes: ["id", "status"],
      }),
      Review.findAll({
        where: { reviewee_driver_user_id: driverId },
        attributes: ["id", "rating"],
      }),
      activeCommissionPct(),
    ]);

    const vehicles = transporter
      ? await Vehicle.findAll({
          where: { transporter_id: transporter.id, is_active: true },
          attributes: ["id", "registration_number", "image_url"],
        })
      : [];
    const vehicleIds = vehicles.map((v) => v.id).filter(Boolean);

    const completed = deliveries.filter((d) => d.status === "delivered");
    const active = deliveries.filter((d) => ["assigned", "picked_up", "in_transit"].includes(d.status));
    const failed = deliveries.filter((d) => d.status === "failed");

    let earningsAll = 0;
    let earningsMonth = 0;
    let earningsWeek = 0;
    let earningsToday = 0;
    let earningsPrevWeek = 0;
    let tripsWeek = 0;
    let tripsPrevWeek = 0;
    let kmAll = 0;
    let kmWeek = 0;
    let kmPrevWeek = 0;
    const serviceMap = new Map();

    const { days, map: dayMap } = build14DaySeries(now);

    for (const d of completed) {
      const share = driverShareOf(d.booking, commissionPct);
      const km = tripKm(d);
      const ts = new Date(
        d.delivered_at || d.deliveredAt || d.updated_at || d.updatedAt || d.created_at || d.createdAt
      );
      earningsAll += share;
      kmAll += km;
      if (ts >= startOfMonth) earningsMonth += share;
      if (ts >= startOfWeek) {
        earningsWeek += share;
        tripsWeek += 1;
        kmWeek += km;
      } else if (ts >= startOfPrevWeek) {
        earningsPrevWeek += share;
        tripsPrevWeek += 1;
        kmPrevWeek += km;
      }
      if (ts >= startOfToday) earningsToday += share;
      const row = dayMap.get(dayKey(ts));
      if (row) {
        row.count += 1;
        row.amount = round2(row.amount + share);
      }

      const serviceKey = tripService(d);
      const serviceRow = serviceMap.get(serviceKey) || {
        key: serviceKey,
        label: SERVICE_LABELS[serviceKey] || "Other",
        trips: 0,
        share_kes: 0,
        km: 0,
      };
      serviceRow.trips += 1;
      serviceRow.share_kes = round2(serviceRow.share_kes + share);
      serviceRow.km = round2(serviceRow.km + km);
      serviceMap.set(serviceKey, serviceRow);
    }

    const acceptedOffers = offers.filter((o) => o.status === "accepted").length;
    const declinedOffers = offers.filter((o) => o.status === "declined").length;
    const missedOffers = offers.filter((o) => o.status === "expired" || o.status === "taken").length;
    const openOffers = offers.filter((o) => o.status === "pending").length;
    const respondedOffers = acceptedOffers + declinedOffers;
    const acceptanceRate = respondedOffers ? Math.round((acceptedOffers / respondedOffers) * 100) : 100;
    const completionRate = deliveries.length ? Math.round((completed.length / deliveries.length) * 100) : 0;

    const avgRating = reviews.length
      ? round2(reviews.reduce((s, r) => s + num(r.rating), 0) / reviews.length)
      : profile?.rating_avg != null
        ? Number(profile.rating_avg)
        : 0;

    const complianceWarnings = [];
    if (profile) {
      const w1 = expiryWarning("Driver licence", profile.license_expiry_date);
      const w2 = expiryWarning("Goods licence", profile.goods_license_expires_at);
      if (w1) complianceWarnings.push(w1);
      if (w2) complianceWarnings.push(w2);
    }
    const plateById = new Map(vehicles.map((v) => [v.id, v.registration_number]));
    const [vehicleDocs, costProfiles, anyVehicleDocs] = await Promise.all([
      vehicleIds.length
        ? VehicleDocument.findAll({
            where: {
              vehicle_id: vehicleIds,
              document_type: ["insurance", "inspection"],
            },
          })
        : Promise.resolve([]),
      vehicleIds.length
        ? VehicleCostProfile.findAll({
            where: { vehicle_id: vehicleIds },
            attributes: ["vehicle_id", "rate_per_km"],
          })
        : Promise.resolve([]),
      vehicleIds.length
        ? VehicleDocument.findAll({
            where: { vehicle_id: vehicleIds },
            attributes: ["id", "vehicle_id"],
          })
        : Promise.resolve([]),
    ]);
    for (const doc of vehicleDocs) {
      const name = doc.document_type === "inspection" ? "NTSA inspection" : "Vehicle insurance";
      const w = expiryWarning(`${name} (${plateById.get(doc.vehicle_id)})`, doc.expires_at);
      if (w) complianceWarnings.push(w);
    }

    const hasProfilePhoto = Boolean(user?.profile_image_url);
    const hasVehicle = vehicles.length > 0;
    const hasCostProfile = costProfiles.some((p) => p.rate_per_km != null);
    const hasVehicleImage = vehicles.some((v) => Boolean(v.image_url));
    const hasVehicleDocuments = anyVehicleDocs.length > 0;
    const setupComplete =
      Boolean(profile?.license_number) &&
      hasProfilePhoto &&
      hasVehicle &&
      hasCostProfile &&
      hasVehicleImage &&
      hasVehicleDocuments;
    const verificationStatus = profile?.verification_status || "pending";
    const driverVerified = verificationStatus === "verified";
    const awaitingAdminVerification = setupComplete && verificationStatus === "pending";
    const nextAction = !setupComplete
      ? "complete_setup"
      : verificationStatus === "rejected"
        ? "fix_setup"
        : verificationStatus === "pending"
          ? "await_verification"
          : "ready_for_jobs";

    /* Home teaser: latest 3 completed jobs with customer rating when present. */
    const recentDeliveries = [...completed]
      .sort((a, b) => {
        const ta = new Date(a.delivered_at || a.updated_at || a.created_at).getTime();
        const tb = new Date(b.delivered_at || b.updated_at || b.created_at).getTime();
        return tb - ta;
      })
      .slice(0, 3)
      .map((d) => {
        const reviews = d.booking?.reviews || [];
        const review =
          reviews.find((r) => r.reviewee_driver_user_id === driverId) || reviews[0] || null;
        return {
          id: d.id,
          booking_id: d.booking_id || d.booking?.id || null,
          booking_number: d.booking?.booking_number || "—",
          status: d.status,
          amount: driverShareOf(d.booking, commissionPct),
          trip_total: num(d.booking?.total_amount),
          distance_km: round2(tripKm(d)),
          pickup: d.booking?.quote?.transport_request?.pickup_address_text || "Pickup",
          dropoff: d.booking?.quote?.transport_request?.delivery_address_text || "Drop-off",
          delivered_at: d.delivered_at || d.updated_at || d.created_at,
          created_at: d.created_at,
          rating: review?.rating != null ? Number(review.rating) : null,
          rating_comment: review?.comment || null,
          review_id: review?.id || null,
        };
      });

    res.json({
      success: true,
      data: {
        kpis: {
          earnings_all_kes: round2(earningsAll),
          earnings_month_kes: round2(earningsMonth),
          earnings_week_kes: round2(earningsWeek),
          earnings_today_kes: round2(earningsToday),
          completed_deliveries: completed.length,
          active_deliveries: active.length,
          failed_deliveries: failed.length,
          total_deliveries: deliveries.length,
          acceptance_rate_pct: acceptanceRate,
          completion_rate_pct: completionRate,
          avg_rating: avgRating,
          review_count: reviews.length,
          verification_status: verificationStatus,
        },
        readiness: {
          setup_complete: setupComplete,
          verification_status: verificationStatus,
          driver_verified: driverVerified,
          awaiting_admin_verification: awaitingAdminVerification,
          can_receive_jobs: driverVerified,
          next_action: nextAction,
          has_profile_photo: hasProfilePhoto,
          has_license: Boolean(profile?.license_number),
          has_vehicle: hasVehicle,
          has_cost_profile: hasCostProfile,
          has_vehicle_image: hasVehicleImage,
          has_vehicle_documents: hasVehicleDocuments,
        },
        daily_trend: days,
        compliance_warnings: complianceWarnings,
        recent_deliveries: recentDeliveries,
        analysis: {
          commission_pct: commissionPct,
          week: {
            share_kes: round2(earningsWeek),
            trips: tripsWeek,
            km: round2(kmWeek),
            prev_share_kes: round2(earningsPrevWeek),
            prev_trips: tripsPrevWeek,
            prev_km: round2(kmPrevWeek),
            share_delta_pct: deltaPct(earningsWeek, earningsPrevWeek),
            trips_delta_pct: deltaPct(tripsWeek, tripsPrevWeek),
            km_delta_pct: deltaPct(kmWeek, kmPrevWeek),
          },
          distance: {
            completed_km: round2(kmAll),
            pay_per_km_kes: kmAll > 0 ? round2(earningsAll / kmAll) : 0,
            avg_trip_km: completed.length ? round2(kmAll / completed.length) : 0,
          },
          offers: {
            received: offers.length,
            accepted: acceptedOffers,
            declined: declinedOffers,
            missed: missedOffers,
            open: openOffers,
            acceptance_rate_pct: acceptanceRate,
          },
          services: [...serviceMap.values()].sort((a, b) => b.share_kes - a.share_kes),
          active_job: active[0]
            ? {
                id: active[0].id,
                booking_number: active[0].booking?.booking_number || "—",
                status: active[0].status,
                status_label: ACTIVE_STATUS_LABELS[active[0].status] || active[0].status,
                pickup: active[0].booking?.quote?.transport_request?.pickup_address_text || "Pickup",
                dropoff:
                  active[0].booking?.quote?.transport_request?.delivery_address_text || "Drop-off",
                service:
                  SERVICE_LABELS[tripService(active[0])] || "Freight",
                distance_km: round2(tripKm(active[0])),
              }
            : null,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/bookings/me/stats
 * Scoped stats dashboard for the logged-in customer.
 */
exports.getCustomerMyStats = async (req, res, next) => {
  try {
    const customerId = req.user.id;
    const now = Date.now();

    const since14 = new Date(now - 14 * 86400 * 1000);

    const [bookings, reviews, trendRows] = await Promise.all([
      Booking.findAll({
        where: { customer_id: customerId },
        attributes: [
          "id",
          "booking_number",
          "status",
          "total_amount",
          "insurance_selected",
          "insured_value",
          "insurance_premium",
          "created_at",
        ],
        include: [
          {
            model: Quote,
            as: "quote",
            attributes: ["id"],
            include: [
              {
                model: TransportRequest,
                as: "transport_request",
                attributes: ["pickup_address_text", "delivery_address_text"],
              },
            ],
          },
        ],
        order: [["created_at", "DESC"]],
      }),
      Review.findAll({
        where: { reviewer_user_id: customerId },
        attributes: ["id"],
      }),
      sequelize.query(
        `SELECT DATE(created_at) AS day,
                COUNT(*)::int AS count,
                COALESCE(SUM(total_amount), 0)::float AS amount
           FROM bookings
          WHERE customer_id = :customerId
            AND status <> 'cancelled'
            AND created_at >= :since14
          GROUP BY DATE(created_at)`,
        {
          replacements: { customerId, since14 },
          type: sequelize.QueryTypes.SELECT,
        }
      ),
    ]);

    const bookingIds = bookings.map((b) => b.id);
    const [payments, invoices] = bookingIds.length
      ? await Promise.all([
          Payment.findAll({
            where: { booking_id: { [Op.in]: bookingIds } },
            attributes: ["id", "booking_id", "amount", "status"],
          }),
          Invoice.findAll({
            where: { booking_id: { [Op.in]: bookingIds } },
            attributes: ["id", "booking_id", "vat_amount"],
          }),
        ])
      : [[], []];

    const paidBookingIds = new Set(payments.filter((p) => p.status === "paid").map((p) => p.booking_id));
    const activeBookings = bookings.filter((b) => ["pending_payment", "confirmed", "in_transit"].includes(b.status));
    const completedBookings = bookings.filter((b) => b.status === "completed");
    const cancelledBookings = bookings.filter((b) => b.status === "cancelled");
    const nonCancelled = bookings.filter((b) => b.status !== "cancelled");

    const totalSpend = round2(nonCancelled.reduce((s, b) => s + num(b.total_amount), 0));
    const paidSpend = round2(
      payments.filter((p) => p.status === "paid").reduce((s, p) => s + num(p.amount), 0)
    );
    const unpaidSpend = round2(Math.max(totalSpend - paidSpend, 0));
    const unpaidCount = nonCancelled.filter((b) => !paidBookingIds.has(b.id)).length;

    const totalVat = round2(invoices.reduce((s, i) => s + num(i.vat_amount), 0));
    const insuredBookings = bookings.filter((b) => b.insurance_selected);
    const totalInsuredValue = round2(insuredBookings.reduce((s, b) => s + num(b.insured_value), 0));
    const totalInsurancePremium = round2(
      insuredBookings.reduce((s, b) => s + num(b.insurance_premium), 0)
    );

    const { days, map: dayMap } = build14DaySeries(now);
    for (const row of trendRows || []) {
      const key =
        row.day instanceof Date
          ? row.day.toISOString().slice(0, 10)
          : String(row.day).slice(0, 10);
      const bucket = dayMap.get(key);
      if (bucket) {
        bucket.count = Number(row.count) || 0;
        bucket.amount = round2(row.amount);
      }
    }

    /* Home teaser: latest 3 completed shipments only. */
    const recentBookings = [...completedBookings]
      .sort((a, b) => {
        const ta = new Date(a.created_at || a.createdAt).getTime();
        const tb = new Date(b.created_at || b.createdAt).getTime();
        return tb - ta;
      })
      .slice(0, 3)
      .map((b) => ({
        id: b.id,
        booking_number: b.booking_number,
        status: b.status,
        paid: paidBookingIds.has(b.id),
        insured: Boolean(b.insurance_selected),
        total_amount: num(b.total_amount),
        pickup: b.quote?.transport_request?.pickup_address_text || "Pickup",
        dropoff: b.quote?.transport_request?.delivery_address_text || "Drop-off",
        created_at: b.created_at || b.createdAt,
      }));

    res.json({
      success: true,
      data: {
        kpis: {
          total_spend_kes: totalSpend,
          paid_spend_kes: paidSpend,
          unpaid_spend_kes: unpaidSpend,
          unpaid_count: unpaidCount,
          total_bookings: bookings.length,
          active_bookings: activeBookings.length,
          completed_bookings: completedBookings.length,
          cancelled_bookings: cancelledBookings.length,
          payment_rate_pct: totalSpend ? Math.round((paidSpend / totalSpend) * 100) : 0,
          completion_rate_pct: bookings.length
            ? Math.round((completedBookings.length / bookings.length) * 100)
            : 0,
          insured_bookings: insuredBookings.length,
          total_insured_value_kes: totalInsuredValue,
          total_insurance_premium_kes: totalInsurancePremium,
          total_vat_kes: totalVat,
          invoices_count: invoices.length,
          reviews_given: reviews.length,
        },
        daily_trend: days,
        recent_bookings: recentBookings,
      },
    });
  } catch (error) {
    next(error);
  }
};
