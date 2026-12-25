// Runs Gomme in a real Chromium against stand-in sites and a real copy of the
// server program. Run: node tests/run.mjs [folder for screenshots]
import { createRequire } from "node:module";
import { cpSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { spawn, execSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { youtube, news } from "./fake.mjs";
const { chromium } = createRequire("/opt/npm-tools/node_modules/")("playwright");

const root = new URL("..", import.meta.url).pathname;
const shots = process.argv[2] || join(tmpdir(), "gomme-shots");
mkdirSync(shots, { recursive: true });
let bad = 0;
const check = (name, ok, extra = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` ${JSON.stringify(extra)}`}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f().catch(() => false);
    if (v || Date.now() > end) return v;
    await sleep(60);
  }
};

// A test copy: Chrome's own permission question cannot be answered by a
// program, so the copy has the sites allowed from the start, and the picker's
// bar can be reached.
const copyOfGomme = () => {
  const dir = mkdtempSync(join(tmpdir(), "gomme-"));
  cpSync(join(root, "extension"), dir, { recursive: true });
  const m = JSON.parse(readFileSync(join(dir, "manifest.json")));
  m.host_permissions.push("*://news.example/*", "*://www.news.example/*", "http://127.0.0.1/*");
  m.permissions.push(...m.optional_permissions);
  delete m.optional_permissions;
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(m));
  const p = join(dir, "content/picker.js");
  writeFileSync(p, readFileSync(p, "utf8").replace('mode: "closed"', 'mode: "open"'));
  return dir;
};
const open = async (dark = false) => {
  const dir = copyOfGomme();
  const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "gomme-p-")), {
    channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, colorScheme: dark ? "dark" : "light",
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, "--no-sandbox"],
  });
  await ctx.route("https://www.youtube.com/**", (r) => r.fulfill({ contentType: "text/html", body: youtube(new URL(r.request().url())) }));
  await ctx.route("https://auth.news.example/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>Sign in</title>" }));
  await ctx.route("https://news.example/**", (r) => r.fulfill({ contentType: "text/html", body: news }));
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const id = new URL(sw.url()).host;
  const errors = [];
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(String(e))));
  return { ctx, sw, id, dir, errors, url: (p) => `chrome-extension://${id}/${p}` };
};
const seen = (page, sel) => page.locator(sel).first().isVisible();
const shown = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null).length, sel);
const store = (g) => g.sw.evaluate(() => chrome.storage.local.get());

// The panel, opened as a page and told which tab it is about.
const panel = async (g, page) => {
  const p = await g.ctx.newPage();
  await p.addInitScript((u) => {
    const real = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async () => (await real({})).filter((t) => t.url === u);
  }, page.url());
  await p.setViewportSize({ width: 340, height: 600 });
  await p.goto(g.url("popup.html"));
  await p.waitForSelector("#main:not([hidden]), #cannot:not([hidden])");
  return p;
};

const g = await open();
check("same identity everywhere", g.id === "fbnfdbhhbobkldppjhibnkkhhnipcifc", g.id);
check("welcome page opens on the first day", await until(async () => g.ctx.pages().some((p) => p.url().endsWith("sites.html#welcome"))));
const welcome = g.ctx.pages().find((p) => p.url().includes("welcome"));
await welcome.waitForTimeout(400);
await welcome.screenshot({ path: join(shots, "welcome.png") });

