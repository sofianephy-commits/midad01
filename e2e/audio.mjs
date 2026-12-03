import puppeteer from "puppeteer-core";
import WebSocket from "ws";
import { RoomServiceClient } from "livekit-server-sdk";
const base = process.env.BASE || "http://localhost:8788"; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lk = new RoomServiceClient(process.env.LK_HTTP || "http://localhost:7880", process.env.LIVEKIT_API_KEY || "devkey", process.env.LIVEKIT_API_SECRET || "secret");
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"] });
async function user(name) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1300, height: 800 });
  p.on("pageerror", (e) => console.log("PAGEERROR", name, e.message));
  const r = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: name + Date.now() + "@t.io", password: "password123", name }) }).then((x) => x.json());
  await p.evaluateOnNewDocument((t) => { localStorage.setItem("token", t); localStorage.setItem("lang", "en"); }, r.token);
  return { p, token: r.token, user: r.user };
}
const H = await user("host"), G = await user("guest");
const call = (path, token, method = "GET", body) => fetch(base + "/api" + path, { method, headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: body && JSON.stringify(body) }).then((x) => x.json());
const room = (await call("/rooms", H.token, "POST", { name: "Audio" })).room;
await call("/join/" + room.inviteToken, G.token, "POST", {});
const click = (p, txt) => p.evaluate((t) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(t) || x.title === t); if (b) { b.click(); return true; } return false; }, txt);
for (const u of [H, G]) { await u.p.goto(base + "/r/" + room.id); await u.p.waitForSelector(".excalidraw"); }
await sleep(1500);
for (const u of [H, G]) { await click(u.p, "Audio & video"); await u.p.waitForSelector(".modal button.primary"); await sleep(800); await u.p.click(".modal button.primary"); }
await sleep(3000);
const tracks = async (u) => { try { const p = await lk.getParticipant(room.id, u.user.id); return p.tracks.map((t) => ({ muted: t.muted, src: t.source })); } catch (e) { return "absent"; } };
const ok = (c, m) => console.log(c ? "PASS" : "FAIL", m);
ok((await lk.listParticipants(room.id)).length === 2, "both joined LiveKit room");
ok((await tracks(G)).length === 0, "joining does NOT turn the mic on by itself");
await click(G.p, "Microphone"); await sleep(2000);
let gt = await tracks(G); ok(gt.length === 1 && !gt[0].muted, "guest turns own mic on -> published " + JSON.stringify(gt));
// host mutes guest via WS
const hw = new WebSocket(`${base.replace(/^http/, "ws")}/ws?room=${room.id}&token=${H.token}`); await new Promise((r) => hw.on("open", r)); await sleep(500);
hw.send(JSON.stringify({ t: "mute", userId: G.user.id })); await sleep(1500);
gt = await tracks(G); ok(gt.length === 1 && gt[0].muted, "host 'mute now' mutes guest " + JSON.stringify(gt));
// revoke mic permission -> SFU drops publishing
await call(`/rooms/${room.id}/members/${G.user.id}`, H.token, "PATCH", { perms: { mic: false } }); await sleep(2000);
gt = await tracks(G); ok(gt.length === 0, "mic permission revoked -> track gone " + JSON.stringify(gt));
const disabled = await G.p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.title === "Microphone")?.disabled); ok(disabled === true, "guest mic button disabled");
// ask to speak: permission restored, but mic stays off until the guest accepts
G.p.once("dialog", async (d) => { await sleep(500); const mid = await tracks(G); ok(mid.length === 0, "invite alone did not turn mic on"); await d.accept(); });
hw.send(JSON.stringify({ t: "mic-invite", userId: G.user.id })); await sleep(3500);
gt = await tracks(G); ok(gt.length === 1 && !gt[0].muted, "guest accepted invite -> mic on " + JSON.stringify(gt));
// mic lock for all
await call(`/rooms/${room.id}`, H.token, "PATCH", { micLock: true }); await sleep(2000);
gt = await tracks(G); ok(gt.length === 0, "room mic lock -> guest mic cut " + JSON.stringify(gt));
await H.p.screenshot({ path: "/tmp/audio-host.png" });
hw.close(); await b.close();
