// Real Mobile Safari (iOS simulator), Wonderhop Arena: loads a list of public pages, and for each one takes
// screenshots, a short video clip, page measurements (controls off screen or near the bottom bar, cut text, horizontal
// overflow, animation frames, countdown text twice) and the Safari console errors.
// On the frozen "question" screen: taps the answer field natively, checks the iOS keyboard, types, submits.
// LOT=prod: wonderhop.io home, then the Arena waiting room (loaded ONCE). LOT=dev: the frozen screens of the dev preview.
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync, spawn } from "node:child_process";

mkdirSync("out", { recursive: true });
const LOT = process.env.LOT || "dev";
const DEV = "https://tournoi.d24fxhqaj8oukz.amplifyapp.com";
const PAGES = {
  prod: [
    { nom: "drapeau-prod", url: "https://wonderhop.io/robots.txt", drapeau: true },
    { nom: "accueil-prod", url: "https://wonderhop.io/fr/" },
    { nom: "arene-prod", url: "https://wonderhop.io/arene.html?lang=fr", attente: 12000 },
    { nom: "drapeau-dev", url: `${DEV}/robots.txt`, drapeau: true },
    { nom: "accueil-dev", url: `${DEV}/fr/?mock&boutons=f&tournoi_dans=20` },
  ],
  dev: [
    { nom: "drapeau-dev", url: `${DEV}/robots.txt`, drapeau: true },
    { nom: "question", url: `${DEV}/arene.html?mock&scenario=question&lang=fr`, clavier: true },
    { nom: "verdict-sauve", url: `${DEV}/arene.html?mock&scenario=verdict-sauve&lang=fr` },
    { nom: "fin-gagne", url: `${DEV}/arene.html?mock&scenario=fin-gagne&lang=fr` },
    { nom: "attente", url: `${DEV}/arene.html?mock&scenario=attente&lang=fr` },
  ],
}[LOT];
const devs = JSON.parse(execSync("xcrun simctl list devices available -j").toString()).devices;
const runtime = Object.keys(devs).filter((k) => k.includes("iOS")).sort().pop();
const iphone = devs[runtime].find((d) => d.udid === process.env.UDID) || devs[runtime].find((d) => /^iPhone 1[6-7]( |$)/.test(d.name)) || devs[runtime].find((d) => d.name.startsWith("iPhone"));
const version = runtime.split("iOS-")[1].replace(/-/g, ".");
console.log("device", iphone.name, version, "lot", LOT);

