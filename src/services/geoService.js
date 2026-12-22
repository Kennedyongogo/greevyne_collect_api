/**
 * Geospatial helpers: haversine always available; PostGIS when extension exists;
 * OSRM for real road distance when reachable.
 */

const EARTH_KM = 6371;
const OSRM_BASE = process.env.OSRM_BASE_URL || "https://router.project-osrm.org";

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const a1 = (toNum(lat1) * Math.PI) / 180;
  const a2 = (toNum(lat2) * Math.PI) / 180;
  const dLat = ((toNum(lat2) - toNum(lat1)) * Math.PI) / 180;
  const dLon = ((toNum(lon2) - toNum(lon1)) * Math.PI) / 180;
  if ([a1, a2, dLat, dLon].some((x) => x == null || Number.isNaN(x))) return null;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a1) * Math.cos(a2) * Math.sin(dLon / 2) ** 2;
  return EARTH_KM * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

async function postgisDistanceKm(sequelize, lat1, lon1, lat2, lon2) {
  try {
    const [rows] = await sequelize.query(
      `SELECT ST_DistanceSphere(
         ST_MakePoint(:lon1, :lat1),
         ST_MakePoint(:lon2, :lat2)
       ) / 1000.0 AS km`,
      {
        replacements: {
          lat1: toNum(lat1),
          lon1: toNum(lon1),
          lat2: toNum(lat2),
          lon2: toNum(lon2),
        },
      }
    );
    const km = toNum(rows?.[0]?.km);
    return km != null ? { km, provider: "postgis" } : null;
  } catch {
    return null;
  }
}

/** Turns an OSRM maneuver into a short driver instruction, e.g. "Turn left onto Ngong Road". */
function stepInstruction(step) {
  const m = step?.maneuver || {};
  const onto = step?.name ? ` onto ${step.name}` : "";
  const modifier = m.modifier ? ` ${m.modifier}` : "";
  switch (m.type) {
    case "depart":
      return `Head${modifier || " off"}${step?.name ? ` on ${step.name}` : ""}`;
    case "arrive":
      return "Arrive at your destination";
    case "turn":
      return `Turn${modifier}${onto}`;
    case "new name":
      return `Continue${onto || " on the road"}`;
    case "continue":
      return `Continue${modifier}${onto}`;
    case "merge":
      return `Merge${modifier}${onto}`;
    case "fork":
      return `Keep${modifier}${onto}`;
    case "end of road":
      return `Turn${modifier}${onto} at the end of the road`;
    case "roundabout":
    case "rotary":
    case "roundabout turn":
      return `Enter the roundabout${onto}`;
    case "exit roundabout":
    case "exit rotary":
      return `Exit the roundabout${onto}`;
    default:
      return `Continue${modifier}${onto}`;
  }
}

function buildDirectionSteps(legs) {
  const steps = [];
  for (const leg of legs || []) {
    for (const step of leg.steps || []) {
      const text = stepInstruction(step).trim();
      if (step?.maneuver?.type === "depart" && steps.length) continue;
      steps.push({
        text: text.charAt(0).toUpperCase() + text.slice(1),
        km: Number(((step.distance || 0) / 1000).toFixed(2)),
        minutes: Number(((step.duration || 0) / 60).toFixed(1)),
      });
    }
  }
  return steps.filter((s) => s.text && s.km >= 0);
}

const ORS_BASE = process.env.ORS_BASE_URL || "https://api.openrouteservice.org";

