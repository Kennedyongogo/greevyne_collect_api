const {
  Quote,
  TransportRequest,
  Vehicle,
  Transporter,
  FuelPrice,
  VehicleCostProfile,
  sequelize,
} = require("../models");
const { assertDriverCompliant } = require("../services/driverVerification");
const { resolveTripDistance } = require("../services/geoService");
const { calculateTripCost } = require("../services/tripCostService");

function createQuoteNumber() {
  return `LQ-${Date.now()}`;
}

function sendError(res, next, error) {
  if (error.status) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
      code: error.code,
      problems: error.problems,
    });
  }
  return next(error);
}

/**
 * POST /api/quotes  (driver or admin)
 * The price is calculated on the server from the trip distance, the vehicle's rate per km,
 * its fuel use, and the latest pump price. Clients cannot set the total.
 * Vehicles without a rate per km cannot quote (RATE_REQUIRED).
 */
exports.createQuote = async (req, res, next) => {
  try {
    if (req.user?.role === "driver") {
      await assertDriverCompliant(req.userId);
    }

    const { transport_request_id, vehicle_id } = req.body;
    const request = await TransportRequest.findByPk(transport_request_id);
    if (!request) return res.status(404).json({ success: false, message: "Transport request not found" });

    const vehicle = await Vehicle.findByPk(vehicle_id);
    if (!vehicle) return res.status(404).json({ success: false, message: "Vehicle not found" });
    if (!vehicle.transporter_id) {
      return res.status(422).json({ success: false, message: "This vehicle is not linked to a transporter" });
    }

    const profile = await VehicleCostProfile.findOne({ where: { vehicle_id: vehicle.id } });
    const costProfile = profile?.toJSON?.() || profile || {};
    if (!(Number(costProfile.rate_per_km) > 0)) {
      return res.status(422).json({
        success: false,
        code: "RATE_REQUIRED",
        message: "Set your rate per km in driver setup before sending a quote",
      });
    }

    if (
      request.pickup_latitude == null ||
      request.pickup_longitude == null ||
      request.delivery_latitude == null ||
      request.delivery_longitude == null
    ) {
      return res.status(422).json({
        success: false,
        message: "Pickup and drop-off need map pins before a price can be calculated",
      });
    }

    const trip = await resolveTripDistance({
      sequelize,
      pickup: { latitude: request.pickup_latitude, longitude: request.pickup_longitude },
      delivery: { latitude: request.delivery_latitude, longitude: request.delivery_longitude },
    });
    const distanceKm = Number(trip?.distance_km);
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
      return res.status(422).json({ success: false, message: "Could not measure the trip distance" });
    }

    const fuelRow = await FuelPrice.findOne({ order: [["valid_from", "DESC"]] });
    const fuelKey = vehicle.fuel_type === "petrol" ? "super_petrol" : "diesel";
    const fuelPrice = fuelRow && fuelRow[fuelKey] != null ? Number(fuelRow[fuelKey]) : null;

    const pricing = calculateTripCost({
      distance_km: distanceKm,
      costProfile,
      fuelPricePerLiter: fuelPrice,
      include_return: Boolean(req.body.include_return),
      is_night: Boolean(req.body.is_night),
    });

    const row = await Quote.create({
      transport_request_id: request.id,
      transporter_id: vehicle.transporter_id,
      vehicle_id: vehicle.id,
      fuel_price_id: fuelRow?.id || null,
      quote_number: req.body.quote_number || createQuoteNumber(),
      currency: "KES",
      base_amount: pricing.total,
      total_amount: pricing.total,
      pricing_breakdown_json: { ...pricing.breakdown, fuel_price_per_liter: fuelPrice, distance_source: trip.provider || null },
      status: "open",
    });

    await TransportRequest.update({ status: "quoted" }, { where: { id: request.id } });
    res.status(201).json({ success: true, data: row });
  } catch (error) {
    sendError(res, next, error);
  }
};

exports.listQuotes = async (_req, res, next) => {
  try {
    const rows = await Quote.findAll({
      include: [
        { model: TransportRequest, as: "transport_request" },
        { model: Vehicle, as: "vehicle" },
        { model: Transporter, as: "transporter" },
        { model: FuelPrice, as: "fuel_price" },
      ],
      order: [["created_at", "DESC"]],
    });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

exports.acceptQuote = async (req, res, next) => {
  try {
    const row = await Quote.findByPk(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: "Quote not found" });
    await row.update({ status: "accepted" });
    res.json({ success: true, data: row });
  } catch (error) {
    next(error);
  }
};