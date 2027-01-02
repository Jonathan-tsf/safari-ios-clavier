// Is the window counted as "seen" when the tab is only passing by? (test site, in-memory demo data, nothing is sent)
import { chromium, webkit, devices } from "playwright";
const BASE = "https://carte-hopwink.d24fxhqaj8oukz.amplifyapp.com/en/?mock&fini&essais=envoi-b", K = "wonderhop.carte-hopwink";
const hide = (p, h) => p.evaluate((h) => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") }); document.dispatchEvent(new Event("visibilitychange")); }, h);
for (const [nom, engine, dev] of [["iphone", webkit, devices["iPhone 15"]], ["android", chromium, devices["Pixel 7"]]]) {
  const b = await engine.launch();
  const ouvrir = async () => {
    const c = await b.newContext({ ...dev, locale: "en-US" }); await c.route(/hopwink\.io\/\?/, (r) => r.fulfill({ contentType: "text/html", body: "ok" }));
    const p = await c.newPage(); p.setDefaultTimeout(40000); p.on("pageerror", (e) => console.log("  page error", e.message.slice(0, 160)));
    await p.addInitScript(([k]) => { for (const s of [sessionStorage, localStorage]) if (!s.getItem(k)) s.setItem(k, '{"jours":[1],"clic":1}'); }, [K]);
    await p.goto(BASE, { waitUntil: "load" }); await p.locator(".hw-jouer").waitFor(); return { c, p };
  };
  const vues = (p) => p.evaluate((k) => Math.max(...[sessionStorage, localStorage].map((s) => JSON.parse(s.getItem(k) ?? '{"jours":[]}').jours.length)) - 1, K);
  for (const [cas, attendu, faire] of [
    ["left after 1 s, 6 s behind", 0, async (p) => { await p.waitForTimeout(1000); await hide(p, true); await p.waitForTimeout(6000); }],
    ["left after 1 s, back 4 s", 1, async (p) => { await p.waitForTimeout(1000); await hide(p, true); await p.waitForTimeout(1500); await hide(p, false); await p.waitForTimeout(4000); }],
    ["stays 4 s", 1, async (p) => { await p.waitForTimeout(4000); }],
    ["Maybe later at once", 1, async (p) => { await p.locator(".hw-tard").tap(); await p.waitForTimeout(500); if (await p.locator(".hw-jouer").count()) console.log("  window still there"); }],
    ["Play at once", 1, async (p, c) => { const [t] = await Promise.all([c.waitForEvent("page"), p.locator(".hw-jouer").tap()]); await p.waitForTimeout(500); console.log("  tab", t.url().slice(0, 90)); }],
  ]) {
    const { c, p } = await ouvrir(); try { await faire(p, c); const v = await vues(p); console.log(nom, "|", cas, "| seen:", v, v === attendu ? "OK" : `WRONG (expected ${attendu})`); } catch (e) { console.log(nom, "|", cas, "| FAILED", e.message.split("\n")[0]); } await c.close();
  }
  await b.close();
}