// ---- YouTube, home ----
const yt = await g.ctx.newPage();
await yt.goto("https://www.youtube.com/");
await until(() => yt.evaluate(() => document.documentElement.dataset.gomme?.includes("shorts")));
await yt.waitForSelector(".gomme-pager");
check("Shorts are hidden (menu and shelf)", !(await seen(yt, "#g-shorts")) && !(await seen(yt, "#shorts-shelf")));
check("games are hidden", !(await seen(yt, "#games-shelf")));
check("left menu extras are hidden, subscriptions stay", !(await seen(yt, "#g-more")) && (await seen(yt, "#g-subs")));
check("sponsored tile and mix are hidden", (await shown(yt, "ytd-rich-item-renderer")) === 22, await shown(yt, "ytd-rich-item-renderer"));
for (let i = 0; i < 4; i++) { await yt.evaluate(() => scrollTo(0, 1e6)); await sleep(250); }
check("scrolling loads nothing", (await yt.locator("ytd-rich-item-renderer").count()) === 24);
await yt.click(".gomme-pager button:text('Next')");
await until(async () => (await yt.textContent(".gomme-pager span")) === "Page 2" && !(await yt.isDisabled(".gomme-pager button:text('Previous')")));
check("Next loads one page and replaces the first", (await shown(yt, "ytd-rich-item-renderer")) === 24 && (await yt.locator("ytd-rich-item-renderer").count()) === 48 && (await seen(yt, "text=Video 2-0")) && !(await seen(yt, "text=Video 1-0")));
check("the page starts at the top", (await yt.evaluate(() => scrollY)) === 0);
await yt.evaluate(() => scrollTo(0, 1e6)); await sleep(300);
check("and scrolling still loads nothing", (await yt.locator("ytd-rich-item-renderer").count()) === 48);
await yt.screenshot({ path: join(shots, "youtube-page2.png"), fullPage: true });
await yt.click(".gomme-pager button:text('Previous')");
check("Previous goes back", (await seen(yt, "text=Video 1-0")) && !(await seen(yt, "text=Video 2-0")));
for (const n of [2, 3, 4]) {
  await yt.click(".gomme-pager button:text('Next')");
  await until(async () => (await yt.textContent(".gomme-pager span")) === `Page ${n}` && !(await yt.isDisabled(".gomme-pager button:text('Previous')")));
}
check("the last page says so", await yt.isDisabled(".gomme-pager button:text('Next')"));

await yt.click(".gomme-pager button:text('Previous')");
const go = (what) => yt.evaluate((w) => { w === "back" ? history.back() : history.pushState(null, "", w); setTimeout(() => document.body.append(document.createElement("i")), 50); }, what);
await go("/watch?v=1"); await sleep(400);
await go("back"); await sleep(400);
check("the Back button returns to the same page", (await yt.textContent(".gomme-pager span")) === "Page 3" && (await shown(yt, "ytd-rich-item-renderer")) === 24, await yt.textContent(".gomme-pager span"));

// ---- YouTube, search and Shorts ----
await yt.goto("https://www.youtube.com/results?search_query=x");
await yt.waitForSelector(".gomme-pager");
check("search: shelf and ad hidden", !(await seen(yt, "grid-shelf-view-model")) && !(await seen(yt, "ytd-ad-slot-renderer")));
await yt.click(".gomme-pager button:text('Next')");
check("search: page 2", await until(async () => (await seen(yt, "text=Result 2-0")) && !(await seen(yt, "text=Result 1-0"))));
await yt.goto("https://www.youtube.com/shorts/abc123").catch(() => {});
check("a Short opens in the normal player", await until(async () => yt.url() === "https://www.youtube.com/watch?v=abc123"), yt.url());

// ---- YouTube, a video ----
await until(() => yt.evaluate(() => document.documentElement.hasAttribute("data-gomme-wide")));
await sleep(600);
check("video: suggestions, cards, comments, Join and Thanks hidden",
  (await Promise.all(["#related", ".ytp-ce-element", "#comments", "#sponsor-button", "#b-thanks"].map((s) => seen(yt, s)))).every((v) => !v));
check("video: Share, Save and Subscribe stay", (await Promise.all(["#b-share", "#b-save", "#subscribe-button"].map((s) => seen(yt, s)))).every(Boolean));
check("video: takes the free column", !(await seen(yt, "#secondary")) && (await yt.evaluate(() => window.resizes)) > 0);
check("autoplay is left alone", (await yt.getAttribute(".ytp-autonav-toggle-button", "aria-checked")) === "true");

