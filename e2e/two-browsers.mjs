import puppeteer from "puppeteer-core";
const base = process.env.BASE || "http://localhost:8788";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
async function user(name) {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport({ width: 1100, height: 800 });
  const r = await fetch(base + "/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: name + Date.now() + "@t.io", password: "password123", name }) }).then((x) => x.json());
  await p.evaluateOnNewDocument((t) => localStorage.setItem("token", t), r.token);
  return { p, token: r.token };
}
const H = await user("host"), G = await user("guest");
const api = (path, token, method = "GET", body) => fetch(base + "/api" + path, { method, headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: body && JSON.stringify(body) }).then((x) => x.json());
const room = (await api("/rooms", H.token, "POST", { name: "E2E" })).room;
await api("/join/" + room.inviteToken, G.token, "POST", {});
await H.p.goto(base + "/r/" + room.id); await G.p.goto(base + "/r/" + room.id);
await H.p.waitForSelector(".excalidraw", { timeout: 20000 }); await G.p.waitForSelector(".excalidraw", { timeout: 20000 });
await sleep(1500);
// host draws a rectangle (press r, drag)
await H.p.mouse.click(600, 400); await H.p.keyboard.press("r");
await H.p.mouse.move(300, 300); await H.p.mouse.down(); await H.p.mouse.move(450, 400, { steps: 8 }); await H.p.mouse.up();
await sleep(1500);
const count = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("x") || "0"));
await H.p.screenshot({ path: "/tmp/host.png" }); await G.p.screenshot({ path: "/tmp/guest.png" });
// verify via server state through a fresh WS init
const WS = (await import("ws")).default;
const ws = new WS(`${base.replace(/^http/, "ws")}/ws?room=${room.id}&token=${H.token}`);
const init = await new Promise((res) => ws.on("message", (d) => { const m = JSON.parse(d); if (m.t === "init") res(m); }));
console.log("server elements:", init.pages[0].elements.map((e) => e.type));
ws.close(); await b.close();
