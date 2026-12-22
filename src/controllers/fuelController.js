const { FuelPrice } = require("../models");
const { fetchLatestFuelPrices, upsertFuelPriceRows } = require("../services/fuelKenyaService");

exports.syncLatestFuelPrices = async (req, res, next) => {
  try {
    const town = req.query.town;
    const payload = await fetchLatestFuelPrices(town);
    const rows = await upsertFuelPriceRows(payload);
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};

exports.listFuelPrices = async (req, res, next) => {
  try {
    const where = {};
    if (req.query.town) where.town = req.query.town;
    const rows = await FuelPrice.findAll({ where, order: [["valid_from", "DESC"]] });
    res.json({ success: true, data: rows });
  } catch (error) {
    next(error);
  }
};