// ---- The panel ----
let p = await panel(g, yt);
await p.screenshot({ path: join(shots, "panel.png"), fullPage: true });
check("panel: counts what is hidden", (await p.textContent("#count")) === "9 things rubbed out", await p.textContent("#count"));
await p.click('[data-id="comments"]');
check("a switch brings something back for good", await until(() => seen(yt, "#comments")));
await p.click('[data-id="comments"]');
check("and hides it again", await until(async () => !(await seen(yt, "#comments"))));
await p.click('[aria-label^="Suggested videos: show"]');
check("show one thing for 10 minutes", (await until(() => seen(yt, "#related"))) && !(await seen(yt, "#comments")));
check("panel: says how long", await until(async () => (await p.textContent("#list")).includes("10 min")));
await p.click("#all");
await until(async () => !(await seen(yt, "#related")));
await p.click("#all");
check("show everything for 10 minutes", (await until(() => seen(yt, "#comments"))) && (await seen(yt, "#g-shorts")));
await p.waitForTimeout(200);
await p.screenshot({ path: join(shots, "panel-peek.png"), fullPage: true });
await p.click('[aria-label^="Shorts: hide"]');
check("hide one again while the rest is back", (await until(async () => !(await seen(yt, "#g-shorts")))) && (await seen(yt, "#comments")));
await g.sw.evaluate(async () => { const { peek } = await chrome.storage.local.get("peek"); for (const k in peek["youtube.com"]) peek["youtube.com"][k] = Date.now() + 1500; await chrome.storage.local.set({ peek }); });
await sleep(300);
check("still there before the time is up", await seen(yt, "#comments"));
check("everything hides again by itself", await until(async () => !(await seen(yt, "#comments")), 4000));
await p.click('[data-id="autoplay"]');
check("autoplay switch turns YouTube's own knob off", await until(async () => (await yt.getAttribute(".ytp-autonav-toggle-button", "aria-checked")) === "false"));
await p.click('[data-id="autoplay"]');
check("and back on", await until(async () => (await yt.getAttribute(".ytp-autonav-toggle-button", "aria-checked")) === "true"));
await p.close();

// ---- Picking on another site, whose security policy forbids added styles ----
const nw = await g.ctx.newPage();
await nw.goto("https://news.example/today");
p = await panel(g, nw);
check("panel: nothing yet on a new site", (await p.textContent("#count")) === "Nothing rubbed out");
await p.evaluate(() => { window.close = () => {}; });
await p.click("#pick");
await p.close();
await nw.bringToFront();
const bar = nw.locator("[data-gomme-picker] .bar");
await bar.waitFor();
const centre = async (sel, n = 0) => { const b = await nw.locator(sel).nth(n).boundingBox(); return [b.x + b.width - 6, b.y + b.height - 6]; };
await nw.mouse.move(...(await centre(".promo")));
await nw.screenshot({ path: join(shots, "picker-hover.png") });
await nw.mouse.click(...(await centre(".promo")));
check("picker: names what was clicked", (await bar.textContent()).includes("Block: Subscribe now"), await bar.textContent());
check("picker: finds the three alike", (await bar.textContent()).includes("Everything like it (3)"));
await bar.locator("text=Everything like it").hover();
await nw.screenshot({ path: join(shots, "picker-chosen.png") });
await bar.locator("text=Everything like it").click();
check("everything like it is hidden, stories stay", (await until(async () => (await shown(nw, ".promo")) === 0)) && (await shown(nw, ".story")) === 3);
await bar.locator("text=Undo").click();
check("undo in the bar", await until(async () => (await shown(nw, ".promo")) === 3));
await nw.mouse.click(...(await centre(".promo")));
await bar.locator("text=Everything like it").click();
await until(async () => (await shown(nw, ".promo")) === 0);
await nw.mouse.click(...(await centre("aside h3", 1)));
await nw.keyboard.press("ArrowUp");
await bar.locator("text=Just this one").click();
check("just this one: only the newsletter goes", (await until(async () => !(await seen(nw, "text=Newsletter")))) && (await seen(nw, "text=Most read")));
await nw.keyboard.press("Escape");
check("Esc closes the picker", await until(async () => !(await bar.count())));
let s = (await store(g)).sites["news.example"].rules;
check("rules don't lean on machine-made names", s.every((r) => !/css-/.test(r.sel)), s.map((r) => r.sel));
await nw.reload();
check("still hidden after a reload", (await until(async () => (await shown(nw, ".promo")) === 0)) && !(await seen(nw, "text=Newsletter")));
const scripts = await g.sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map((x) => x.id));
check("the site is registered for next time", scripts.includes("site:news.example"), scripts);

