/**
 * Trip cost: C = (D × R) + L + U + waiting + tolls + extras
 * with min trip charge and optional margin on operating costs.
 */

function n(v, fallback = 0) {
  const x = Number(v);
  return Number.isFinite(x) ? x : fallback;
}

/**
 * Derive the advertised rate per km for a vehicle.
 * Prefers explicit rate_per_km; otherwise builds from operating costs + margin.
 */
/**
 * Fuel-linked surcharge per km: when diesel rises above the baseline price,
 * the extra cost per litre is spread over the km the vehicle travels per litre.
 * Baseline comes from FUEL_BASELINE_KES_PER_LITRE (default 180).
 */
function fuelSurchargePerKm(costProfile = {}, fuelPricePerLiter = null) {
  const consumption = n(costProfile.fuel_consumption_km_per_liter, 0);
  const price = n(fuelPricePerLiter, NaN);
  const baseline = n(process.env.FUEL_BASELINE_KES_PER_LITRE, 180);
  if (consumption <= 0 || !Number.isFinite(price)) return 0;
  return Number((Math.max(price - baseline, 0) / consumption).toFixed(4));
}

function resolveRatePerKm(costProfile = {}, fuelPricePerLiter = null) {
  const explicit = n(costProfile.rate_per_km, NaN);
  if (Number.isFinite(explicit) && explicit > 0) {
    return Number((explicit + fuelSurchargePerKm(costProfile, fuelPricePerLiter)).toFixed(4));
  }

  const consumption = n(costProfile.fuel_consumption_km_per_liter, 0); // km per liter
  const fuelPerKm =
    consumption > 0 && fuelPricePerLiter != null
      ? n(fuelPricePerLiter) / consumption
      : 0;

  const operating =
    fuelPerKm +
    n(costProfile.maintenance_cost_per_km) +
    n(costProfile.tyre_cost_per_km) +
    n(costProfile.depreciation_cost_per_km);

  const marginPct = n(costProfile.target_margin_pct, 20);
  const withMargin = operating * (1 + marginPct / 100);
  return Number(Math.max(withMargin, 0).toFixed(4));
}

/**
 * @returns {{ total, breakdown }}
 */
function calculateTripCost({
  distance_km,
  costProfile = {},
  fuelPricePerLiter = null,
  waiting_minutes = 0,
  tolls = 0,
  extras = 0,
  is_night = false,
  include_return = false,
}) {
  const D = Math.max(n(distance_km), 0);
  const R = resolveRatePerKm(costProfile, fuelPricePerLiter);
  const distanceCharge = D * R;

  const L = n(costProfile.loading_fee);
  const U = n(costProfile.offloading_fee);
  const waitRate = n(costProfile.waiting_fee_per_hour);
  const W = waitRate > 0 ? (n(waiting_minutes) / 60) * waitRate : 0;
  const T = n(tolls);
  const X = n(extras) + n(costProfile.driver_cost_per_trip);

  let subtotal = distanceCharge + L + U + W + T + X;

  if (include_return) {
    const returnPct = n(costProfile.return_trip_pct, 50);
    subtotal += distanceCharge * (returnPct / 100);
  }

  if (is_night) {
    const nightPct = n(costProfile.night_surcharge_pct, 15);
    subtotal += subtotal * (nightPct / 100);
  }

  const minCharge = n(costProfile.min_trip_charge);
  const base = Math.max(subtotal, minCharge);
  const total = Number(base.toFixed(2));

  return {
    total,
    rate_per_km: R,
    breakdown: {
      distance_km: D,
      rate_per_km: R,
      fuel_surcharge_per_km: fuelSurchargePerKm(costProfile, fuelPricePerLiter),
      distance_charge: Number(distanceCharge.toFixed(2)),
      loading_fee: L,
      offloading_fee: U,
      waiting_fee: Number(W.toFixed(2)),
      tolls: T,
      extras: X,
      driver_cost_per_trip: n(costProfile.driver_cost_per_trip),
      min_trip_charge: minCharge,
      night_applied: Boolean(is_night),
      return_applied: Boolean(include_return),
      formula: "C = (D × R) + L + U + W + T + extras",
      total,
    },
  };
}

module.exports = {
  resolveRatePerKm,
  fuelSurchargePerKm,
  calculateTripCost,
};
