import puppeteer from "puppeteer-core";
const base = "http://localhost:8788"; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
async function user(name) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1200, height: 800 });
  p.on("pageerror", (e) => console.log("PAGEERROR", name, e.message));
  const r = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: name + Date.now() + "@t.io", password: "password123", name }) }).then((x) => x.json());
  await p.evaluateOnNewDocument((t) => { localStorage.setItem("token", t); localStorage.setItem("lang", "en"); }, r.token);
  return { p, token: r.token, user: r.user };
}
const H = await user("host"), G = await user("guest");
const api = (path, token, method = "GET", body) => fetch(base + "/api" + path, { method, headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: body && JSON.stringify(body) }).then((x) => x.json());
const room = (await api("/rooms", H.token, "POST", { name: "Feat" })).room;
await api("/join/" + room.inviteToken, G.token, "POST", {});
await H.p.goto(base + "/r/" + room.id); await G.p.goto(base + "/r/" + room.id);
await H.p.waitForSelector(".excalidraw"); await G.p.waitForSelector(".excalidraw"); await sleep(1500);
// PDF import by host
const input = await H.p.$('input[type=file]'); await input.uploadFile("/tmp/test.pdf"); await sleep(6000);
// LaTeX by host
H.p.once("dialog", (d) => d.accept("E = mc^2 + \\frac{a}{b}"));
const btns = await H.p.$$("button"); for (const bt of btns) { const tx = await bt.evaluate((n) => n.textContent); if (tx.includes("LaTeX")) { await bt.click(); break; } }
await sleep(3000);
// chat from guest
await G.p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("💬")).click());
await G.p.type(".chat input", "Hello teacher"); await G.p.keyboard.press("Enter"); await sleep(800);
// restrict guest: tools off
await api(`/rooms/${room.id}/members/${G.user.id}`, H.token, "PATCH", { perms: { tools: false } }); await sleep(1500);
const guestPages = await G.p.$$eval(".pagetab", (n) => n.map((x) => x.textContent));
const banner = await G.p.$$eval(".banner", (n) => n.map((x) => x.textContent));
console.log("guest page tabs:", guestPages, "banners:", banner);
await H.p.screenshot({ path: "/tmp/h2.png" }); await G.p.screenshot({ path: "/tmp/g2.png" });
await b.close();
