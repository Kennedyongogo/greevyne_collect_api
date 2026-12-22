const crypto = require("crypto");
const { getRedis } = require("../services/redisClient");

function defaultTtlSeconds() {
  return Number(process.env.REDIS_DEFAULT_TTL || 60);
}

function makeKey(req) {
  const userId = req.userId || req.guestTokenHash || "public";
  const raw = `${req.method}:${req.originalUrl}:u:${userId}`;
  return `api-cache:${crypto.createHash("sha1").update(raw).digest("hex")}`;
}

/** Process-local fallback when Redis is offline (dev / VPS without Redis). */
const memoryStore = new Map();

function memoryGet(key) {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value;
}

function memorySet(key, value, ttlSeconds) {
  memoryStore.set(key, {
    value,
    expiresAt: Date.now() + Math.max(1, ttlSeconds) * 1000,
  });
  // Soft cap so the map cannot grow without bound in long-running processes.
  if (memoryStore.size > 2000) {
    const firstKey = memoryStore.keys().next().value;
    if (firstKey) memoryStore.delete(firstKey);
  }
}

/**
 * Shared get/set for controllers that need manual cache keys
 * (POST estimate-preview, Nominatim search, etc.).
 */
async function cacheRead(key) {
  const redis = getRedis();
  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached);
    } catch (_error) {
      /* fall through to memory */
    }
  }
  return memoryGet(key);
}

async function cacheWrite(key, value, ttlSeconds = defaultTtlSeconds()) {
  memorySet(key, value, ttlSeconds);
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (_error) {
    /* memory already holds the value */
  }
}

async function cacheDelete(key) {
  memoryStore.delete(key);
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.del(key);
  } catch (_error) {
    /* memory already cleared */
  }
}

/** Drop verification-sensitive driver caches after admin approve/reject or setup edits. */
async function bustDriverPublicCaches(userId) {
  if (!userId) return;
  const keys = [
    `setup-bootstrap:driver:${userId}`,
    `driver-me-stats:${userId}`,
    `driver-me-profile:${userId}`,
  ];
  await Promise.all(keys.map((key) => cacheDelete(key).catch(() => {})));
}

function cacheGet(ttlSeconds = defaultTtlSeconds()) {
  return async (req, res, next) => {
    if (req.method !== "GET") return next();
    if (String(req.query.no_cache || "") === "true") return next();

    const key = makeKey(req);
    try {
      const cached = await cacheRead(key);
      if (cached) {
        res.setHeader("X-Cache", "HIT");
        return res.json(cached);
      }

      const originalJson = res.json.bind(res);
      res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          cacheWrite(key, body, ttlSeconds).catch(() => {});
        }
        res.setHeader("X-Cache", "MISS");
        return originalJson(body);
      };

      return next();
    } catch (_error) {
      return next();
    }
  };
}

module.exports = {
  cacheGet,
  cacheRead,
  cacheWrite,
  cacheDelete,
  bustDriverPublicCaches,
  makeKey,
};
