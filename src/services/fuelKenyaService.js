const axios = require("axios");
const { FuelPrice } = require("../models");

const FUEL_KENYA_BASE_URL = process.env.FUEL_KENYA_BASE_URL || "https://api.fuelkenya.com/v1";

async function fetchLatestFuelPrices(town) {
  const params = {};
  if (town) params.town = town;
  const response = await axios.get(`${FUEL_KENYA_BASE_URL}/prices/latest`, { params, timeout: 20000 });
  return response.data;
}

async function upsertFuelPriceRows(rows) {
  const payload = Array.isArray(rows) ? rows : [rows];
  const saved = [];

  for (const row of payload) {
    const [record] = await FuelPrice.findOrCreate({
      where: {
        town: row.town,
        valid_from: row.valid_from,
        valid_to: row.valid_to,
      },
      defaults: {
        source: "FuelKenya",
        super_petrol: row.super_petrol,
        diesel: row.diesel,
        kerosene: row.kerosene,
        payload_json: row,
      },
    });

    if (!record.payload_json || String(record.payload_json?.diesel || "") !== String(row.diesel || "")) {
      await record.update({
        super_petrol: row.super_petrol,
        diesel: row.diesel,
        kerosene: row.kerosene,
        payload_json: row,
      });
    }

    saved.push(record);
  }

  return saved;
}

module.exports = {
  fetchLatestFuelPrices,
  upsertFuelPriceRows,
};
