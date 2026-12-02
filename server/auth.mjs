import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";

export const rid = (n = 16) => randomBytes(n).toString("base64url");
export function hashPassword(pw, salt = randomBytes(16).toString("hex")) {
  return { salt, hash: scryptSync(pw, salt, 64).toString("hex") };
}
export function verifyPassword(pw, salt, hash) {
  const a = Buffer.from(scryptSync(pw, salt, 64).toString("hex"));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}
