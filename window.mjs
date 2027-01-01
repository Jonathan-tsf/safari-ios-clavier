// Real Mobile Safari (iOS simulator): end-of-day screen -> "Home" button visible? -> does the window open on the home page? -> does its link open a tab?
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
mkdirSync("out", { recursive: true });
const BASE = process.env.URL, SAFARI = "com.apple.mobilesafari";
const devs = JSON.parse(execSync("xcrun simctl list devices available -j").toString()).devices;
const runtime = Object.keys(devs).filter((k) => k.includes("iOS")).sort().pop();
const iphone = devs[runtime].find((d) => d.udid === process.env.UDID), version = runtime.split("iOS-")[1].replace(/-/g, ".");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const caps = { hostname: "127.0.0.1", port: 4723, logLevel: "warn", connectionRetryTimeout: 1200000, connectionRetryCount: 0, capabilities: {
  platformName: "iOS", "appium:automationName": "XCUITest", "appium:deviceName": iphone.name, "appium:platformVersion": version, "appium:udid": iphone.udid, "appium:bundleId": SAFARI,
  "appium:wdaLaunchTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, "appium:noReset": true, "appium:nativeWebTap": true,
  "appium:webviewConnectTimeout": 60000, "appium:webkitResponseTimeout": 60000, "appium:includeSafariInWebviews": true } };
console.log("device", iphone.name, version);
let d; try { d = await remote(caps); } catch (e) { console.log("second try after", e.message); await pause(30000); d = await remote(caps); }
let n = 0; const shot = async (nom) => { await d.saveScreenshot(`out/${String(++n).padStart(2, "0")}-${nom}.png`).catch((e) => console.log("shot", e.message)); };
const webs = async () => (await d.getContexts().catch(() => [])).map((c) => String(c.id ?? c)).filter((c) => c.startsWith("WEBVIEW"));
const page = async (q) => { for (let i = 0; i < 10; i++) { for (const c of (await webs()).reverse()) { await d.switchContext(c).catch(() => {}); if ((await d.execute(() => location.href).catch(() => "")).includes(q)) return true; } await pause(2500); } return false; };
const ETAT = () => { const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
  const vv = visualViewport, all = [...document.querySelectorAll("button")], home = all.find((b) => /^(home|menu|accueil)$/i.test(b.textContent.trim()));
  return { inner: innerHeight, vv: Math.round(vv.height), scroll: Math.round(scrollY), doc: document.documentElement.scrollHeight, home: r(home), homeText: home?.textContent.trim() ?? null, share: r(document.querySelector(".fin-partage-or")), fin: !!document.querySelector(".fin-actions"), accueil: !!document.querySelector(".accueil-suite"), teleport: document.querySelector(".teleport")?.className ?? null, open: [...document.querySelectorAll(".voile,[aria-modal='true']")].map((e) => e.className), hw: r(document.querySelector(".hw")), play: r(document.querySelector(".hw-jouer")), buttons: all.map((b) => b.textContent.trim().slice(0, 24)).slice(0, 14) }; };
const dire = async (nom) => { const s = await d.execute(ETAT).catch((e) => ({ err: e.message })); console.log("STEP", nom, JSON.stringify(s)); return s; };
const fenetre = async (nom) => { const t0 = Date.now(); for (let i = 0; i < 24; i++) { const s = await d.execute(ETAT).catch(() => ({})); if (s.hw) { console.log("WINDOW", nom, "opened after", Date.now() - t0, "ms"); return true; } await pause(500); } console.log("WINDOW", nom, "NOT OPENED"); return false; };
const jouer = async (nom) => { await pause(1200); await shot(nom + "-window"); await dire(nom + "-window");
  await d.execute(() => { document.querySelector(".hw-jouer").href = location.origin + "/?mock&opened=1"; }); const avant = (await webs()).length; await (await d.$(".hw-jouer")).click().catch((e) => console.log("tap", e.message)); await pause(7000);
  console.log("TABS", nom, avant, "->", (await webs()).length, "opened page found:", await page("opened=1")); await shot(nom + "-after-tap"); };
const ouvrir = async (q) => { execSync(`xcrun simctl openurl ${iphone.udid} "${BASE}?${q}"`); await pause(15000); await d.switchContext("NATIVE_APP").catch(() => {}); for (const p of [`label == "Continue"`, `label == "Not Now"`, `label == "Open"`]) { const e = await d.$(`-ios predicate string:${p}`); if (await e.waitForExist({ timeout: 1500 }).catch(() => false)) await e.click().catch(() => {}); } return page(q.split("&").pop()); };
try {
  console.log("PAGE end", await ouvrir("mock&carte-hopwink=retour&fin4")); await pause(5000); await shot("end"); const s = await dire("end");
  if (s.home) { console.log("HOME BUTTON visible without scrolling:", s.home.bottom <= s.vv, "| bottom", s.home.bottom, "of", s.vv);
    const e = await d.execute(() => { const b = [...document.querySelectorAll("button")].find((x) => /^(home|menu|accueil)$/i.test(x.textContent.trim())); b.id = "t-home"; b.scrollIntoView({ block: "center" }); return true; }); await pause(1200); await shot("end-scrolled"); await (await d.$("#t-home")).click().catch((x) => console.log("home tap", x.message));
    const ok = await fenetre("from-end"); await dire("home-from-end"); if (ok) await jouer("from-end"); else await shot("from-end-no-window"); }
  console.log("PAGE home", await ouvrir("mock&carte-hopwink=retour&fini")); const ok2 = await fenetre("home"); await dire("home"); if (ok2) await jouer("home"); else await shot("home-no-window");
} catch (e) { console.log("FAILED", e.stack); await shot("failure"); process.exitCode = 1; }
finally { await Promise.race([d.deleteSession().catch(() => {}), pause(15000)]); process.exit(process.exitCode ?? 0); }
