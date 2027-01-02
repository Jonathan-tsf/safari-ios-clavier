// Where does "Home" fall on the end-of-day screen, by screen size and engine? Does the window open after it, and is its link on screen?
import { chromium, webkit } from "playwright";
import { mkdirSync } from "node:fs";
mkdirSync("out", { recursive: true });
const BASE = "https://carte-hopwink.d24fxhqaj8oukz.amplifyapp.com/en/";
const ALL = [["webkit", "iphone-393x659", 393, 659], ["webkit", "iphone-small-375x548", 375, 548], ["webkit", "iphone-max-430x739", 430, 739], ["chromium", "android-412x785", 412, 785], ["chromium", "android-360x660", 360, 660], ["chromium", "android-size-of-iphone-393x659", 393, 659], ["chromium", "desktop-1440x800", 1440, 800]];
const UA = { webkit: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1", chromium: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36" };
for (const [engine, nom, width, height] of ALL.filter((_, i) => i % 4 === Number(process.env.PART))) {
  const phone = width < 800;
  const c = await { chromium, webkit }[engine].launchPersistentContext(`/tmp/p-${nom}`, { viewport: { width, height }, locale: "en-US", deviceScaleFactor: 2, hasTouch: phone, isMobile: phone, ...(phone ? { userAgent: UA[engine] } : {}) });
  await c.route(/hopwink\.io/, (r) => r.fulfill({ contentType: "text/html", body: "ok" }));
  const p = await c.newPage(); p.setDefaultTimeout(20000); p.on("pageerror", (e) => console.log("  page error", e.message.slice(0, 160)));
  try {
    await p.goto(BASE + "?mock&fini&fin4&essais=envoi-b&carte-hopwink=retour", { waitUntil: "load" });
    const home = p.locator(".fin-actions button").last(); await home.waitFor(); await p.waitForTimeout(2500);
    await p.screenshot({ path: `out/${nom}-1.png` });
    const m = await p.evaluate(() => { const q = (s) => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top) : null; }; const h = [...document.querySelectorAll(".fin-actions button")].pop().getBoundingClientRect(); return { homeTop: Math.round(h.top), homeBottom: Math.round(h.bottom), share: q(".fin-partage-or"), unlimited: q(".fin-illimite"), inner: innerHeight, compact: !!document.querySelector(".fin-compacte") }; });
    console.log(nom, JSON.stringify(m), "home visible at once:", m.homeBottom <= m.inner, "| screens down:", (m.homeBottom / m.inner).toFixed(2));
    await home.scrollIntoViewIfNeeded(); const t = Date.now(); await (phone ? home.tap() : home.click());
    const link = p.locator('a[href*="hopwink.io"]').first(); await link.waitFor({ timeout: 15000 }); console.log("  window open after", Date.now() - t, "ms"); await p.waitForTimeout(600);
    const r = await link.boundingBox(); console.log("  link", JSON.stringify(r && { top: Math.round(r.y), bottom: Math.round(r.y + r.height) }), "on screen:", r.y + r.height <= height); await p.screenshot({ path: `out/${nom}-2.png` });
    const [tab] = await Promise.all([c.waitForEvent("page", { timeout: 8000 }).catch(() => null), phone ? link.tap() : link.click()]); console.log("  new tab:", tab ? tab.url() || "opened" : "NONE", "| same page:", p.url().slice(0, 60));
  } catch (e) { console.log(nom, "FAILED", e.message.split("\n")[0]); await p.screenshot({ path: `out/${nom}-fail.png` }).catch(() => {}); }
  await c.close();
}