const opts = {
  hostname: "127.0.0.1", port: 4723, logLevel: "warn", connectionRetryTimeout: 900000, connectionRetryCount: 0,
  capabilities: {
    platformName: "iOS", browserName: "Safari",
    "appium:automationName": "XCUITest", "appium:deviceName": iphone.name, "appium:platformVersion": version,
    "appium:udid": iphone.udid, "appium:connectHardwareKeyboard": false, "appium:nativeWebTap": true,
    "appium:wdaLaunchTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 900, "appium:safariInitialUrl": "about:blank",
    "appium:webviewConnectTimeout": 180000, "appium:webkitResponseTimeout": 60000, "appium:showSafariConsoleLog": true,
    // the Arena animates all the time: XCTest must not wait for the app to be idle
    "appium:waitForQuiescence": false, "appium:waitForIdleTimeout": 0, "appium:animationCoolOffTimeout": 0,
  },
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const tDebut = Date.now(), t = () => `+${((Date.now() - tDebut) / 1000).toFixed(0)}s`;
const bilan = { device: `${iphone.name} iOS ${version}`, lot: LOT, pages: [] };
const ecrire = () => writeFileSync("out/bilan.json", JSON.stringify(bilan, null, 1));
/** a call that cannot hang the whole run */
const borne = (p, ms, nom) => Promise.race([p, pause(ms).then(() => { throw new Error(`${nom}: plus de ${ms / 1000} s`); })]);
setTimeout(() => { console.log("WATCHDOG 42 min"); bilan.watchdog = true; ecrire(); process.exit(1); }, 42 * 60 * 1000).unref();

let d;
console.log("session…");
try { d = await remote(opts); } catch (e) { console.log("session: second try after", e.message); await pause(30000); d = await remote(opts); }
console.log("session ouverte", t());

let web = null, n = 0;
const enNatif = () => d.switchContext("NATIVE_APP");
const enWeb = async () => {
  const l = (await d.getContexts()).map((c) => String(c.id ?? c)).filter((c) => c.startsWith("WEBVIEW"));
  if (!l.includes(web)) web = l[l.length - 1];
  await d.switchContext(web);
};
const capture = async (nom) => { const f = `out/${String(++n).padStart(2, "0")}-${nom}.png`; await borne(d.saveScreenshot(f), 90000, "capture").catch((e) => console.log("capture ratée", nom, e.message)); return f; };
const clip = (nom, s) => { const p = spawn("xcrun", ["simctl", "io", iphone.udid, "recordVideo", "--codec", "h264", "-f", `out/${nom}.mp4`]); setTimeout(() => p.kill("SIGINT"), s * 1000); return p; };
async function trouver(pred, ms = 20000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    const l = await d.$$(`-ios predicate string:${pred}`).catch(() => []);
    for (const e of l) { if (await e.isDisplayed().catch(() => false)) return e; }
    await pause(400);
  }
  return null;
}
const rectN = async (e) => { try { const r = await e.getElementRect(e.elementId); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bas: Math.round(r.y + r.height) }; } catch { return null; } };
const taperSur = async (e) => { const r = await e.getElementRect(e.elementId); await d.execute("mobile: tap", { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }); };
const fermerAstuces = async () => {
  const b = await d.$$(`-ios predicate string:type == "XCUIElementTypeButton" AND (label ==[c] "Close" OR name ==[c] "Close")`).catch(() => []);
  for (const x of b) { await x.click().catch(() => {}); console.log("astuce Safari fermée"); }
};
const erreursConsole = async () => {
  try {
    const l = await borne(d.getLogs("safariConsole"), 30000, "console");
    return l.filter((m) => /error|exception|warn/i.test(JSON.stringify(m.level ?? m)) || /error|exception|uncaught/i.test(JSON.stringify(m.message ?? m))).map((m) => JSON.stringify(m).slice(0, 400)).slice(0, 30);
  } catch (e) { return [`console illisible: ${e.message}`]; }
};

/* page measurements: viewport, safe areas, controls (off screen / near the bottom / covered), cut text, overflow */
const MESURE = () => {
  const W = innerWidth, H = innerHeight, vv = visualViewport;
  const R = (r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
  const vis = (e) => { const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  if (!window.__rf) {
    window.__rf = 0; window.__rf0 = performance.now(); window.__err = [];
    const f = () => { window.__rf++; requestAnimationFrame(f); }; requestAnimationFrame(f);
    addEventListener("error", (e) => window.__err.push(String(e.message || e.target?.src || e.type).slice(0, 200)), true);
    addEventListener("unhandledrejection", (e) => window.__err.push("rejection " + String(e.reason).slice(0, 200)));
  }
  const p = document.createElement("div");
  p.style.cssText = "position:fixed;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);left:env(safe-area-inset-left);right:env(safe-area-inset-right);visibility:hidden;pointer-events:none";
  document.body.appendChild(p); const pr = p.getBoundingClientRect(); p.remove();
  const ctrl = [...document.querySelectorAll("button,a[href],input,select,textarea,[role=button]")].filter(vis).slice(0, 50).map((e) => {
    const r = e.getBoundingClientRect(), x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    let dessus = null;
    if (x >= 0 && x < W && y >= 0 && y < H) { const h = document.elementFromPoint(x, y); if (h && h !== e && !e.contains(h) && !h.contains(e)) dessus = h.tagName.toLowerCase() + "." + String(h.className).slice(0, 40); }
    return { el: e.tagName.toLowerCase() + "." + String(e.className).trim().split(/\s+/).slice(0, 3).join("."), txt: (e.innerText || e.value || e.getAttribute("aria-label") || e.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 40), r: R(r), horsEcran: r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1, dans60duBas: r.bottom > H - 60, dessus, desactive: !!e.disabled };
  });
  const coupes = [...document.querySelectorAll("body *")].filter((e) => e.childElementCount === 0 && (e.textContent || "").trim().length > 1 && vis(e)).map((e) => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    const deb = (e.scrollWidth > e.clientWidth + 1 && s.overflowX !== "visible") || (e.scrollHeight > e.clientHeight + 2 && s.overflowY === "hidden");
    const hors = r.right > W + 1 || r.left < -1 || r.bottom > H + 1;
    return deb || hors ? { txt: e.textContent.trim().slice(0, 50), r: R(r), deborde: deb, horsEcran: hors, ellipse: s.textOverflow === "ellipsis" } : null;
  }).filter(Boolean).slice(0, 25);
  const se = document.scrollingElement;
  return {
    url: location.href, titre: document.title, W, H, vvH: Math.round(vv.height), vvTop: Math.round(vv.offsetTop), dpr: devicePixelRatio,
    zoneSure: { haut: Math.round(pr.top), bas: Math.round(H - pr.bottom), gauche: Math.round(pr.left), droite: Math.round(W - pr.right) },
    scrollW: se.scrollWidth, scrollH: se.scrollHeight, debordeHorizontal: se.scrollWidth > W + 1, scrollY,
    canvas: [...document.querySelectorAll("canvas")].map((c) => { const r = c.getBoundingClientRect(); return [c.width, c.height, ...R(r)]; }),
    audio: [...document.querySelectorAll("audio,video")].map((a) => [a.tagName, a.paused, a.muted, (a.currentSrc || "").slice(-40)]),
    images: Math.round(window.__rf / ((performance.now() - window.__rf0) / 1000 || 1)), imagesTotal: window.__rf,
    erreursPage: window.__err, texte: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 700),
    chiffres: ((document.body.innerText || "").match(/\d{1,2}\s?[:h]\s?\d{2}(\s?[:m]\s?\d{2})?|\b\d+\s?(s|min|sec)\b/g) || []).slice(0, 8),
    controles: ctrl, textesCoupes: coupes,
  };
};

