const { Op } = require("sequelize");
const {
  Vehicle,
  VehicleType,
  VehicleCostProfile,
  VehicleAvailability,
  Transporter,
  DriverProfile,
  User,
  FuelPrice,
} = require("../models");
const { haversineKm, toNum } = require("./geoService");
const { calculateTripCost, resolveRatePerKm } = require("./tripCostService");

function cargoRequirements(cargoItems = []) {
  let weightKg = 0;
  let volumeM3 = 0;
  let maxLengthCm = 0;
  let maxWidthCm = 0;
  let maxHeightCm = 0;
  let missingWeight = false;

  for (const item of cargoItems) {
    const qty = Math.max(Number(item.quantity) || 1, 1);
    const estimate = Array.isArray(item.estimates) ? item.estimates[0] : item.estimates || null;

    const declaredW = toNum(item.declared_weight_kg);
    const estW = toNum(estimate?.estimated_weight_kg);
    const l =
      toNum(item.declared_length_cm) ?? toNum(estimate?.estimated_length_cm);
    const wd =
      toNum(item.declared_width_cm) ?? toNum(estimate?.estimated_width_cm);
    const h =
      toNum(item.declared_height_cm) ?? toNum(estimate?.estimated_height_cm);
    const estVol = toNum(estimate?.estimated_volume_m3);

    if (declaredW != null) {
      weightKg += declaredW;
    } else if (estW != null) {
      // estW already includes quantity from estimator when source is AI
      weightKg += estW;
    } else {
      missingWeight = true;
    }

    if (estVol != null) {
      volumeM3 += estVol;
    } else if (l != null && wd != null && h != null) {
      volumeM3 += ((l * wd * h) / 1_000_000) * qty;
    }

    if (l != null) maxLengthCm = Math.max(maxLengthCm, l);
    if (wd != null) maxWidthCm = Math.max(maxWidthCm, wd);
    if (h != null) maxHeightCm = Math.max(maxHeightCm, h);
  }

  return {
    weight_kg: Number(weightKg.toFixed(2)),
    volume_m3: Number(volumeM3.toFixed(3)),
    max_length_cm: maxLengthCm,
    max_width_cm: maxWidthCm,
    max_height_cm: maxHeightCm,
    weight_ready: !missingWeight && weightKg > 0,
    pricing_status: !missingWeight && weightKg > 0 ? "ready" : "price_pending",
  };
}

async function latestFuelPrice() {
  const row = await FuelPrice.findOne({
    order: [["created_at", "DESC"]],
  });
  if (!row) return null;
  return toNum(row.diesel ?? row.payload_json?.diesel);
}

