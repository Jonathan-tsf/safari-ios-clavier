// Real Mobile Safari (iOS simulator), Private Browsing: does a page find its data again when Safari is killed and reopened
// on the same private tab? Checks (1) the private browsing sign, (2) localStorage, (3) history.state after a kill.
import { remote } from "webdriverio";
import { mkdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createServer } from "node:http";
mkdirSync("out", { recursive: true });
// LOT=probe: a tiny page served here (the simulator shares the host network) that shows its own counters on screen:
// LS = visits seen by localStorage, ST = visits seen by history.state. After a kill, "LS=1 ST=2" = storage wiped, state kept.
const PROBE = /^probe/.test(process.env.LOT ?? ""), NORMAL = process.env.LOT === "probe-normal"; // probe-normal: same page, normal tab
if (PROBE) createServer((_, r) => r.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><meta name=viewport content="width=device-width"><title>probe</title><body style="font:700 22px monospace;padding:90px 10px">
<p id=o>...</p><script>const ls=+(localStorage.getItem("n")||0)+1;localStorage.setItem("n",ls);const st=((history.state||{}).n||0)+1;history.replaceState({n:st,big:"x".repeat(+(new URLSearchParams(location.search).get("big")||0))},"");
const nav=performance.getEntriesByType("navigation")[0].type,say=(s)=>{document.getElementById("o").textContent="LS="+ls+" ST="+st+" NAV="+nav+" SIGN="+s};
(navigator.storage&&navigator.storage.getDirectory?navigator.storage.getDirectory().then(()=>say("allowed"),e=>say("refused")):say("absent"))</script>`)).listen(8099);
const URL = PROBE ? "http://localhost:8099/?big=150000" : process.env.URL, SAFARI = "com.apple.mobilesafari";
const devs = JSON.parse(execSync("xcrun simctl list devices available -j").toString()).devices;
const runtime = Object.keys(devs).filter((k) => k.includes("iOS")).sort().pop();
const iphone = devs[runtime].find((d) => d.udid === process.env.UDID);
const version = runtime.split("iOS-")[1].replace(/-/g, ".");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const caps = (extra) => ({
  hostname: "127.0.0.1", port: 4723, logLevel: "warn", connectionRetryTimeout: 1200000, connectionRetryCount: 0,
  capabilities: {
    platformName: "iOS", "appium:automationName": "XCUITest", "appium:deviceName": iphone.name, "appium:platformVersion": version, "appium:udid": iphone.udid,
    "appium:wdaLaunchTimeout": 600000, "appium:simulatorStartupTimeout": 600000, "appium:newCommandTimeout": 600, "appium:noReset": true,
    "appium:webviewConnectTimeout": 60000, "appium:webkitResponseTimeout": 60000, "appium:includeSafariInWebviews": true, "appium:bundleId": SAFARI, ...extra,
  },
});
console.log("device", iphone.name, version, URL);
let d;
try { d = await remote(caps()); } catch (e) { console.log("second try after", e.message); await pause(30000); d = await remote(caps()); }
const log = []; let n = 0;
const shot = async (nom) => { await d.switchContext("NATIVE_APP").catch(() => {}); await d.saveScreenshot(`out/${String(++n).padStart(2, "0")}-${nom}.png`).catch((e) => console.log("shot", e.message)); writeFileSync(`out/${String(n).padStart(2, "0")}-${nom}.xml`, await d.getPageSource().catch(() => "")); };
const trouver = async (pred, ms = 15000) => { const e = await d.$(`-ios predicate string:${pred}`); return (await e.waitForExist({ timeout: ms }).catch(() => false)) ? e : null; };
const toucher = async (nom, pred, ms) => { const e = await trouver(pred, ms); console.log("TAP", nom, !!e); if (e) { await e.click(); await pause(1500); } return !!e; };
const page = async () => {
  for (let i = 0; i < 6; i++) {
    const w = (await d.getContexts()).map((c) => String(c.id ?? c)).filter((c) => c.startsWith("WEBVIEW"));
    for (const c of w.reverse()) { await d.switchContext(c).catch(() => {}); if ((await d.execute(() => location.href).catch(() => "")).includes("amplifyapp")) return true; }
    await pause(3000);
  }
  return false;
};
const ETAT = () => ({ url: location.href, nav: performance.getEntriesByType("navigation")[0]?.type, id: localStorage.getItem("cielabysses.appareil"), days: localStorage.getItem("cielabysses.jours"), mark: localStorage.getItem("wonderhop.essai"), raw: localStorage.getItem("zz.raw"), keys: localStorage.length, stateMark: history.state?.essai ?? null, webdriver: navigator.webdriver, title: document.title.slice(0, 40), state: Object.keys(history.state ?? {}), saved: Object.keys(history.state?.whOnglet?.k ?? {}).length });
const SIGNE = () => window.__signe ?? (navigator.storage?.getDirectory ? (navigator.storage.getDirectory().then(() => (window.__signe = "allowed"), (e) => (window.__signe = "refused: " + e.name + ": " + e.message)), "pending") : "absent");
const noter = async (nom) => { const ok = await page(); const s = ok ? await d.execute(ETAT).catch((e) => ({ err: e.message })) : { err: "no page" }; if (ok) { await d.execute(SIGNE).catch(() => {}); await pause(800); s.sign = await d.execute(SIGNE).catch((e) => e.message); } console.log("STEP", nom, JSON.stringify(s)); log.push({ nom, ...s }); await shot(nom); return s; };
const adresse = async () => { // type the address in the current tab
  await toucher("address bar", `label CONTAINS[c] "address" OR name == "TabBarItemTitle" OR name == "URL"`); const c = await trouver(`type == "XCUIElementTypeTextField"`); if (!c) return false; await c.setValue(URL + "\n"); await pause(9000); return true; };
try {
  await pause(4000); await shot("start");
  for (const p of [`label == "Continue"`, `label == "Close"`, `label == "Not Now"`]) await toucher("intro", p, 2500);
  // --- private tab
  await toucher("tab overview", `name == "TabOverviewButton" OR label == "Tabs" OR label == "Show tab overview"`, 6000) || (await toucher("more", `name == "MoreMenuButton" OR label == "More" OR label == "Page Menu"`, 6000), await shot("menu"), await toucher("tabs in menu", `label CONTAINS[c] "All Tabs" OR label CONTAINS[c] "Tab Overview"`, 6000));
  await shot("tabs");
  if (!NORMAL) await toucher("private group", `name == "CapsuleTabGroup" AND label BEGINSWITH "Private"`, 8000);
  await pause(2000);
  for (const p of [`label == "Continue"`, `label == "Not Now"`, `label CONTAINS[c] "Turn On"`]) await toucher("private intro", p, 2500);
  await shot("private-group");
  await toucher("new tab", `name == "NewTabButton" OR label == "New tab" OR label == "New Tab"`, 8000);
  await shot("private-new-tab");
  await adresse();
  await toucher("tip", `label == "Close"`, 3000);
  const texte = async (nom) => { await d.switchContext("NATIVE_APP").catch(() => {}); const e = await trouver(`label BEGINSWITH "LS="`, 20000); const s = e ? await e.getAttribute("label") : "not found"; console.log("STEP", nom, s); log.push({ nom, s }); await shot(nom); return s; };
  // home (the page goes to the background), then the system kills Safari, then the user opens it again
  const kill = async (nom) => {
    await d.switchContext("NATIVE_APP").catch(() => {}); await d.execute("mobile: pressButton", { name: "home" }).catch((e) => console.log("home", e.message)); await pause(6000);
    execSync(`xcrun simctl terminate ${iphone.udid} ${SAFARI} || true`); await pause(4000);
    console.log("KILLED", nom, "running:", execSync(`xcrun simctl spawn ${iphone.udid} launchctl list | grep -c "UIKitApplication:${SAFARI}" || true`).toString().trim());
    await d.execute("mobile: activateApp", { bundleId: SAFARI }).catch((e) => console.log("activate", e.message)); await pause(12000);
    await toucher("unlock", `label CONTAINS[c] "Unlock"`, 2500);
  };
  const pids = (nom) => execSync(`pgrep -f "WebKit.${nom}" | wc -l`).toString().trim();
  const derriere = async (ms) => { await d.switchContext("NATIVE_APP").catch(() => {}); await d.execute("mobile: pressButton", { name: "home" }).catch((e) => console.log("home", e.message)); await pause(ms); };
  const revenir = async () => { await d.execute("mobile: activateApp", { bundleId: SAFARI }).catch((e) => console.log("activate", e.message)); await pause(8000); await toucher("unlock", `label CONTAINS[c] "Unlock"`, 1500); };
  // memory released: Safari stays alive, its page and network processes (which hold the private storage) are killed
  const vider = async () => { await derriere(8000); console.log("PIDS", pids("WebContent"), pids("Networking")); execSync('pkill -9 -f "WebKit.WebContent"; pkill -9 -f "WebKit.Networking" || true'); await pause(2000); console.log("KILLED processes, Safari running:", execSync(`xcrun simctl spawn ${iphone.udid} launchctl list | grep -c "UIKitApplication:${SAFARI}" || true`).toString().trim()); await revenir(); };
  if (PROBE) {
    // What the phone does to free memory: 1. only the page process dies; 2. the network process too (it holds the private
    // storage); 3. the whole app, after a longer stay in the background (time to save the tab).
    const r = { before: await texte("before") };
    await derriere(8000); console.log("PIDS", pids("WebContent"), pids("Networking")); execSync('pkill -9 -f "WebKit.WebContent" || true'); await pause(2000); await revenir(); r.pageProcessKilled = await texte("page-process-killed");
    await derriere(8000); execSync('pkill -9 -f "WebKit.WebContent"; pkill -9 -f "WebKit.Networking" || true'); await pause(2000); await revenir(); r.networkProcessKilled = await texte("network-process-killed");
    await derriere(45000); execSync(`xcrun simctl terminate ${iphone.udid} ${SAFARI} || true`); await pause(3000); await revenir(); r.appKilled = await texte("app-killed");
    console.log("RESULT", JSON.stringify(r));
  } else {
    await shot("before"); await kill("1"); const a = await noter("after-kill-1"); // a private page can be inspected only after a restart of Safari
    if (await page()) await d.execute(() => { localStorage.setItem("wonderhop.moi", "1"); localStorage.setItem("cielabysses.jours", "[81,82,83]"); localStorage.setItem("wonderhop.essai", "kept"); localStorage.setItem("zz.raw", "kept"); history.replaceState({ ...(history.state ?? {}), essai: "kept" }, ""); });
    const avant = await noter("marked"); await (process.env.LOT === "memory" ? vider() : kill("2")); const apres = await noter("after-kill-2");
    console.log("RESULT", JSON.stringify({ sameId: !!avant.id && avant.id === apres.id, id1: a.id, id2: apres.id, days: apres.days, mark: apres.mark, storageWiped: avant.raw === "kept" && apres.raw === null, stateMark: apres.stateMark, nav: apres.nav, sign: apres.sign }));
  }
} catch (e) { console.log("FAILED", e.stack); await shot("failure"); process.exitCode = 1; }
finally { writeFileSync("out/log.json", JSON.stringify(log, null, 1)); await Promise.race([d.deleteSession().catch(() => {}), pause(15000)]); process.exit(process.exitCode ?? 0); }