// ---- Leave no history ----
const past = () => g.sw.evaluate(async () => (await chrome.history.search({ text: "", startTime: 0, maxResults: 1000 })).map((h) => h.url));
const ofNews = async () => (await past()).filter((u) => u.includes("news.example"));
const closedNews = () => g.sw.evaluate(async () => (await chrome.sessions.getRecentlyClosed()).filter((c) => (c.tab?.url || "").includes("news.example")).length);
await nw.evaluate(() => { document.cookie = "session=me; max-age=9999; path=/"; });
await nw.goto("https://news.example/chapter/0");
check("history: kept as usual before the switch", (await ofNews()).length === 2, await ofNews());
p = await panel(g, nw);
check("history: off at first", (await p.getAttribute("#trace .eraser", "aria-checked")) === "false" && !(await p.isVisible(".trace-past")));
await p.click("#trace .eraser");
check("history: tells what is still there", await until(async () => (await p.textContent(".trace-past")).includes("2 older pages")), await p.textContent("#trace"));
await p.screenshot({ path: join(shots, "panel-history.png"), fullPage: true });
check("history: older pages stay until asked", (await ofNews()).length === 2);
await p.click(".trace-past button");
check("history: older pages deleted on request", await until(async () => (await ofNews()).length === 0));
await nw.goto("https://news.example/chapter/1");
await nw.evaluate(() => { history.pushState(null, "", "/chapter/1/2"); document.title = "Page 2"; });
await sleep(150);
await nw.evaluate(() => { history.replaceState(null, "", "/chapter/1/3"); document.title = "Page 3"; });
check("history: new pages leave by themselves, also without a reload", (await until(async () => (await ofNews()).length === 0, 1000)) && (await nw.evaluate(() => location.pathname)) === "/chapter/1/3", await ofNews());
await nw.goto("https://auth.news.example/login");
await nw.goto("https://news.example/chapter/2");
await sleep(400);
check("history: covers what is under the site", (await ofNews()).length === 0, await ofNews());
check("history: still signed in", (await nw.evaluate(() => document.cookie)).includes("session=me"));
check("history: other sites are kept", (await past()).some((u) => u.includes("youtube.com")));
const extra = await g.ctx.newPage();
for (const n of [5, 6, 7]) await extra.goto(`https://news.example/chapter/${n}`);
await extra.close();
await sleep(100);
check("history: nothing under Recently closed", (await until(async () => (await closedNews()) === 0, 4000)) && (await ofNews()).length === 0, await closedNews());
await g.sw.evaluate(() => { chrome.history.onVisited.removeListener(visited); return chrome.history.addUrl({ url: "https://news.example/left-behind" }); });
const left = (await ofNews()).length;
await g.sw.evaluate(async () => { await sweep(0); chrome.history.onVisited.addListener(visited); });
check("history: a page missed at closing goes at the next start", left === 1 && (await ofNews()).length === 0);
check("panel: the history counts as one thing", (await p.textContent("#count")) === "3 things rubbed out", await p.textContent("#count"));
await p.close();

// ---- My sites ----
const my = await g.ctx.newPage();
await my.goto(g.url("sites.html#youtube.com"));
await my.waitForSelector("#rules li");
await my.screenshot({ path: join(shots, "sites-youtube.png"), fullPage: true });
await my.click('nav a[href="#news.example"]');
await my.waitForSelector('#rules [aria-label^="Rename"]');
await my.click('#rules li:nth-child(2) [aria-label^="Rename"]');
await my.keyboard.type("Newsletter box");
await my.keyboard.press("Enter");
check("rename", await until(async () => (await my.textContent("#rules")).includes("Newsletter box")));
await my.waitForTimeout(200);
await my.screenshot({ path: join(shots, "sites-news.png"), fullPage: true });
await my.click('#rules li:nth-child(1) [aria-label^="Delete"]');
check("delete brings it back on the page", await until(async () => (await shown(nw, ".promo")) === 3));
await my.click("#toast button");
check("undo a deletion", await until(async () => (await shown(nw, ".promo")) === 0));
await my.click("#s-pause");
check("pause a site", (await until(async () => (await shown(nw, ".promo")) === 3)) && (await my.textContent("nav")).includes("paused"));
await my.click("#s-pause");

