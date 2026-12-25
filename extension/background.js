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

// Chrome closes the panel while it asks for permission, so the request is
// written down first and finished here.
chrome.permissions.onAdded.addListener(async () => {
  await sync();
  const { pending } = await chrome.storage.session.get("pending");
  if (!pending || Date.now() - pending.at > 120000) return;
  if (!(await chrome.permissions.contains({ origins: [G.originsOf(pending.site)[0]] }))) return;
  await chrome.storage.session.remove("pending");
  await startPicker(pending.tabId).catch(() => {});
});
chrome.permissions.onRemoved.addListener(sync);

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
        if (entry && site !== G.YOUTUBE && !entry.rules.length) delete sites[site];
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
