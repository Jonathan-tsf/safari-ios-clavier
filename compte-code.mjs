// Real Mobile Safari (iOS simulator): Hop account sign-in with the 6-digit code (amis.X DEV only).
// The sign-in request itself is made beforehand (one email, to the test address only); its code comes in the CODE
// secret. In the page, only the "send me the link" call is answered locally (no second request, no second email):
// the code screen then shows as after a real request, and the code goes to the real DEV server.
// Checks: tapping the field opens the NUMBER keypad, the page does not zoom, a wrong code is refused, the right
// code signs the device in.
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync, spawn } from "node:child_process";
import { randomInt } from "node:crypto";

mkdirSync("out", { recursive: true });
const URL = process.env.URL || "";
const CODE = process.env.CODE || "";
const COURRIEL = "jonat.tapiero+wonderhop@gmail.com";
if (!/^https:\/\/amis\.d24fxhqaj8oukz\.amplifyapp\.com\//.test(URL)) throw new Error("DEV (amis.X) only");
if (!/^\d{6}$/.test(CODE)) throw new Error("CODE secret missing");
// the wrong code: random, never derived from the right one
let FAUX;
do FAUX = Array.from({ length: 6 }, () => String(randomInt(10))).join(""); while (FAUX === CODE);

const devs = JSON.parse(execSync("xcrun simctl list devices available -j").toString()).devices;
const runtime = Object.keys(devs).filter((k) => k.includes("iOS")).sort().pop();
const iphone = devs[runtime].find((d) => d.udid === process.env.UDID) || devs[runtime].find((d) => /^iPhone 1[6-7]( |$)/.test(d.name)) || devs[runtime].find((d) => d.name.startsWith("iPhone"));
const version = runtime.split("iOS-")[1].replace(/-/g, ".");
console.log("device", iphone.name, version, "url", URL);

const opts = {
  hostname: "127.0.0.1", port: 4723, logLevel: "warn", connectionRetryTimeout: 1200000, connectionRetryCount: 0,
  capabilities: {
    platformName: "iOS", browserName: "Safari",
    "appium:automationName": "XCUITest", "appium:deviceName": iphone.name, "appium:platformVersion": version,
    "appium:udid": iphone.udid, "appium:connectHardwareKeyboard": false, "appium:nativeWebTap": true,
    "appium:wdaLaunchTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, "appium:safariInitialUrl": "about:blank",
    "appium:webviewConnectTimeout": 180000, "appium:webkitResponseTimeout": 60000,
  },
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let d;
try { d = await remote(opts); } catch (e) { console.log("session: second try after", e.message); await pause(30000); d = await remote(opts); }

const video = spawn("xcrun", ["simctl", "io", iphone.udid, "recordVideo", "-f", "out/run.mp4"]);
const resultats = {};
let n = 0;
const capture = async (nom) => { await d.saveScreenshot(`out/${String(++n).padStart(2, "0")}-${nom}.png`).catch((e) => console.log("capture", nom, e.message)); };
async function natif(f) {
  const ctx = await d.getContext();
  await d.switchContext("NATIVE_APP");
  try { return await f(); } finally { await d.switchContext(ctx); }
}
const attendre = async (f, s = 40) => { for (let i = 0; i < s; i++) { if (await d.execute(f).catch(() => false)) return true; await pause(1000); } return false; };
/** The keypad shown: digits only (number pad) or letters too. */
const clavier = () => natif(async () => {
  const shown = await d.isKeyboardShown().catch(() => "?");
  const touches = await d.$$(`-ios predicate string:type == "XCUIElementTypeKey"`);
  const noms = [];
  for (const t of touches.slice(0, 40)) noms.push(await t.getAttribute("label").catch(() => "?"));
  return { shown, touches: noms };
});
const taperNatif = (texte) => natif(async () => {
  for (const c of texte) {
    const k = await d.$(`-ios predicate string:type == "XCUIElementTypeKey" AND label == "${c}"`);
    await k.click();
    await pause(150);
  }
});
try {
  await d.url(URL);
  const web = (await d.getContexts()).find((c) => String(c.id ?? c).startsWith("WEBVIEW"));
  if (web) await d.switchContext(String(web.id ?? web));
  const pastille = () => !!document.querySelector('button[aria-label*="compte Hop"]');
  await attendre(pastille);
  // test device: not counted in the stats, then reload
  await d.execute(() => localStorage.setItem("wonderhop.moi", "1")).catch(() => {});
  await d.url(URL);
  await attendre(pastille);
  await pause(2000);
  console.log("bundle", await d.execute(() => [...document.scripts].map((s) => s.src).find((s) => s.includes("/assets/index-")) || "?"));

  // page → screen offset: the account pill seen natively vs in the page
  const centre = (s) => d.execute((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, s);
  const pPage = await centre('button[aria-label*="compte Hop"]');
  const pNatif = await natif(async () => { const e = await d.$(`-ios predicate string:type == "XCUIElementTypeButton" AND label CONTAINS[c] "compte Hop"`); await e.waitForExist({ timeout: 60000 }); const p = await e.getLocation(); const t = await e.getSize(); return { x: p.x + t.width / 2, y: p.y + t.height / 2 }; });
  const dx = pNatif.x - pPage.x, dy = pNatif.y - pPage.y;
  console.log("offset page → screen", JSON.stringify({ pPage, pNatif, dx, dy }));
  const toucher = async (sel) => { const r = await centre(sel); if (!r) return false; await d.execute("mobile: tap", { x: r.x + dx, y: r.y + dy }); return true; };
  await natif(async () => { for (const b of await d.$$(`-ios predicate string:type == "XCUIElementTypeButton" AND (label ==[c] "Close" OR name ==[c] "Close")`)) await b.click().catch(() => {}); }).catch(() => {});

  // the account panel, by a real tap on the pill
  // a first tap is sometimes ignored right after start-up: up to three real taps, then a native click
  const panneauOuvert = () => !!document.querySelector(".panneau-compte input[type=email]");
  let panneauVu = false;
  for (let essai = 0; essai < 3 && !panneauVu; essai++) {
    await toucher('button[aria-label*="compte Hop"]');
    panneauVu = await attendre(panneauOuvert, 8);
    console.log("account pill tap", essai + 1, panneauVu ? "panel open" : "no panel");
  }
  if (!panneauVu) {
    await natif(async () => { await (await d.$(`-ios predicate string:type == "XCUIElementTypeButton" AND label CONTAINS[c] "compte Hop"`)).click(); });
    panneauVu = await attendre(panneauOuvert, 15);
    console.log("account pill native click", panneauVu ? "panel open" : "no panel");
  }
  if (!panneauVu) throw new Error("panneau du compte absent");
  // "send me the link": answered in the page (the request with its email was made before the run)
  await d.execute((courriel) => {
    const f = window.fetch;
    window.fetch = (u, i) => (String(u).includes("/compte/lien") ? Promise.resolve(new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } })) : f(u, i));
    const e = document.querySelector(".panneau-compte input[type=email]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, courriel);
    e.dispatchEvent(new Event("input", { bubbles: true }));
    e.form.requestSubmit();
  }, COURRIEL);
  if (!(await attendre(() => !!document.getElementById("compte-code-champ"), 20))) throw new Error("champ du code absent");
  await pause(1000);
  // the field in view (it sits low in the panel), then measured
  await d.execute(() => document.getElementById("compte-code-champ").scrollIntoView({ block: "center" }));
  await pause(800);
  resultats.avant = await d.execute(() => { const i = document.getElementById("compte-code-champ"); return { inputmode: i.inputMode, autocomplete: i.autocomplete, police: getComputedStyle(i).fontSize, zoom: visualViewport.scale, largeur: innerWidth, scrollLargeur: document.documentElement.scrollWidth }; });
  console.log("RESULTAT avant", JSON.stringify(resultats.avant));
  await capture("ecran-du-code");
  // recorder in the page (Appium stalls on page reads once the keyboard is open)
  await d.execute(() => {
    window.__j = []; const t0 = performance.now();
    const note = (ev) => { const vv = visualViewport, i = document.getElementById("compte-code-champ"), r = i && i.getBoundingClientRect();
      const b = document.querySelector(".compte-code .compte-bouton"), rb = b && b.getBoundingClientRect();
      window.__j.push([Math.round(performance.now() - t0), ev, +vv.scale.toFixed(3), Math.round(vv.height), Math.round(vv.offsetTop), innerWidth, document.documentElement.scrollWidth, document.activeElement && document.activeElement.id, r ? Math.round(r.top) : null, r ? Math.round(r.bottom) : null, i ? i.value.length : null, rb ? Math.round(rb.top) : null, rb ? Math.round(rb.bottom) : null]); };
    window.__ji = setInterval(() => note("."), 100);
    visualViewport.addEventListener("resize", () => note("vv-resize"));
    document.addEventListener("focusin", () => note("focusin"));
  });
  // a real tap on the field
  await toucher("#compte-code-champ");
  console.log("field tapped");
  await pause(4000);
  resultats.clavier = await clavier();
  console.log("RESULTAT clavier", JSON.stringify(resultats.clavier));
  await capture("clavier-ouvert");

  // wrong code, typed on the iOS keypad (sent by itself at the 6th digit)
  await taperNatif(FAUX);
  await pause(5000);
  await capture("code-faux");
  const j = await d.execute(() => window.__j).catch((e) => { console.log("journal illisible", e.message); return []; });
  writeFileSync("out/journal.json", JSON.stringify(j));
  resultats.zoomMax = Math.max(...j.map((x) => x[2]));
  // keyboard open (visible height clearly below the screen): field AND button inside the visible area, above the keyboard
  const ouvert = j.filter((x) => x[3] < 700 && x[1] === ".");
  const dernier = ouvert[ouvert.length - 1];
  if (dernier) {
    const [, , , vvH, vvTop, , , , champHaut, champBas, , boutonHaut, boutonBas] = dernier;
    const hautClavier = vvTop + vvH;
    resultats.visible = { hautClavier, vvTop, champHaut, champBas, boutonHaut, boutonBas,
      champVisible: champHaut >= vvTop && champBas < hautClavier, boutonVisible: boutonHaut >= vvTop && boutonBas < hautClavier };
  }
  console.log("RESULTAT visible au-dessus du clavier", JSON.stringify(resultats.visible ?? "clavier jamais ouvert"));
  resultats.debordeMax = Math.max(...j.map((x) => x[6] - x[5]));
  for (const x of j.filter((x, i) => x[1] !== "." || i % 10 === 0)) console.log("JOURNAL", JSON.stringify(x));
  resultats.faux = await d.execute(() => document.getElementById("compte-code-message")?.textContent ?? null);
  console.log("RESULTAT code faux", JSON.stringify({ message: resultats.faux, zoomMax: resultats.zoomMax, debordeMax: resultats.debordeMax }));

  // no video and no screenshot while the right code is on screen (public repository): the video stops here
  video.kill("SIGINT");
  // clear the field (delete key, else from the page), then the right code on the keypad
  const efface = await natif(async () => { const k = await d.$(`-ios predicate string:type == "XCUIElementTypeKey" AND (label ==[c] "delete" OR label ==[c] "Delete")`); if (!(await k.isExisting())) return false; for (let i = 0; i < 6; i++) { await k.click(); await pause(120); } return true; }).catch(() => false);
  if (!efface) await d.execute(() => { const i = document.getElementById("compte-code-champ"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ""); i.dispatchEvent(new Event("input", { bubbles: true })); i.focus(); });
  console.log("field cleared with", efface ? "the delete key" : "the page");
  await capture("champ-vide");
  await taperNatif(CODE);
  // screenshot only once signed in (the welcome screen, then the game reloads)
  await pause(10500);
  resultats.apres = await d.execute(() => { const c = JSON.parse(localStorage.getItem("cielabysses.compte") || "null"); return { courriel: c && c.courriel, session: !!(c && c.session), zoom: visualViewport.scale }; });
  console.log("RESULTAT connecte", JSON.stringify(resultats.apres));
  await capture("connecte");
} catch (e) {
  console.error(e);
  await d.saveScreenshot("out/erreur.png").catch(() => {});
  process.exitCode = 1;
} finally {
  writeFileSync("out/resultats.json", JSON.stringify(resultats, null, 1));
  video.kill("SIGINT");
  await pause(3000);
  await d.deleteSession().catch(() => {});
}
