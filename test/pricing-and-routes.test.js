const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateTripCost, resolveRatePerKm, fuelSurchargePerKm } = require("../src/services/tripCostService");
const { buildDirectionSteps } = require("../src/services/geoService");

test("fuel surcharge applies only above the baseline price", () => {
  process.env.FUEL_BASELINE_KES_PER_LITRE = "180";
  // KES 20 over baseline, 8 km per litre -> KES 2.50 per km
  assert.equal(fuelSurchargePerKm({ fuel_consumption_km_per_liter: 8 }, 200), 2.5);
  // Below baseline: no surcharge (never a discount)
  assert.equal(fuelSurchargePerKm({ fuel_consumption_km_per_liter: 8 }, 150), 0);
  // No consumption figure: no surcharge
  assert.equal(fuelSurchargePerKm({}, 200), 0);
});

test("explicit rate per km includes the fuel surcharge", () => {
  process.env.FUEL_BASELINE_KES_PER_LITRE = "180";
  assert.equal(resolveRatePerKm({ rate_per_km: 60, fuel_consumption_km_per_liter: 8 }, 200), 62.5);
  assert.equal(resolveRatePerKm({ rate_per_km: 60, fuel_consumption_km_per_liter: 8 }, null), 60);
});

test("trip cost uses the rate, fees, and minimum charge", () => {
  process.env.FUEL_BASELINE_KES_PER_LITRE = "180";
  const result = calculateTripCost({
    distance_km: 10,
    costProfile: { rate_per_km: 50, loading_fee: 200, offloading_fee: 300, min_trip_charge: 500 },
    fuelPricePerLiter: null,
  });
  // 10 km x 50 + 200 + 300 = 1000
  assert.equal(result.total, 1000);
  const minimum = calculateTripCost({
    distance_km: 1,
    costProfile: { rate_per_km: 50, min_trip_charge: 500 },
  });
  assert.equal(minimum.total, 500);
});

test("turn-by-turn steps are readable and drop the duplicate depart", () => {
  const steps = buildDirectionSteps([
    {
      steps: [
        { maneuver: { type: "depart", modifier: "left" }, name: "Ngong Road", distance: 1500, duration: 120 },
        { maneuver: { type: "turn", modifier: "right" }, name: "Mombasa Road", distance: 800, duration: 60 },
        { maneuver: { type: "arrive" }, name: "", distance: 0, duration: 0 },
      ],
    },
    {
      steps: [{ maneuver: { type: "depart", modifier: "straight" }, name: "Second leg", distance: 500, duration: 30 }],
    },
  ]);
  assert.equal(steps[0].text, "Head left on Ngong Road");
  assert.equal(steps[0].km, 1.5);
  assert.equal(steps[1].text, "Turn right onto Mombasa Road");
  assert.equal(steps[2].text, "Arrive at your destination");
  // The second leg's depart is skipped because it is not the first step
  assert.equal(steps.length, 3);
});

test("steps are empty when there are no legs", () => {
  assert.deepEqual(buildDirectionSteps(undefined), []);
});
