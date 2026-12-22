const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const config = require("../config/config");

let io = null;

/**
 * Attach socket.io to the HTTP server. Each socket must present a valid user JWT
 * in `auth.token`, and joins a private room `user:<id>`.
 */
function initRealtime(httpServer) {
  io = new Server(httpServer, {
    path: "/socket.io",
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    try {
      const decoded = jwt.verify(token, config.jwtSecret);
      if (decoded.type !== "user" || !decoded.id) {
        return next(new Error("Invalid token type"));
      }
      socket.data.userId = decoded.id;
      socket.join(`user:${decoded.id}`);
      return next();
    } catch (_error) {
      return next(new Error("Unauthorized"));
    }
  });

  return io;
}

function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${userId}`).emit(event, payload);
}

module.exports = { initRealtime, emitToUser };
