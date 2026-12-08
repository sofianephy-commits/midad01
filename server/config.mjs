export const config = {
  port: Number(process.env.PORT || 3000),
  dbPath: process.env.DB_PATH || "./data/midad.db",
  maxParticipants: Number(process.env.MAX_PARTICIPANTS || 30),
  maxFileBytes: Number(process.env.MAX_FILE_BYTES || 5 * 1024 * 1024),
  maxWsPayload: Number(process.env.MAX_WS_PAYLOAD || 12 * 1024 * 1024),
  sessionDays: 30,
  adminName: process.env.ADMIN_NAME || "admin",
  // single-device login: a session counts as "in use" while its client has pinged within this many seconds
  restartGraceSec: Number(process.env.RESTART_GRACE_SEC || 45), // after a server restart, stored sessions stay "in use" this long (clients ping every 40 s)
  sessionIdleSec: Number(process.env.SESSION_IDLE_SEC || 180),
};
