require("dotenv").config();

module.exports = {
  port: process.env.PORT || 4000,
  database: {
    direct: {
      host: process.env.PGHOST,
      port: process.env.PGPORT,
      database: process.env.PGDATABASE,
      username: process.env.PGUSER,
      password: process.env.PGPASSWORD,
    },
    pgbouncer: {
      host: process.env.PGBOUNCER_HOST,
      port: process.env.PGBOUNCER_PORT,
      database: process.env.PGDATABASE,
      username: process.env.PGUSER,
      password: process.env.PGPASSWORD,
    },
  },
  jwtSecret: process.env.JWT_SECRET,
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: String(process.env.SMTP_SECURE || "false") === "true",
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    fromNoreply: process.env.MAIL_FROM_NOREPLY,
  },
};
