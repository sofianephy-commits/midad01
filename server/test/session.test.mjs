import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../app.mjs";
import { config } from "../config.mjs";
import { approvedSignup, TEST_ENV } from "./helpers.mjs";

let app, base;
const api = async (path, { method = "GET", token, body } = {}) => {
  const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
before(async () => { config.sessionIdleSec = 1; app = createApp({ dbPath: ":memory:", log: { log() {} }, env: TEST_ENV }); const port = await app.listen(0); base = `http://localhost:${port}`; });
after(() => app.close());

test("single-device login: second login rejected while active, allowed after idle or logout", async () => {
  const su = { body: await approvedSignup(base, "طالب") };
  assert.ok(su.body.token);
  // the session from approvedSignup counts as active -> first login is rejected
  const l1 = await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "password123" } });
  assert.equal(l1.status, 409); assert.equal(l1.body.error, "account_in_use");
  // wrong password never reveals "in use"
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "wrongwrong" } })).status, 401);
  // heartbeat keeps it active
  await sleep(700); assert.equal((await api("/api/auth/heartbeat", { method: "POST", token: su.body.token })).status, 200);
  await sleep(700);
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "password123" } })).status, 409);
  // idle -> new login works and old session is replaced
  await sleep(1300);
  const l2 = await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "password123" } });
  assert.equal(l2.status, 200);
  assert.equal((await api("/api/me", { token: su.body.token })).status, 401);
  // while l2 active, another login is rejected; after explicit logout it works again
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "password123" } })).status, 409);
  await api("/api/auth/logout", { method: "POST", token: l2.body.token });
  assert.equal((await api("/api/auth/login", { method: "POST", body: { login: "طالب", password: "password123" } })).status, 200);
});