/* the in-page recorder for the keyboard step (Appium blocks on page reads once the keyboard is open) */
const ENREGISTREUR = () => {
  window.__j = []; const t0 = performance.now();
  const R = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
  const note = (ev) => {
    const vv = visualViewport, c = document.querySelector("input.champ");
    window.__j.push([Math.round(performance.now() - t0), ev, Math.round(vv.height), Math.round(vv.offsetTop), Math.round(scrollY), innerHeight,
      R("input.champ"), R("form.arene-saisie button[type=submit]"), R(".arene-saisie"), c && c.value, document.activeElement && (document.activeElement.tagName + "." + document.activeElement.className)]);
  };
  window.__ji = setInterval(() => note("."), 150);
  visualViewport.addEventListener("resize", () => note("vv-resize")); visualViewport.addEventListener("scroll", () => note("vv-scroll"));
  document.addEventListener("focusin", () => note("focusin")); document.addEventListener("focusout", () => note("focusout"));
  document.addEventListener("touchstart", () => note("TOUCHER"), { capture: true, passive: true });
  document.addEventListener("submit", () => note("SUBMIT"), true);
  document.addEventListener("input", () => note("input"), true);
  const c = document.querySelector("input.champ"), b = document.querySelector("form.arene-saisie button[type=submit]");
  return { champ: c ? [c.placeholder, c.disabled, c.getAttribute("aria-disabled")] : null, bouton: b ? [b.innerText, b.disabled] : null };
};