async function matchVehiclesForRequest({
  cargoItems,
  pickup,
  distance_km,
  duration_minutes,
  waiting_minutes = 0,
  include_return = false,
  is_night = false,
  limit = 20,
}) {
  const needs = cargoRequirements(cargoItems);
  const now = new Date();
  const fuel = await latestFuelPrice();

  const vehicles = await Vehicle.findAll({
    where: {
      is_active: true,
      verification_status: "verified",
      [Op.or]: [{ payload_kg: { [Op.gte]: needs.weight_kg } }, { payload_kg: null }],
    },
    include: [
      { model: VehicleType, as: "vehicle_type" },
      { model: VehicleCostProfile, as: "cost_profile" },
      {
        model: VehicleAvailability,
        as: "availability_slots",
        required: false,
        where: {
          status: "available",
          start_at: { [Op.lte]: now },
          end_at: { [Op.gte]: now },
        },
      },
      {
        model: Transporter,
        as: "transporter",
        include: [
          {
            model: DriverProfile,
            as: "drivers",
            required: false,
            include: [
              {
                model: User,
                as: "user",
                attributes: [
                  "id",
                  "full_name",
                  "phone",
                  "profile_image_url",
                  "last_latitude",
                  "last_longitude",
                  "last_location_at",
                  "is_online",
                ],
              },
            ],
          },
        ],
      },
    ],
    limit: 200,
  });

  const matches = [];

  for (const vehicle of vehicles) {
    const payload = toNum(vehicle.payload_kg);
    const volume = toNum(vehicle.cargo_volume_m3);

    if (payload != null && payload < needs.weight_kg) continue;
    if (volume != null && volume < needs.volume_m3) continue;

    const hasSlot =
      Array.isArray(vehicle.availability_slots) && vehicle.availability_slots.length > 0;
    const costProfile = vehicle.cost_profile?.toJSON?.() || vehicle.cost_profile || {};
    // Vehicles without a driver-set rate per km are never offered to customers.
    if (!(Number(costProfile.rate_per_km) > 0)) continue;

    const pricing = calculateTripCost({
      distance_km,
      costProfile: {
        rate_per_km: costProfile.rate_per_km,
        maintenance_cost_per_km: costProfile.maintenance_cost_per_km,
        tyre_cost_per_km: costProfile.tyre_cost_per_km,
        depreciation_cost_per_km: costProfile.depreciation_cost_per_km,
        fuel_consumption_km_per_liter:
          costProfile.fuel_consumption_km_per_liter || vehicle.fuel_consumption_km_per_liter,
        target_margin_pct: costProfile.target_margin_pct ?? 20,
        min_trip_charge: costProfile.min_trip_charge ?? 500,
        loading_fee: costProfile.loading_fee,
        offloading_fee: costProfile.offloading_fee,
        waiting_fee_per_hour: costProfile.waiting_fee_per_hour,
        driver_cost_per_trip: costProfile.driver_cost_per_trip,
        night_surcharge_pct: costProfile.night_surcharge_pct,
        return_trip_pct: costProfile.return_trip_pct,
      },
      fuelPricePerLiter: fuel,
      waiting_minutes,
      include_return,
      is_night,
    });

    const driver =
      vehicle.transporter?.drivers?.find((d) => d.user)?.user ||
      vehicle.transporter?.drivers?.[0]?.user ||
      null;

    const driverOnline = Boolean(driver?.is_online);
    const driverLat = toNum(driver?.last_latitude) ?? toNum(vehicle.current_latitude);
    const driverLon = toNum(driver?.last_longitude) ?? toNum(vehicle.current_longitude);
    const pickupLat = toNum(pickup?.latitude ?? pickup?.lat);
    const pickupLon = toNum(pickup?.longitude ?? pickup?.lng);
    const distance_to_pickup_km =
      driverLat != null &&
      driverLon != null &&
      pickupLat != null &&
      pickupLon != null
        ? Number(haversineKm(driverLat, driverLon, pickupLat, pickupLon)?.toFixed(2))
        : null;

    let suitability = 70;
    if (hasSlot) suitability += 15;
    if (driverOnline) suitability += 18;
    if (payload != null) {
      const headroom = (payload - needs.weight_kg) / Math.max(payload, 1);
      suitability += Math.min(10, headroom * 20);
    }
    if (distance_to_pickup_km != null) {
      // Online drivers: prefer nearer ones. Offline: still use last-known distance, but milder.
      const distancePenalty = driverOnline
        ? Math.min(25, distance_to_pickup_km / 2)
        : Math.min(12, distance_to_pickup_km / 4);
      suitability -= distancePenalty;
    } else {
      suitability -= driverOnline ? 5 : 10;
    }

    matches.push({
      vehicle_id: vehicle.id,
      transporter_id: vehicle.transporter_id,
      registration_number: vehicle.registration_number,
      make: vehicle.make,
      model: vehicle.model,
      image_url: vehicle.image_url,
      payload_kg: payload,
      cargo_volume_m3: volume,
      vehicle_type: vehicle.vehicle_type
        ? {
            id: vehicle.vehicle_type.id,
            code: vehicle.vehicle_type.code,
            name: vehicle.vehicle_type.name,
          }
        : null,
      available_now: hasSlot,
      is_online: driverOnline,
      distance_to_pickup_km,
      last_location_at: driver?.last_location_at || null,
      last_latitude: driverLat,
      last_longitude: driverLon,
      estimated_duration_minutes: duration_minutes,
      rate_per_km: resolveRatePerKm(
        {
          ...costProfile,
          fuel_consumption_km_per_liter:
            costProfile.fuel_consumption_km_per_liter || vehicle.fuel_consumption_km_per_liter,
        },
        fuel
      ),
      total_amount: pricing.total,
      currency: "KES",
      pricing_breakdown: pricing.breakdown,
      driver: driver
        ? {
            id: driver.id,
            full_name: driver.full_name,
            phone: driver.phone,
            profile_image_url: driver.profile_image_url,
            is_online: driverOnline,
            last_location_at: driver.last_location_at || null,
          }
        : null,
      suitability_score: Number(Math.max(0, suitability).toFixed(1)),
      fit: {
        required_weight_kg: needs.weight_kg,
        required_volume_m3: needs.volume_m3,
      },
    });
  }

  matches.sort((a, b) => {
    // Online drivers first, then nearer ones, then suitability / price.
    if (Boolean(b.is_online) !== Boolean(a.is_online)) {
      return Number(b.is_online) - Number(a.is_online);
    }
    const da = a.distance_to_pickup_km;
    const db = b.distance_to_pickup_km;
    if (da != null && db != null && da !== db) return da - db;
    if (da != null && db == null) return -1;
    if (da == null && db != null) return 1;
    if (b.suitability_score !== a.suitability_score) {
      return b.suitability_score - a.suitability_score;
    }
    return a.total_amount - b.total_amount;
  });

  return {
    requirements: needs,
    fuel_price_per_liter: fuel,
    matches: matches.slice(0, limit),
  };
}

module.exports = {
  cargoRequirements,
  matchVehiclesForRequest,
};
