import puppeteer from "puppeteer-core";
const base = process.env.BASE || "http://localhost:8788";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"], headless: "new" });
const p = await b.newPage(); await p.setViewport({ width: 460, height: 520 });
let native = 0; p.on("dialog", async (d) => { native++; await d.dismiss(); });
const toastText = () => p.evaluate(() => [...document.querySelectorAll(".ui-toast .ui-msg")].map((e) => e.textContent));
const fieldErr = () => p.evaluate(() => [...document.querySelectorAll(".field-err")].map((e) => e.textContent));
const setLang = async (l) => { await p.evaluateOnNewDocument((x) => localStorage.setItem("lang", x), l); };
for (const lang of ["ar", "en"]) {
  const ctx = await b.createBrowserContext(); const pg = await ctx.newPage(); await pg.setViewport({ width: 460, height: 520 });
  pg.on("dialog", async (d) => { native++; await d.dismiss(); });
  await pg.evaluateOnNewDocument((x) => localStorage.setItem("lang", x), lang);
  await pg.goto(base + "/"); await pg.waitForSelector("form.card");
  const T = () => pg.evaluate(() => [...document.querySelectorAll(".ui-toast .ui-msg")].map((e) => e.textContent));
  const F = () => pg.evaluate(() => [...document.querySelectorAll(".field-err")].map((e) => e.textContent));
  const click = (txt) => pg.evaluate((t) => [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === t)?.click(), txt);
  const submit = () => pg.click("form.card button.primary");
  await submit(); await sleep(400);
  console.log(lang, "login empty ->", await T(), await F());
  await pg.screenshot({ path: `/tmp/t-${lang}-empty.png` });
  // wrong password
  await pg.type("form.card input", "nobody"); await pg.type("form.card input[type=password]", "wrongwrong"); await submit(); await sleep(800);
  console.log(lang, "wrong pw ->", await T());
  await pg.screenshot({ path: `/tmp/t-${lang}-wrong.png` });
  // signup flow
  const signupLabel = lang === "ar" ? "إنشاء حساب" : "Sign up";
  await click(signupLabel); await sleep(300); await pg.click("form.card button.primary"); await sleep(300);
  console.log(lang, "signup empty ->", await F());
  const nm = "u" + lang + Date.now();
  await pg.type("form.card input", nm); await pg.type("form.card input[type=password]", "short"); await pg.click("form.card button.primary"); await sleep(300);
  console.log(lang, "short pw ->", await F());
  await pg.$eval("form.card input[type=password]", (e) => (e.value = "")); await pg.type("form.card input[type=password]", "password123"); await pg.click("form.card button.primary"); await sleep(1200);
  console.log(lang, "signup ok ->", await T());
  await pg.screenshot({ path: `/tmp/t-${lang}-ok.png` });
  // room delete dialog + duplicate name
  await pg.type("input.grow", "r"); await pg.keyboard.press("Enter"); await sleep(1500);
  await pg.goto(base + "/"); await pg.waitForSelector(".roomitem"); 
  await pg.evaluate(() => document.querySelector("button.danger")?.click()); await sleep(400);
  console.log(lang, "confirm dialog ->", await pg.evaluate(() => document.querySelector(".ui-dialog-msg")?.textContent));
  await pg.screenshot({ path: `/tmp/t-${lang}-dialog.png` });
  await pg.evaluate(() => [...document.querySelectorAll(".ui-dialog-actions button")][1].click()); await sleep(900);
  console.log(lang, "deleted ->", await T());
  await ctx.close();
}
console.log("native dialogs shown:", native);
await b.close();
