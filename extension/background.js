// Background: first-day settings, permissions, the picker and the backup.
importScripts("common.js", "backup.js");
const G = globalThis.Gomme;
const FILES = ["common.js", "content/apply.js"];

const change = (work) =>
  navigator.locks.request("gomme-sites", async () => {
    const { sites } = await G.read();
    const answer = work(sites);
    await chrome.storage.local.set({ sites });
    return answer;
  });

// ---- Which sites Gomme runs on ----
// Chrome forgets registered scripts when an extension is updated, so this
// compares what should be there with what is.
const syncScripts = async () => {
  const { sites } = await G.read();
  const wanted = new Map();
  for (const site of Object.keys(sites)) {
    if (site === G.YOUTUBE) continue;
    const matches = [];
    for (const origin of G.originsOf(site)) {
      if (await chrome.permissions.contains({ origins: [origin] })) matches.push(origin);
    }
    if (matches.length) wanted.set(`site:${site}`, matches);
  }
  const there = new Set((await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id));
  const gone = [...there].filter((id) => !wanted.has(id));
  if (gone.length) await chrome.scripting.unregisterContentScripts({ ids: gone });
  const fresh = [...wanted].filter(([id]) => !there.has(id));
  if (fresh.length) {
    await chrome.scripting.registerContentScripts(
      fresh.map(([id, matches]) => ({ id, matches, js: FILES, runAt: "document_start", persistAcrossSessions: true }))
    );
  }
};
let syncing = Promise.resolve();
const sync = () => (syncing = syncing.then(syncScripts, syncScripts).catch(() => {}));

// ---- The picker ----
const startPicker = async (tabId) => {
  await chrome.scripting.executeScript({ target: { tabId }, files: [...FILES, "content/picker.js"] });
};

// ---- Leave no history ----
// Each visit is removed right after Chrome writes it. Cookies are never
// touched, so you stay signed in.
const forgotten = async () => {
  const { sites } = await G.read();
  return Object.keys(sites).filter((s) => sites[s].forget);
};
const erase = async (urls) => {
  for (let i = 0; i < urls.length; i += 100) {
    await Promise.all(urls.slice(i, i + 100).map((url) => chrome.history.deleteUrl({ url })));
  }
};
// Catches what a single visit can miss, such as an address that only redirects.
// Never pages from before the switch: those go only when asked.
const sweep = async (since) => {
  const { sites } = await G.read();
  const names = Object.keys(sites).filter((s) => sites[s].forget);
  if (!names.length || !(await G.canForget())) return;
  for (const name of names) await erase(await G.pagesOf(name, Math.max(since, sites[name].forget)));
};
let sweeping = 0;
const visited = async ({ url }) => {
  const names = await forgotten();
  if (!names.length) return;
  if (names.some((n) => G.covers(n, url))) await chrome.history.deleteUrl({ url });
  clearTimeout(sweeping);
  sweeping = setTimeout(() => sweep(Date.now() - 10 * 60000).catch(() => {}), 1500);
};

// "Recently closed" keeps a tab with the pages it went through. Chrome drops a
// page from there when it leaves the history, so a page that already left is
// put back for an instant. One page goes at a time, the next one then shows.
const cleanClosed = async () => {
  const names = await forgotten();
  if (!names.length || !(await G.canForget())) return;
  for (let round = 0; round < 120; round++) {
    const closed = await chrome.sessions.getRecentlyClosed();
    const urls = new Set(
      closed.flatMap((c) => (c.tab ? [c.tab] : c.window?.tabs || [])).map((t) => t.url || "").filter((u) => names.some((n) => G.covers(n, u)))
    );
    if (!urls.size) return;
    for (const url of urls) {
      await chrome.history.addUrl({ url });
      await chrome.history.deleteUrl({ url });
    }
    await new Promise((r) => setTimeout(r, 30));
  }
};
let cleaning = Promise.resolve();
const clean = () => (cleaning = cleaning.then(() => new Promise((r) => setTimeout(r, 400))).then(cleanClosed).catch(() => {}));
chrome.tabs.onRemoved.addListener(clean);

let listening = false;
const listen = () => {
  if (listening || !chrome.history?.onVisited) return;
  listening = true;
  chrome.history.onVisited.addListener(visited);
};
listen();

