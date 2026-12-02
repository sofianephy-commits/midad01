export const config = {
  port: Number(process.env.PORT || 8787),
  dbPath: process.env.DB_PATH || "./data/midad.db",
  maxParticipants: Number(process.env.MAX_PARTICIPANTS || 30),
  maxFileBytes: Number(process.env.MAX_FILE_BYTES || 5 * 1024 * 1024),
  maxWsPayload: Number(process.env.MAX_WS_PAYLOAD || 12 * 1024 * 1024),
  sessionDays: 30,
};