// ---- Backup on a real copy of the server program ----
const folder = mkdtempSync(join(tmpdir(), "gomme-srv-"));
const port = "18377";
const start = () => spawn("python3", [join(root, "server/gomme_keeper.py"), "--port", port, "--host", "127.0.0.1", "--folder", folder, "--keep", "3"], { stdio: "inherit" });
let srv = start();
await sleep(900);
const setUp = async (page) => {
  await page.goto(page.gomme.url("sites.html#backup"));
  await page.reload();
  await page.fill("#b-address", `127.0.0.1:${port}`);
  await page.click("#b-go");
};
my.gomme = g;
await my.goto(g.url("sites.html#backup"));
await my.waitForTimeout(200);
await my.screenshot({ path: join(shots, "backup-off.png"), fullPage: true });
await setUp(my);
check("backup: first copy goes out", await until(async () => (await my.textContent("#b-state")).startsWith("Everything is backed up"), 15000), await my.textContent("#v-backup"));
await my.screenshot({ path: join(shots, "backup-on.png"), fullPage: true });
const files = () => readdirSync(folder).filter((f) => /^\d+\.json$/.test(f));
check("backup: one copy on the server", files().length === 1 && readFileSync(join(folder, files()[0]), "utf8").includes("news.example"));
writeFileSync(join(folder, "1700000000000.json"), JSON.stringify({ iv: "AAAA", box: "AAAA" })); // as version 1 left them
await my.click("#b-older");
check("backup: a copy locked by version 1 isn't offered where it can't open", await until(async () => (await my.locator("#b-list li").count()) === 1), await my.textContent("#b-list"));
rmSync(join(folder, "1700000000000.json"));
srv.kill();
await sleep(200);
await g.sw.evaluate(async () => { const { sites } = await chrome.storage.local.get("sites"); sites["news.example"].rules[0].name = "Renamed while away"; await chrome.storage.local.set({ sites }); });
check("backup: a change waits while the server is away", await until(async () => (await my.textContent("#b-state")).startsWith("Some changes are waiting")));
const alarm = await g.sw.evaluate(() => chrome.alarms.get("backup"));
check("backup: it will try again by itself", alarm?.periodInMinutes === 30, alarm);
srv = start();
await sleep(900);
await g.sw.evaluate(() => GommeBackup.send());
check("backup: and goes out when it is back", (await until(async () => (await my.textContent("#b-state")).startsWith("Everything"))) && files().length === 2);
for (let i = 0; i < 3; i++) { await g.sw.evaluate(() => GommeBackup.send()); await sleep(20); }
check("backup: old copies are trimmed", files().length === 3, files());

// ---- A second computer ----
const h = await open(true);
const nb = await h.ctx.newPage();
nb.gomme = h;
await setUp(nb);
check("new PC: offers the list on the server", await until(() => nb.isVisible("#b-take"), 15000));
await nb.screenshot({ path: join(shots, "backup-choose-dark.png"), fullPage: true });
await nb.click("#b-take");
check("new PC: the list is back", await until(async () => (await store(h)).sites["news.example"]?.rules[0].name === "Renamed while away"));
check("new PC: and the history choice with it", (await store(h)).sites["news.example"].forget > 0);
const tidy = await nb.evaluate(() => Gomme.cleanSites({ "news.example": { rules: [{ id: 1, name: "ok", sel: ".a > b" }, { id: 2, name: "bad", sel: "x{background:url(http://evil.example)} y" }, { id: 3, sel: "x{color:red;&" }] }, "not a site/": { rules: [] } }));
check("a tampered backup can't slip in anything but selectors", Object.keys(tidy).length === 1 && tidy["news.example"].rules.length === 1, tidy);
await nb.goto(h.url("sites.html#news.example"));
await nb.waitForSelector("#rules li");
await nb.screenshot({ path: join(shots, "sites-news-dark.png"), fullPage: true });
const y2 = await h.ctx.newPage();
await y2.goto("https://www.youtube.com/");
const pd = await panel(h, y2);
await pd.waitForTimeout(300);
await pd.screenshot({ path: join(shots, "panel-dark.png"), fullPage: true });
const out = (c) => { try { return execSync(`curl -s -o /dev/null -w '%{http_code}' ${c}`).toString(); } catch { return "x"; } };
check("server: refuses websites", out(`http://127.0.0.1:${port}/backups`) === "400" && out(`-H 'X-Gomme: 1' -H 'Host: evil.example.com' http://127.0.0.1:${port}/backups`) === "400" && out(`-X OPTIONS http://127.0.0.1:${port}/backup`) === "501" && out(`-H 'X-Gomme: 1' http://127.0.0.1:${port}/backups`) === "200");
srv.kill();