// The last site stopped using it: give the permission back to Chrome.
const giveBack = async ({ oldValue = {}, newValue = {} }) => {
  const uses = (sites) => Object.values(sites).some((s) => s.forget);
  if (uses(oldValue) && !uses(newValue)) await chrome.permissions.remove({ permissions: G.TRACES }).catch(() => {});
};

// Chrome closes the panel while it asks for permission, so the request is
// written down first and finished here.
const finishForget = async () => {
  const { pendingForget } = await chrome.storage.session.get("pendingForget");
  if (!pendingForget || Date.now() - pendingForget.at > 120000 || !(await G.canForget())) return;
  await chrome.storage.session.remove("pendingForget");
  await change((sites) => { (sites[pendingForget.site] ??= G.emptySite()).forget ??= Date.now(); });
};
chrome.permissions.onAdded.addListener(async () => {
  listen();
  await finishForget();
  await sync();
  const { pending } = await chrome.storage.session.get("pending");
  if (!pending || Date.now() - pending.at > 120000) return;
  if (!(await chrome.permissions.contains({ origins: [G.originsOf(pending.site)[0]] }))) return;
  await chrome.storage.session.remove("pending");
  await startPicker(pending.tabId).catch(() => {});
});
chrome.permissions.onRemoved.addListener(() => {
  if (!chrome.history) listening = false;
  sync();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  const work = {
    // from the panel
    pick: () => startPicker(message.tabId),
    // from the picker, about the page it runs on
    add: () => {
      const site = G.siteOf(sender.url || sender.tab?.url);
      const r = message.rule;
      if (!site || typeof r?.sel !== "string" || !r.sel) return null;
      return change((sites) => {
        const entry = (sites[site] ??= G.emptySite());
        entry.rules.push({
          id: String(r.id), name: String(r.name).slice(0, 80), sel: r.sel, many: !!r.many, on: true, at: Date.now(),
        });
        entry.paused = false;
        return true;
      });
    },
    undo: () => {
      const site = G.siteOf(sender.url || sender.tab?.url);
      return change((sites) => {
        const entry = sites[site];
        if (entry) entry.rules = entry.rules.filter((r) => r.id !== message.id);
        if (entry && site !== G.YOUTUBE && !entry.rules.length && !entry.forget) delete sites[site];
        return true;
      });
    },
  }[message?.type];
  if (!work) return;
  Promise.resolve(work()).then((value) => reply({ ok: true, value }), (e) => reply({ ok: false, error: e.message }));
  return true;
});

// ---- Backup: a minute after the last change, then every half hour until it works ----
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.sites) return;
  sync();
  giveBack(changes.sites);
  if (!(await GommeBackup.status()).on) return;
  const { backupState = {} } = await chrome.storage.local.get("backupState");
  await chrome.storage.local.set({ backupState: { ...backupState, waiting: true } });
  chrome.alarms.create("backup", { delayInMinutes: 1, periodInMinutes: 30 });
});
chrome.alarms.onAlarm.addListener(async ({ name }) => {
  if (name !== "backup") return;
  const state = await GommeBackup.status();
  if (!state.on || !state.waiting || (await GommeBackup.send())) chrome.alarms.clear("backup");
});

const wake = async () => {
  await sync();
  const state = await GommeBackup.status();
  if (state.on && state.waiting) chrome.alarms.create("backup", { delayInMinutes: 1, periodInMinutes: 30 });
};
chrome.runtime.onStartup.addListener(wake);
// The browser may have closed before the last pages were removed.
chrome.runtime.onStartup.addListener(async () => {
  await sweep(0).catch(() => {});
  await clean();
});
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await change((sites) => {
    if (reason === "install" && !sites[G.YOUTUBE]) sites[G.YOUTUBE] = G.firstYouTube();
    // A switch added by an update starts in its own first-day state.
    const switches = sites[G.YOUTUBE]?.switches;
    if (switches) for (const s of G.SWITCHES) switches[s.id] ??= s.start;
  });
  await wake();
  // Pages already open get Gomme without a reload.
  for (const tab of await chrome.tabs.query({ url: "https://www.youtube.com/*" })) {
    chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content/youtube.css"] }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: [...FILES, "content/youtube.js"] }).catch(() => {});
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/youtube-main.js"], world: "MAIN" }).catch(() => {});
  }
  if (reason === "install") chrome.tabs.create({ url: "sites.html#welcome" });
});
