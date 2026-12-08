import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config.mjs";

export function openDb(path = config.dbPath) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS resets (
      token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      invite_token TEXT UNIQUE NOT NULL, visibility TEXT NOT NULL DEFAULT 'private',
      passcode TEXT, locked INTEGER NOT NULL DEFAULT 0, waiting INTEGER NOT NULL DEFAULT 0, chat_off INTEGER NOT NULL DEFAULT 0, mic_lock INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members (
      room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'participant', banned INTEGER NOT NULL DEFAULT 0, pending INTEGER NOT NULL DEFAULT 0, perms TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (room_id, user_id));
    CREATE TABLE IF NOT EXISTS pages (
      id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      name TEXT NOT NULL, position INTEGER NOT NULL, elements TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE IF NOT EXISTS chat (
      id TEXT PRIMARY KEY, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, ts INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS files (
      id TEXT NOT NULL, room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      mime TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (room_id, id));
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS room_sessions (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL,
      room_name TEXT NOT NULL,
      teacher_id TEXT NOT NULL,
      teacher_name TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      ended_at INTEGER,
      teacher_joined_at INTEGER,
      peak_students INTEGER NOT NULL DEFAULT 0,
      unique_students TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER);
  `);
  // admin approval, roles, and trial account columns (safe migrations for existing DBs)
  const cols = db.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
  if (!cols.includes("approved")) db.exec("ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 1");
  if (!cols.includes("is_admin")) db.exec("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0");
  if (!cols.includes("account_role")) db.exec("ALTER TABLE users ADD COLUMN account_role TEXT NOT NULL DEFAULT 'student'");
  if (!cols.includes("trial_expires_at")) db.exec("ALTER TABLE users ADD COLUMN trial_expires_at INTEGER");
  if (!cols.includes("trial_max_rooms")) db.exec("ALTER TABLE users ADD COLUMN trial_max_rooms INTEGER");
  if (!cols.includes("trial_max_students")) db.exec("ALTER TABLE users ADD COLUMN trial_max_students INTEGER");
  if (!cols.includes("trial_duration_min")) db.exec("ALTER TABLE users ADD COLUMN trial_duration_min INTEGER");
  const roomCols = db.prepare("PRAGMA table_info(rooms)").all().map((c) => c.name);
  if (!roomCols.includes("session_duration_min")) db.exec("ALTER TABLE rooms ADD COLUMN session_duration_min INTEGER");
  if (!roomCols.includes("session_warn_min")) db.exec("ALTER TABLE rooms ADD COLUMN session_warn_min INTEGER");
  return db;
}