// ---- Updates ----
const manifest = JSON.parse(readFileSync(join(root, "extension/manifest.json")));
let reply;
await g.ctx.route("https://hichamabd.github.io/Gomme/**", (r) => {
  const u = new URL(r.request().url());
  if (reply === "off") return r.abort();
  const headers = { "access-control-allow-origin": "*" };
  if (u.pathname.endsWith("version.json")) return r.fulfill({ json: reply, headers });
  return r.fulfill({ body: u.pathname.endsWith("manifest.json") ? newManifest : "// new", headers });
});
const newManifest = JSON.stringify({ ...manifest, version: "99" });
const sha = async (t) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))).toString("hex");
await my.goto(g.url("sites.html#updates"));
await my.reload();
const ask = async (r) => { reply = r; await my.click("#u-check"); await until(async () => !(await my.textContent("#u-say")).startsWith("Looking")); return my.textContent("#u-say"); };
check("updates: no connection", (await ask("off")).includes("Check your connection"));
check("updates: latest version", (await ask({ version: Number(manifest.version), notes: "", files: [] })) === "You have the latest version.");
check("updates: a newer one", (await ask({ version: 99, notes: "Something new.", files: [{ path: "manifest.json", sha256: await sha(newManifest) }, { path: "content/new.js", sha256: await sha("// new") }] })).includes("Version 99 is available. Something new."));
await my.screenshot({ path: join(shots, "updates.png"), fullPage: true });
await my.evaluate(async (m) => {
  const dir = await navigator.storage.getDirectory();
  const w = await (await dir.getFileHandle("manifest.json", { create: true })).createWritable();
  await w.write(m); await w.close();
  window.showDirectoryPicker = async () => dir;
  FileSystemDirectoryHandle.prototype.requestPermission ??= async () => "granted";
  setTimeout = new Proxy(setTimeout, { apply: (t, self, a) => (String(a[0]).includes("runtime.reload") ? 0 : Reflect.apply(t, self, a)) });
}, JSON.stringify(manifest));
await my.click("#u-go");
await until(async () => (await my.textContent("#u-say")).startsWith("Updated"));
const written = await my.evaluate(async () => {
  const dir = await navigator.storage.getDirectory();
  const read = async (d, n) => (await (await d.getFileHandle(n)).getFile()).text();
  return [JSON.parse(await read(dir, "manifest.json")).version, await read(await dir.getDirectoryHandle("content"), "new.js")];
}).catch((e) => String(e));
check("updates: the folder holds the new version", written[0] === "99" && written[1] === "// new", [written, await my.textContent("#u-say")]);

// ---- What Gomme asks the browser for ----
// The unmodified manifest: a request must reach the question (which nobody
// answers here), not be refused outright.
const real = mkdtempSync(join(tmpdir(), "gomme-"));
cpSync(join(root, "extension"), real, { recursive: true });
const rc = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "gomme-p-")), {
  channel: "chromium", headless: true, args: [`--disable-extensions-except=${real}`, `--load-extension=${real}`, "--no-sandbox"],
});
const rsw = rc.serviceWorkers()[0] || (await rc.waitForEvent("serviceworker"));
for (const name of ["a new site", "the history", "the home server"]) {
  const rp = await rc.newPage();
  await rp.goto(`chrome-extension://${new URL(rsw.url()).host}/sites.html#backup`);
  await rp.evaluate((what) => {
    window.said = "asked";
    const wanted = { "a new site": () => ({ origins: Gomme.originsOf("mangas.example") }), "the history": () => ({ permissions: Gomme.TRACES }), "the home server": () => ({ origins: [GommeBackup.patternOf("http://192.168.1.10:8377")] }) }[what];
    addEventListener("click", () => chrome.permissions.request(wanted()).catch((e) => { window.said = String(e); }), { once: true });
  }, name);
  await rp.mouse.click(900, 600);
  await sleep(700);
  const said = await Promise.race([rp.evaluate(() => window.said), sleep(1500).then(() => "asked")]);
  check(`the browser accepts to ask about ${name}`, said === "asked", said);
}
await rc.close();

check("no errors in any page", !g.errors.length && !h.errors.length, [...g.errors, ...h.errors]);
await g.ctx.close();
await h.ctx.close();
rmSync(folder, { recursive: true });
console.log(bad ? `\n${bad} failed` : "\nAll good");
process.exit(bad ? 1 : 0);
