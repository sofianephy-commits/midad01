// Unit tests for the monthly RTC egress meter and its hard cutoff.
import test from "node:test";
import assert from "node:assert/strict";
import { createUsageMeter } from "../rtc.mjs";

const memStore = () => {
  let v = null;
  return { load: () => (v ? JSON.parse(v) : null), save: (u) => { v = JSON.stringify(u); } };
};

test("accrues subscriber-seconds with safety factor", () => {
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const meter = createUsageMeter(undefined, 900e9, () => now);
  meter.addSub("u1|sess|cam-1", { kind: "cam", subUserId: "u1", pubSessionId: "sess" });
  now += 3600_000; // one hour of one camera viewer
  meter.accrue();
  // 150_000 B/s x 3600 s x 1.25 = 675 MB
  assert.equal(meter.usage().bytes, 675_000_000);
  assert.equal(meter.usage().blocked, false);
});

test("trips hard cutoff at the limit, clears subs, fires onTrip", () => {
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  let tripped = 0;
  const meter = createUsageMeter(undefined, 1_000_000, () => now);
  meter.setOnTrip(() => tripped++);
  meter.addSub("u1|sess|cam-1", { kind: "cam", subUserId: "u1", pubSessionId: "sess" });
  now += 10_000; // 10 s x 150 kB/s x 1.25 = 1.875 MB > 1 MB limit
  assert.throws(() => meter.check(), /monthly_limit/);
  assert.equal(meter.usage().blocked, true);
  assert.equal(tripped, 1);
  assert.throws(() => meter.check(), /monthly_limit/);
});

test("persists usage and restores blocked state via attachStore", () => {
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const store = memStore();
  const m1 = createUsageMeter(store, 1_000_000, () => now);
  m1.addSub("u1|s|cam-1", { kind: "cam", subUserId: "u1", pubSessionId: "s" });
  now += 10_000;
  m1.accrue();
  assert.equal(m1.usage().blocked, true);
  // fresh meter (simulated restart) adopts persisted state
  const m2 = createUsageMeter(undefined, 1_000_000, () => now);
  m2.attachStore(store);
  assert.equal(m2.usage().blocked, true);
  assert.throws(() => m2.check(), /monthly_limit/);
});

test("resets on calendar month rollover", () => {
  let now = Date.UTC(2026, 11, 31, 23, 0, 0);
  const meter = createUsageMeter(undefined, 1_000_000, () => now);
  meter.addSub("u1|s|cam-1", { kind: "cam", subUserId: "u1", pubSessionId: "s" });
  now += 10_000;
  meter.accrue();
  assert.equal(meter.usage().blocked, true);
  now = Date.UTC(2027, 0, 1, 0, 0, 0); // next month
  meter.accrue();
  assert.equal(meter.usage().blocked, false);
  assert.equal(meter.usage().bytes, 0);
  assert.equal(meter.usage().month, "2027-01");
});

test("endSubsWhere finalizes only matching subscriptions", () => {
  let now = Date.UTC(2026, 11, 10, 12, 0, 0);
  const meter = createUsageMeter(undefined, 900e9, () => now);
  meter.addSub("a", { kind: "cam", subUserId: "u1", pubSessionId: "p1" });
  meter.addSub("b", { kind: "mic", subUserId: "u2", pubSessionId: "p1" });
  now += 1000;
  meter.endSubsWhere((s) => s.subUserId === "u1");
  meter.accrue();
  // cam sub: 1 s x 150k x 1.25 = 187_500; mic sub: 1 s x 12k x 1.25 = 15_000
  assert.equal(meter.usage().bytes, 187_500 + 15_000);
});