/** OpenRouteService (hosted, API key). Returns the same shape as osrmRoute, or null. */
async function orsRoute(lat1, lon1, lat2, lon2) {
  const key = process.env.ORS_API_KEY;
  if (!key) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(process.env.ROUTING_TIMEOUT_MS || 8000));
  try {
    const res = await fetch(`${ORS_BASE}/v2/directions/driving-car/geojson`, {
      method: "POST",
      headers: {
        Authorization: key,
        "Content-Type": "application/json",
        Accept: "application/json, application/geo+json",
      },
      body: JSON.stringify({
        coordinates: [
          [toNum(lon1), toNum(lat1)],
          [toNum(lon2), toNum(lat2)],
        ],
        instructions: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const feature = data?.features?.[0];
    if (!feature) return null;
    const summary = feature.properties?.summary || {};
    const steps = (feature.properties?.segments || []).flatMap((segment) =>
      (segment.steps || []).map((step) => ({
        text: String(step.instruction || "Continue").replace(/^./, (c) => c.toUpperCase()),
        km: Number(((step.distance || 0) / 1000).toFixed(2)),
        minutes: Number(((step.duration || 0) / 60).toFixed(1)),
      }))
    );
    return {
      km: Number(((summary.distance || 0) / 1000).toFixed(3)),
      duration_minutes: Number(((summary.duration || 0) / 60).toFixed(2)),
      geometry: feature.geometry || null,
      steps,
      provider: "ors",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Driving route from the configured provider (ROUTING_PROVIDER=ors|osrm).
 * Falls back to OSRM when the hosted provider is not configured or fails.
 */
async function drivingRoute(lat1, lon1, lat2, lon2) {
  if (String(process.env.ROUTING_PROVIDER || "osrm").toLowerCase() === "ors") {
    const ors = await orsRoute(lat1, lon1, lat2, lon2);
    if (ors) return ors;
  }
  return osrmRoute(lat1, lon1, lat2, lon2);
}

async function osrmRoute(lat1, lon1, lat2, lon2) {
  const url =
    `${OSRM_BASE}/route/v1/driving/` +
    `${toNum(lon1)},${toNum(lat1)};${toNum(lon2)},${toNum(lat2)}` +
    `?overview=full&geometries=geojson&steps=true`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(process.env.OSRM_TIMEOUT_MS || 8000));
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route) return null;
    return {
      km: Number((route.distance / 1000).toFixed(3)),
      duration_minutes: Number((route.duration / 60).toFixed(2)),
      geometry: route.geometry || null,
      steps: buildDirectionSteps(route.legs),
      provider: "osrm",
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve road/network distance for a trip.
 * Preference: OSRM → PostGIS sphere → haversine.
 */
async function resolveTripDistance({ sequelize, pickup, delivery }) {
  const lat1 = toNum(pickup?.latitude ?? pickup?.lat);
  const lon1 = toNum(pickup?.longitude ?? pickup?.lng ?? pickup?.lon);
  const lat2 = toNum(delivery?.latitude ?? delivery?.lat);
  const lon2 = toNum(delivery?.longitude ?? delivery?.lng ?? delivery?.lon);

  if ([lat1, lon1, lat2, lon2].some((v) => v == null)) {
    const err = new Error("Pickup and delivery coordinates are required");
    err.status = 400;
    throw err;
  }

  const osrm = await drivingRoute(lat1, lon1, lat2, lon2);
  if (osrm) {
    return {
      distance_km: osrm.km,
      duration_minutes: osrm.duration_minutes,
      provider: osrm.provider,
      route_geometry_json: osrm.geometry,
      straight_line_km: Number(haversineKm(lat1, lon1, lat2, lon2)?.toFixed(3)),
    };
  }

  if (sequelize) {
    const pg = await postgisDistanceKm(sequelize, lat1, lon1, lat2, lon2);
    if (pg) {
      return {
        distance_km: Number(pg.km.toFixed(3)),
        duration_minutes: Number(((pg.km / 40) * 60).toFixed(2)),
        provider: pg.provider,
        route_geometry_json: null,
        straight_line_km: Number(haversineKm(lat1, lon1, lat2, lon2)?.toFixed(3)),
      };
    }
  }

  const straight = haversineKm(lat1, lon1, lat2, lon2);
  const roadFactor = Number(process.env.HAVERSINE_ROAD_FACTOR || 1.35);
  const km = Number((straight * roadFactor).toFixed(3));
  return {
    distance_km: km,
    duration_minutes: Number(((km / 40) * 60).toFixed(2)),
    provider: "haversine",
    route_geometry_json: null,
    straight_line_km: Number(straight.toFixed(3)),
  };
}

module.exports = {
  haversineKm,
  osrmRoute,
  drivingRoute,
  buildDirectionSteps,
  resolveTripDistance,
  toNum,
};
