const Redis = require("ioredis");
const config = require("../config/config");

let redis = null;
let connected = false;

function isRedisEnabled() {
  return String(process.env.REDIS_ENABLED || "").toLowerCase() === "true";
}

async function connectRedis() {
  if (!isRedisEnabled()) {
    console.log("Redis disabled (REDIS_ENABLED=false)");
    return null;
  }

  if (redis) return redis;

  redis = new Redis({
    host: config.redis.host,
    port: Number(config.redis.port || 6379),
    password: config.redis.password || undefined,
    db: Number(config.redis.db || 0),
    retryDelayOnFailover: config.redis.retryDelayOnFailover,
    maxRetriesPerRequest: config.redis.maxRetriesPerRequest,
    lazyConnect: true,
    keepAlive: config.redis.keepAlive,
    connectTimeout: config.redis.connectTimeout,
    commandTimeout: config.redis.commandTimeout,
  });

  redis.on("connect", () => {
    connected = true;
    console.log("Redis connected");
  });

  redis.on("error", (error) => {
    connected = false;
    console.warn("Redis error:", error.message);
  });

  try {
    await redis.connect();
  } catch (error) {
    connected = false;
    console.warn("Redis unavailable, continuing without cache:", error.message);
  }

  return redis;
}

function getRedis() {
  if (!isRedisEnabled()) return null;
  if (!redis || !connected) return null;
  return redis;
}

async function closeRedis() {
  if (redis) {
    await redis.quit();
    redis = null;
    connected = false;
  }
}

module.exports = {
  connectRedis,
  getRedis,
  closeRedis,
  isRedisEnabled,
};
