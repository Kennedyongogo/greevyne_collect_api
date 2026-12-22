const { Op } = require("sequelize");
const {
  User,
  DriverProfile,
  Transporter,
  Vehicle,
  VehicleType,
  TransportRequest,
  Quote,
  Booking,
  Delivery,
  Payment,
  Invoice,
  Dispute,
  Review,
  Route,
} = require("../models");
const { drivingRoute } = require("../services/geoService");

const ACTIVE_DELIVERY_STATUSES = ["assigned", "picked_up", "in_transit"];
const ONLINE_WINDOW_MS = 30 * 60 * 1000;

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

const SERVICE_LABEL = {
  household: "Household",
  parcel: "Parcel",
  business_freight: "Business freight",
  construction: "Construction",
  agri: "Agriculture",
};

function deltaPct(current, previous) {
  if (!previous) return current ? 100 : 0;
  return Math.round(((current - previous) / previous) * 100);
}

function sumDays(rows, key) {
  return round2(rows.reduce((sum, row) => sum + num(row[key]), 0));
}

exports.getOperationsOverview = async (req, res, next) => {
  try {
    const now = Date.now();
    const onlineSince = new Date(now - ONLINE_WINDOW_MS);

    const [
      users,
      driverProfiles,
      transporters,
      vehicles,
      vehicleTypes,
      bookings,
      deliveries,
      payments,
      invoices,
      disputes,
      reviews,
    ] = await Promise.all([
      User.findAll({
        attributes: [
          "id",
          "full_name",
          "phone",
          "role",
          "is_active",
          "account_status",
          "is_online",
          "last_latitude",
          "last_longitude",
          "last_location_at",
        ],
      }),
      DriverProfile.findAll({
        attributes: ["user_id", "verification_status", "rating_avg", "rating_count", "is_active"],
      }),
      Transporter.findAll({
        attributes: ["id", "owner_user_id", "display_name"],
      }),
      Vehicle.findAll({
        where: { is_active: true },
        attributes: ["id", "transporter_id", "vehicle_type_id", "make", "model", "registration_number"],
      }),
      VehicleType.findAll({ attributes: ["id", "name", "code"] }),
      Booking.findAll({
        include: [
          {
            model: Quote,
            as: "quote",
            attributes: ["id", "transport_request_id", "route_id"],
            include: [
              {
                model: TransportRequest,
                as: "transport_request",
                attributes: [
                  "pickup_address_text",
                  "pickup_latitude",
                  "pickup_longitude",
                  "delivery_address_text",
                  "delivery_latitude",
                  "delivery_longitude",
                  "requested_service",
                ],
              },
              {
                model: Route,
                as: "route",
                attributes: ["distance_km", "duration_minutes"],
                required: false,
              },
            ],
          },
          { model: User, as: "customer", attributes: ["id", "full_name"] },
        ],
        order: [["created_at", "DESC"]],
      }),
      Delivery.findAll({
        attributes: [
          "id",
          "booking_id",
          "driver_user_id",
          "vehicle_id",
          "status",
          "created_at",
          "updated_at",
          "pickup_confirmed_at",
          "delivered_at",
        ],
      }),
      Payment.findAll({
        attributes: ["id", "booking_id", "amount", "status", "paid_at", "created_at"],
      }),
      Invoice.findAll({
        attributes: ["id", "booking_id", "subtotal", "vat_amount", "total", "status"],
      }),
      Dispute.findAll({
        attributes: ["id", "booking_id", "kind", "status", "approved_amount"],
      }),
      Review.findAll({
        attributes: ["id", "rating", "reviewee_driver_user_id"],
      }),
    ]);

    const userById = new Map(users.map((u) => [u.id, u]));
    const profileByUser = new Map(driverProfiles.map((p) => [p.user_id, p]));
    const typeById = new Map(vehicleTypes.map((vt) => [vt.id, vt]));
    const vehicleById = new Map(vehicles.map((v) => [v.id, v]));
    const transporterByOwner = new Map(transporters.map((t) => [t.owner_user_id, t]));
    const vehicleByTransporter = new Map();
    for (const v of vehicles) {
      if (!vehicleByTransporter.has(v.transporter_id)) vehicleByTransporter.set(v.transporter_id, v);
    }

    // ---- Map: Drivers -------------------------------------------------------
    const driverUsers = users.filter((u) => u.role === "driver" && u.is_active);
    const mapDrivers = driverUsers
      .filter((u) => u.last_latitude != null && u.last_longitude != null)
      .map((u) => {
        const prof = profileByUser.get(u.id);
        const tr = transporterByOwner.get(u.id);
        const veh = tr ? vehicleByTransporter.get(tr.id) : null;
        const vType = veh ? typeById.get(veh.vehicle_type_id) : null;
        const isOnline = Boolean(
          u.is_online || (u.last_location_at && new Date(u.last_location_at) >= onlineSince)
        );
        return {
          id: u.id,
          full_name: u.full_name,
          phone: u.phone,
          latitude: Number(u.last_latitude),
          longitude: Number(u.last_longitude),
          last_location_at: u.last_location_at,
          online: isOnline,
          verification_status: prof?.verification_status || "pending",
          rating_avg: prof?.rating_avg != null ? Number(prof.rating_avg) : null,
          vehicle: veh
            ? {
                registration_number: veh.registration_number,
                make: veh.make,
                model: veh.model,
                vehicle_type: vType?.name || "Vehicle",
              }
            : null,
        };
      });

    // ---- Map: Active deliveries + routes ------------------------------------
    const bookingById = new Map(bookings.map((b) => [b.id, b]));
    const activeDeliveriesRaw = deliveries.filter((d) => ACTIVE_DELIVERY_STATUSES.includes(d.status));
    const activeDeliveries = await Promise.all(
      activeDeliveriesRaw.map(async (d) => {
        const b = bookingById.get(d.booking_id);
        const reqRow = b?.quote?.transport_request;
        const driver = userById.get(d.driver_user_id);
        const veh = vehicleById.get(d.vehicle_id);
        const pLat = reqRow?.pickup_latitude != null ? Number(reqRow.pickup_latitude) : null;
        const pLng = reqRow?.pickup_longitude != null ? Number(reqRow.pickup_longitude) : null;
        const dLat = reqRow?.delivery_latitude != null ? Number(reqRow.delivery_latitude) : null;
        const dLng = reqRow?.delivery_longitude != null ? Number(reqRow.delivery_longitude) : null;

        let geometry = null;
        if (pLat != null && pLng != null && dLat != null && dLng != null) {
          const road = await drivingRoute(pLat, pLng, dLat, dLng).catch(() => null);
          geometry = road?.geometry || {
            type: "LineString",
            coordinates: [
              [pLng, pLat],
              [dLng, dLat],
            ],
          };
        }

        return {
          delivery_id: d.id,
          booking_id: d.booking_id,
          booking_number: b?.booking_number || "—",
          status: d.status,
          total_amount: num(b?.total_amount),
          customer_name: b?.customer?.full_name || "Customer",
          driver: driver
            ? {
                id: driver.id,
                full_name: driver.full_name,
                latitude: driver.last_latitude != null ? Number(driver.last_latitude) : null,
                longitude: driver.last_longitude != null ? Number(driver.last_longitude) : null,
              }
            : null,
          vehicle_reg: veh?.registration_number || null,
          pickup: {
            address: reqRow?.pickup_address_text || "Pickup",
            latitude: pLat,
            longitude: pLng,
          },
          dropoff: {
            address: reqRow?.delivery_address_text || "Drop-off",
            latitude: dLat,
            longitude: dLng,
          },
          geometry,
        };
      })
    );

    // ---- KPIs & Aggregations ------------------------------------------------
    const totalBookings = bookings.length;
    const completedBookings = bookings.filter((b) => b.status === "completed").length;
    const inTransitBookings = bookings.filter((b) => b.status === "in_transit").length;
    const confirmedBookings = bookings.filter((b) => b.status === "confirmed").length;
    const pendingPaymentBookings = bookings.filter((b) => b.status === "pending_payment").length;
    const cancelledBookings = bookings.filter((b) => b.status === "cancelled").length;

    const activeOrDoneBookings = bookings.filter((b) => b.status !== "cancelled");
    const totalRevenue = round2(activeOrDoneBookings.reduce((s, b) => s + num(b.total_amount), 0));
    const paidPayments = payments.filter((p) => p.status === "paid");
    const paidRevenue = round2(paidPayments.reduce((s, p) => s + num(p.amount), 0));
    const unpaidRevenue = round2(Math.max(totalRevenue - paidRevenue, 0));
    const avgBookingValue = activeOrDoneBookings.length
      ? round2(totalRevenue / activeOrDoneBookings.length)
      : 0;
    const totalVat = round2(invoices.reduce((s, i) => s + num(i.vat_amount), 0));

    const insuredBookings = bookings.filter((b) => b.insurance_selected);
    const totalInsuredValue = round2(insuredBookings.reduce((s, b) => s + num(b.insured_value), 0));
    const totalInsurancePremium = round2(
      insuredBookings.reduce((s, b) => s + num(b.insurance_premium), 0)
    );

    const verifiedDrivers = driverProfiles.filter((p) => p.verification_status === "verified").length;
    const pendingDrivers = driverProfiles.filter((p) => p.verification_status === "pending").length;
    const onlineDrivers = mapDrivers.filter((d) => d.online).length;
    const totalCustomers = users.filter((u) => u.role === "customer").length;

    const openDisputes = disputes.filter((d) => ["open", "under_review"].includes(d.status)).length;
    const avgDriverRating = reviews.length
      ? round2(reviews.reduce((s, r) => s + num(r.rating), 0) / reviews.length)
      : 0;

    // ---- 14-day daily trend -------------------------------------------------
    const days = [];
    const dayMap = new Map();
    for (let i = 13; i >= 0; i -= 1) {
      const key = dayKey(now - i * 86400 * 1000);
      const row = { date: key, label: shortDayLabel(key), bookings: 0, revenue: 0, paid: 0 };
      days.push(row);
      dayMap.set(key, row);
    }
    for (const b of bookings) {
      const createdAt = b.created_at || b.createdAt;
      if (!createdAt) continue;
      const row = dayMap.get(dayKey(createdAt));
      if (row) {
        row.bookings += 1;
        if (b.status !== "cancelled") row.revenue = round2(row.revenue + num(b.total_amount));
      }
    }
    for (const p of paidPayments) {
      const ts = p.paid_at || p.created_at || p.createdAt;
      if (!ts) continue;
      const row = dayMap.get(dayKey(ts));
      if (row) row.paid = round2(row.paid + num(p.amount));
    }

    // ---- Breakdown by vehicle type ------------------------------------------
    const vtStats = new Map();
    for (const vt of vehicleTypes) {
      vtStats.set(vt.id, { name: vt.name, vehicles: 0, bookings: 0, revenue: 0 });
    }
    for (const v of vehicles) {
      const entry = vtStats.get(v.vehicle_type_id);
      if (entry) entry.vehicles += 1;
    }
    for (const b of bookings) {
      const v = vehicleById.get(b.vehicle_id);
      const entry = v ? vtStats.get(v.vehicle_type_id) : null;
      if (entry) {
        entry.bookings += 1;
        if (b.status !== "cancelled") entry.revenue = round2(entry.revenue + num(b.total_amount));
      }
    }
    const byVehicleType = Array.from(vtStats.values()).filter(
      (x) => x.vehicles > 0 || x.bookings > 0
    );

    // ---- Delivery lifecycle funnel ------------------------------------------
    const totalDeliveries = deliveries.length || 1;
    const deliveryStages = ["assigned", "picked_up", "in_transit", "delivered", "failed"].map(
      (stage) => {
        const count = deliveries.filter((d) => d.status === stage).length;
        return { stage, count, pct: Math.round((count / totalDeliveries) * 100) };
      }
    );

    // ---- Top drivers --------------------------------------------------------
    const completedByDriver = new Map();
    for (const d of deliveries) {
      if (d.status === "delivered" && d.driver_user_id) {
        completedByDriver.set(d.driver_user_id, (completedByDriver.get(d.driver_user_id) || 0) + 1);
      }
    }
    const topDrivers = driverUsers
      .map((u) => {
        const prof = profileByUser.get(u.id);
        return {
          id: u.id,
          full_name: u.full_name,
          verification_status: prof?.verification_status || "pending",
          completed_deliveries: completedByDriver.get(u.id) || 0,
          rating_avg: prof?.rating_avg != null ? Number(prof.rating_avg) : null,
          rating_count: prof?.rating_count || 0,
          online: Boolean(
            u.is_online || (u.last_location_at && new Date(u.last_location_at) >= onlineSince)
          ),
        };
      })
      .sort((a, b) => b.completed_deliveries - a.completed_deliveries || (b.rating_avg || 0) - (a.rating_avg || 0))
      .slice(0, 6);

    // ---- Recent bookings ----------------------------------------------------
    const paidBookingIds = new Set(paidPayments.map((p) => p.booking_id));
    const last7 = days.slice(-7);
    const prev7 = days.slice(0, 7);
    const todayRow = days[days.length - 1] || { bookings: 0, revenue: 0, paid: 0 };
    const weekBookings = sumDays(last7, "bookings");
    const prevWeekBookings = sumDays(prev7, "bookings");
    const weekRevenue = sumDays(last7, "revenue");
    const prevWeekRevenue = sumDays(prev7, "revenue");
    const weekPaid = sumDays(last7, "paid");
    const prevWeekPaid = sumDays(prev7, "paid");

    const awaitingPayment = bookings.filter((b) => b.status === "pending_payment");
    const awaitingPaymentValue = round2(awaitingPayment.reduce((s, b) => s + num(b.total_amount), 0));
    const unpaidBookings = bookings.filter((b) => b.status !== "cancelled" && !paidBookingIds.has(b.id));
    const unpaidBookingValue = round2(unpaidBookings.reduce((s, b) => s + num(b.total_amount), 0));
    const failedPayments = payments.filter((p) => p.status === "failed");
    const failedDeliveries = deliveries.filter((d) => d.status === "failed").length;
    const cancellationRate = totalBookings ? Math.round((cancelledBookings / totalBookings) * 100) : 0;

    const agingBuckets = [
      { bucket: "0-1d", bookings: 0, amount: 0 },
      { bucket: "2-3d", bookings: 0, amount: 0 },
      { bucket: "4-7d", bookings: 0, amount: 0 },
      { bucket: "7d+", bookings: 0, amount: 0 },
    ];
    for (const b of unpaidBookings) {
      const createdAt = b.created_at || b.createdAt;
      const ageDays = createdAt ? Math.max(0, (now - new Date(createdAt).getTime()) / 86400000) : 0;
      const idx = ageDays <= 1 ? 0 : ageDays <= 3 ? 1 : ageDays <= 7 ? 2 : 3;
      agingBuckets[idx].bookings += 1;
      agingBuckets[idx].amount = round2(agingBuckets[idx].amount + num(b.total_amount));
    }

    const serviceMap = new Map();
    for (const key of Object.keys(SERVICE_LABEL)) {
      serviceMap.set(key, { key, name: SERVICE_LABEL[key], bookings: 0, revenue: 0 });
    }
    let distanceSum = 0;
    let distanceBookings = 0;
    let distanceRevenue = 0;
    for (const b of bookings) {
      const serviceKey = b.quote?.transport_request?.requested_service || "business_freight";
      if (!serviceMap.has(serviceKey)) {
        serviceMap.set(serviceKey, {
          key: serviceKey,
          name: SERVICE_LABEL[serviceKey] || serviceKey,
          bookings: 0,
          revenue: 0,
        });
      }
      const service = serviceMap.get(serviceKey);
      service.bookings += 1;
      if (b.status !== "cancelled") service.revenue = round2(service.revenue + num(b.total_amount));

      const km = num(b.quote?.route?.distance_km);
      if (km > 0 && b.status !== "cancelled") {
        distanceSum += km;
        distanceBookings += 1;
        distanceRevenue += num(b.total_amount);
      }
    }
    const serviceMix = Array.from(serviceMap.values()).filter((row) => row.bookings > 0);

    const timedDeliveries = deliveries.filter((d) => d.pickup_confirmed_at && d.delivered_at);
    const avgDeliveryHours = timedDeliveries.length
      ? round2(
          timedDeliveries.reduce((s, d) => {
            const ms = new Date(d.delivered_at).getTime() - new Date(d.pickup_confirmed_at).getTime();
            return s + Math.max(0, ms) / 3600000;
          }, 0) / timedDeliveries.length
        )
      : null;

    const onJobIds = new Set(
      activeDeliveriesRaw.map((d) => d.driver_user_id).filter(Boolean)
    );
    const onlineIds = new Set(mapDrivers.filter((d) => d.online).map((d) => d.id));
    const idleOnline = [...onlineIds].filter((id) => !onJobIds.has(id)).length;
    const onJobOnline = [...onlineIds].filter((id) => onJobIds.has(id)).length;
    const utilizationPct = onlineIds.size ? Math.round((onJobOnline / onlineIds.size) * 100) : 0;

    const paymentOutcomes = ["paid", "pending", "failed", "refunded"]
      .map((status) => {
        const rows = payments.filter((p) => p.status === status);
        return {
          name: status === "paid" ? "Paid" : status === "pending" ? "Pending" : status === "failed" ? "Failed" : "Refunded",
          value: rows.length,
          amount: round2(rows.reduce((s, p) => s + num(p.amount), 0)),
          color:
            status === "paid" ? "#16A34A" : status === "pending" ? "#F15A22" : status === "failed" ? "#DC2626" : "#64748B",
        };
      })
      .filter((row) => row.value > 0);

    const recentBookings = bookings.slice(0, 8).map((b) => ({
      id: b.id,
      booking_number: b.booking_number,
      customer_name: b.customer?.full_name || "Customer",
      pickup: b.quote?.transport_request?.pickup_address_text || "Pickup",
      dropoff: b.quote?.transport_request?.delivery_address_text || "Drop-off",
      status: b.status,
      paid: paidBookingIds.has(b.id),
      insured: Boolean(b.insurance_selected),
      total_amount: num(b.total_amount),
      created_at: b.created_at,
    }));

    res.json({
      success: true,
      data: {
        map: {
          drivers: mapDrivers,
          active_deliveries: activeDeliveries,
        },
        kpis: {
          total_bookings: totalBookings,
          completed_bookings: completedBookings,
          in_transit_bookings: inTransitBookings,
          confirmed_bookings: confirmedBookings,
          pending_payment_bookings: pendingPaymentBookings,
          cancelled_bookings: cancelledBookings,
          completion_rate_pct: totalBookings ? Math.round((completedBookings / totalBookings) * 100) : 0,
          total_revenue_kes: totalRevenue,
          paid_revenue_kes: paidRevenue,
          unpaid_revenue_kes: unpaidRevenue,
          collection_rate_pct: totalRevenue ? Math.round((paidRevenue / totalRevenue) * 100) : 0,
          avg_booking_value_kes: avgBookingValue,
          total_vat_kes: totalVat,
          insured_bookings: insuredBookings.length,
          insurance_adoption_pct: totalBookings ? Math.round((insuredBookings.length / totalBookings) * 100) : 0,
          total_insured_value_kes: totalInsuredValue,
          total_insurance_premium_kes: totalInsurancePremium,
          total_drivers: driverUsers.length,
          verified_drivers: verifiedDrivers,
          pending_drivers: pendingDrivers,
          online_drivers: onlineDrivers,
          total_customers: totalCustomers,
          total_vehicles: vehicles.length,
          open_disputes: openDisputes,
          total_disputes: disputes.length,
          avg_driver_rating: avgDriverRating,
          total_reviews: reviews.length,
        },
        charts: {
          daily_trend: days,
          by_booking_status: [
            { name: "Completed", value: completedBookings, color: "#2e7d32" },
            { name: "In transit", value: inTransitBookings, color: "#1565c0" },
            { name: "Confirmed", value: confirmedBookings, color: "#0288d1" },
            { name: "Awaiting payment", value: pendingPaymentBookings, color: "#f59e0b" },
            { name: "Cancelled", value: cancelledBookings, color: "#c62828" },
          ].filter((s) => s.value > 0),
          by_delivery_status: deliveryStages,
          by_vehicle_type: byVehicleType,
        },
        top_drivers: topDrivers,
        recent_bookings: recentBookings,
        analysis: {
          today: {
            bookings: todayRow.bookings,
            revenue_kes: todayRow.revenue,
            paid_kes: todayRow.paid,
          },
          week: {
            bookings: weekBookings,
            prev_bookings: prevWeekBookings,
            bookings_delta_pct: deltaPct(weekBookings, prevWeekBookings),
            revenue_kes: weekRevenue,
            prev_revenue_kes: prevWeekRevenue,
            revenue_delta_pct: deltaPct(weekRevenue, prevWeekRevenue),
            paid_kes: weekPaid,
            prev_paid_kes: prevWeekPaid,
            paid_delta_pct: deltaPct(weekPaid, prevWeekPaid),
          },
          attention: {
            awaiting_payment_bookings: awaitingPayment.length,
            awaiting_payment_value_kes: awaitingPaymentValue,
            unpaid_bookings: unpaidBookings.length,
            unpaid_value_kes: unpaidBookingValue,
            failed_payments: failedPayments.length,
            failed_payment_value_kes: round2(failedPayments.reduce((s, p) => s + num(p.amount), 0)),
            failed_deliveries: failedDeliveries,
            cancellation_rate_pct: cancellationRate,
            cancelled_bookings: cancelledBookings,
            open_disputes: openDisputes,
          },
          fleet: {
            on_job: onJobIds.size,
            idle_online: idleOnline,
            offline: Math.max(driverUsers.length - onlineDrivers, 0),
            utilization_pct: utilizationPct,
          },
          fulfillment: {
            avg_delivery_hours: avgDeliveryHours,
            timed_deliveries: timedDeliveries.length,
            avg_distance_km: distanceBookings ? round2(distanceSum / distanceBookings) : null,
            distance_bookings: distanceBookings,
            revenue_per_km_kes: distanceSum ? round2(distanceRevenue / distanceSum) : null,
          },
          service_mix: serviceMix,
          payment_outcomes: paymentOutcomes,
          unpaid_aging: agingBuckets,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