async function clavier(p) {
  const k = {};
  await enWeb();
  k.avant = await borne(d.execute(ENREGISTREUR), 60000, "enregistreur").catch((e) => e.message);
  await enNatif();
  const champ = await trouver(`type == "XCUIElementTypeTextField"`, 30000);
  k.champNatifAvant = champ ? await rectN(champ) : null;
  if (!champ) { k.erreur = "champ natif introuvable"; return k; }
  await taperSur(champ);
  k.toucheA = t();
  await pause(2500);
  k.clavierIOS = await d.isKeyboardShown().catch(() => "?");
  const kb = await trouver(`type == "XCUIElementTypeKeyboard"`, 15000);
  k.clavierNatif = kb ? await rectN(kb) : null;
  k.champNatifClavier = await rectN(champ);
  k.champAuDessusDuClavier = k.clavierNatif && k.champNatifClavier ? k.champNatifClavier.bas <= k.clavierNatif.y : null;
  p.captures.push(await capture(`${p.nom}-clavier`));
  try { await champ.addValue("pizza"); } catch (e) { k.addValue = e.message.split("\n")[0]; try { await d.keys("pizza".split("")); } catch (e2) { k.keys = e2.message.split("\n")[0]; } }
  await pause(800);
  k.valeur = await champ.getAttribute("value").catch(() => "?");
  const valider = await trouver(`type == "XCUIElementTypeButton" AND label ==[c] "Valider"`, 10000);
  k.validerNatif = valider ? await rectN(valider) : null;
  k.validerAuDessusDuClavier = k.clavierNatif && k.validerNatif ? k.validerNatif.bas <= k.clavierNatif.y : null;
  k.validerActif = valider ? await valider.isEnabled().catch(() => "?") : null;
  p.captures.push(await capture(`${p.nom}-tape`));
  if (valider) { await taperSur(valider); k.valide = "bouton Valider"; }
  else {
    const go = await trouver(`(type == "XCUIElementTypeButton" OR type == "XCUIElementTypeKey") AND (label ==[c] "go" OR label ==[c] "aller" OR label ==[c] "Return")`, 5000);
    if (go) { await taperSur(go); k.valide = "touche go"; } else k.valide = "rien à toucher";
  }
  await pause(3000);
  k.clavierApres = await d.isKeyboardShown().catch(() => "?");
  p.captures.push(await capture(`${p.nom}-apres-valider`));
  await enWeb();
  const j = await borne(d.execute(() => { clearInterval(window.__ji); return window.__j; }), 90000, "journal").catch((e) => { k.journal = e.message; return []; });
  writeFileSync(`out/journal-${p.nom}.json`, JSON.stringify(j));
  let avant = "";
  for (const [ms, ev, h, top, sy, ih, c, v, f, val, act] of j) {
    const l = `vvH ${h} vvTop ${top} scrollY ${sy} innerH ${ih} champ ${c} valider ${v} panneau ${f} val "${val}" focus ${act}`;
    const sous = c && h < ih - 100 && c[1] > top + h + 1 ? "  <-- CHAMP SOUS LE CLAVIER" : "";
    if (l !== avant || ev !== ".") console.log(`JOURNAL ${String(ms).padStart(6)} ${ev.padEnd(10)} ${l}${sous}`);
    avant = l;
  }
  return k;
}

try {
  for (const pg of PAGES) {
    const p = { nom: pg.nom, url: pg.url, debut: t(), captures: [] };
    bilan.pages.push(p);
    try {
      await enWeb();
      await borne(d.url(pg.url), 120000, "chargement");
      p.charge = t();
      if (pg.drapeau) {
        // test device: same flag as Jonathan's own devices (not counted in the stats)
        p.drapeau = await borne(d.execute(() => { localStorage.setItem("wonderhop.moi", "1"); return localStorage.getItem("wonderhop.moi"); }), 60000, "drapeau").catch((e) => e.message);
        console.log("PAGE", JSON.stringify(p));
        ecrire();
        continue;
      }
      const v = clip(pg.nom, 10);
      await pause(pg.attente || 7000);
      await enNatif(); await fermerAstuces();
      p.captures.push(await capture(pg.nom));
      await enWeb();
      p.m1 = await borne(d.execute(MESURE), 90000, "mesure").catch((e) => e.message);
      await pause(3000);
      p.m2 = await borne(d.execute(() => ({ images: window.__rf, ms: Math.round(performance.now() - window.__rf0), texte: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 300), chiffres: ((document.body.innerText || "").match(/\d{1,2}\s?[:h]\s?\d{2}(\s?[:m]\s?\d{2})?|\b\d+\s?(s|min|sec)\b/g) || []).slice(0, 8), erreursPage: window.__err })), 60000, "mesure2").catch((e) => e.message);
      p.captures.push(await capture(`${pg.nom}-b`));
      v.kill("SIGINT");
      if (pg.clavier) p.clavier = await clavier(p).catch((e) => ({ erreur: e.message }));
      await enWeb().catch(() => {});
      p.console = await erreursConsole();
    } catch (e) { p.erreur = e.message; console.log("page en erreur", pg.nom, e.message); await d.saveScreenshot(`out/erreur-${pg.nom}.png`).catch(() => {}); }
    p.fin = t();
    console.log("PAGE", JSON.stringify(p).slice(0, 6000));
    ecrire();
  }
} catch (e) {
  console.error(e);
  bilan.erreurScript = String(e.message || e);
  process.exitCode = 1;
} finally {
  ecrire();
  await pause(2000);
  await borne(d.deleteSession(), 30000, "fin").catch(() => {});
  process.exit(process.exitCode || 0);
}
