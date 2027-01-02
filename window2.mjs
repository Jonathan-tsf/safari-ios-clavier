// Real Mobile Safari (iOS simulator), driven by the screen only: end-of-day screen -> where is "Home"? -> does the window open? -> does its link open a tab?
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
mkdirSync("out", { recursive: true });
setTimeout(() => { console.log("STOP time limit"); process.exit(0); }, 22 * 60_000);
try { execSync(`echo "127.0.0.1 hopwink.io" | sudo tee -a /etc/hosts`); } catch (e) { console.log("hosts", e.message); } // the real page is never reached
const BASE = process.env.URL, SAFARI = "com.apple.mobilesafari";
const devs = JSON.parse(execSync("xcrun simctl list devices available -j").toString()).devices;
const runtime = Object.keys(devs).filter((k) => k.includes("iOS")).sort().pop();
const iphone = devs[runtime].find((d) => d.udid === process.env.UDID), version = runtime.split("iOS-")[1].replace(/-/g, ".");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const caps = { hostname: "127.0.0.1", port: 4723, logLevel: "error", connectionRetryTimeout: 600000, connectionRetryCount: 0, capabilities: {
  platformName: "iOS", "appium:automationName": "XCUITest", "appium:deviceName": iphone.name, "appium:platformVersion": version, "appium:udid": iphone.udid, "appium:bundleId": SAFARI,
  "appium:wdaLaunchTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, "appium:noReset": true, "appium:waitForQuiescence": false } };
console.log("device", iphone.name, version);
let d; try { d = await remote(caps); } catch (e) { console.log("second try after", e.message); await pause(20000); d = await remote(caps); }
await d.updateSettings({ waitForIdleTimeout: 0, animationCoolOffTimeout: 0 }).catch((e) => console.log("settings", e.message));
const H = (await d.getWindowSize()).height, W = (await d.getWindowSize()).width; console.log("screen", W, H);
let n = 0; const shot = (nom) => { const f = `out/${String(++n).padStart(2, "0")}-${nom}.png`; try { execSync(`xcrun simctl io ${iphone.udid} screenshot ${f}`, { stdio: "ignore" }); } catch (e) { console.log("shot", e.message); } };
const un = async (pred) => { const e = await d.$(`-ios predicate string:${pred}`); return (await e.isExisting().catch(() => false)) ? e : null; };
const place = async (e) => { const r = await d.getElementRect(e.elementId).catch(() => null); return r && { top: Math.round(r.y), bottom: Math.round(r.y + r.height), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; };
const doigt = (x, y) => d.execute("mobile: tap", { x, y });
const HOME = `type == "XCUIElementTypeButton" AND label ==[c] "Home"`, READY = `label CONTAINS "picture is ready"`, PLAY = `type == "XCUIElementTypeLink" AND label ==[c] "Play"`;
const fermerBulles = async () => { for (const p of [`type == "XCUIElementTypeButton" AND label == "Close"`, `label == "Continue"`, `label == "Not Now"`]) { const e = await un(p); if (e) { console.log("TIP closed", p.slice(-20)); await e.click().catch(() => {}); await pause(800); } } };
const ouvrir = async (q) => { execSync(`xcrun simctl openurl ${iphone.udid} "${BASE}?${q}"`); await pause(14000); await fermerBulles(); };
const fenetre = async (nom) => { const t0 = Date.now(); while (Date.now() - t0 < 25000) { if (await un(READY)) { console.log("WINDOW", nom, "OPEN, seen after", Date.now() - t0, "ms"); return true; } await pause(300); } console.log("WINDOW", nom, "NOT OPEN"); return false; };
const jouer = async (nom) => { await pause(800); shot(nom + "-window"); const e = await un(PLAY); if (!e) return console.log("PLAY", nom, "link not found"); const r = await place(e); console.log("PLAY", nom, JSON.stringify(r), "inside the screen:", r.bottom < H - 90); await doigt(r.x, r.y); await pause(6000); shot(nom + "-after-tap");
  const u = await un(`type == "XCUIElementTypeTextField" OR name == "TabBarItemTitle"`); console.log("AFTER TAP", nom, "address:", u ? await u.getAttribute("value").catch(() => "?") : "no bar", "| error page names hopwink:", !!(await un(`label CONTAINS[c] "hopwink.io"`))); };
try {
  await ouvrir("mock&carte-hopwink=retour&essais=envoi-b&fin4"); shot("end");
  let e = await un(HOME); console.log("END home button exists:", !!e, e ? JSON.stringify(await place(e)) : "", "screen", H);
  writeFileSync("out/end.xml", await d.getPageSource().catch(() => ""));
  let gestes = 0, r = e && (await place(e));
  while (gestes < 8 && !(r && r.top > 120 && r.bottom < H - 110)) { await d.execute("mobile: dragFromToForDuration", { duration: 0.1, fromX: W / 2, fromY: H * 0.7, toX: W / 2, toY: H * 0.35 }); gestes++; await pause(1200); e = await un(HOME); r = e && (await place(e)); }
  console.log("END swipes needed to see Home:", gestes, JSON.stringify(r)); shot("end-home-visible");
  if (r) { await doigt(r.x, r.y); if (await fenetre("from-end")) await jouer("from-end"); else shot("from-end-none"); }
  await ouvrir("mock&carte-hopwink=retour&essais=envoi-b&fini"); if (await fenetre("home")) await jouer("home"); else shot("home-none");
} catch (x) { console.log("FAILED", x.stack); shot("failure"); process.exitCode = 1; }
finally { await Promise.race([d.deleteSession().catch(() => {}), pause(10000)]); process.exit(process.exitCode ?? 0); }
