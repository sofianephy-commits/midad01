import puppeteer from "puppeteer-core";
const base = process.env.BASE || "http://localhost:8788";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (p, b, tok) => fetch(base + "/api" + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(b) }).then(async (r) => ({ s: r.status, j: await r.json() }));
const ok = (c, m) => console.log(c ? "PASS" : "FAIL", m);
const n = "ss" + Date.now();
const su = await post("/auth/signup", { name: n, password: "password123" }); ok(su.s === 201, "signup " + su.s);
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
for (const lang of ["ar", "en"]) {
  const ctx = await b.createBrowserContext(); const pg = await ctx.newPage(); await pg.setViewport({ width: 460, height: 560 });
  await pg.evaluateOnNewDocument((x) => localStorage.setItem("lang", x), lang);
  await pg.goto(base + "/"); await pg.waitForSelector("form.card");
  await pg.type("form.card input", n); await pg.type("form.card input[type=password]", "password123"); await pg.click("form.card button.primary"); await sleep(900);
  const toast = await pg.evaluate(() => [...document.querySelectorAll(".ui-toast .ui-msg")].map((e) => e.textContent));
  const inline = await pg.evaluate(() => [...document.querySelectorAll(".field-err")].map((e) => e.textContent));
  console.log(lang, "second login ->", toast, inline);
  ok(toast.some((x) => /مستخدم حاليًا على جهاز آخر|in use on another device/.test(x)), lang + " in-use message shown");
  if (lang === "ar") await pg.screenshot({ path: "/tmp/inuse-ar.png" }); else await pg.screenshot({ path: "/tmp/inuse-en.png" });
  const links = await pg.evaluate(() => [...document.querySelectorAll("button")].map((x) => x.textContent.trim()));
  ok(!links.some((x) => /نسيت|Forgot/.test(x)), lang + " no forgot-password button; buttons=" + links.join("|"));
  ok(await pg.evaluate(() => !document.querySelector("input[type=email]")), lang + " no email input");
  await ctx.close();
}
await b.close();
let r = await post("/auth/login", { email: "ss@hh.com", password: "x" }); ok(r.s === 401, "email login rejected " + r.s);
r = await post("/auth/reset-request", { email: "ss@hh.com" }); ok(r.s === 404, "reset-request route gone " + r.s);
r = await post("/auth/logout", {}, su.j.token); ok(r.s === 200, "logout first session");
r = await post("/auth/login", { login: n, password: "password123" }); ok(r.s === 200, "login works after logout " + r.s);
console.log("NAME", n);
