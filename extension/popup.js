// The panel behind the toolbar button.
const G = globalThis.Gomme;
const $ = (id) => document.getElementById(id);
const MIN = 60000;
let tab, site;

const change = (work) =>
  navigator.locks.request("gomme-sites", async () => {
    const state = await G.read();
    work(state);
    await chrome.storage.local.set({ sites: state.sites, peek: state.peek });
  });

const allowed = () => chrome.permissions.contains({ origins: [G.originsOf(site)[0]] });

const row = (item, until, paused) => {
  const li = document.createElement("li");
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = item.name;
  name.title = item.hint || item.name;
  const hidden = item.on && !until && !paused;
  name.classList.toggle("gone", hidden);
  li.append(name);

  if (item.on && !paused) {
    if (until) {
      const left = document.createElement("span");
      left.className = "left";
      left.textContent = `${Math.max(1, Math.ceil((until - Date.now()) / MIN))} min`;
      li.append(left);
    }
    const peek = document.createElement("button");
    peek.type = "button";
    peek.className = until ? "tool on" : "tool";
    peek.innerHTML = GommeIcons.clock;
    peek.title = until ? "Hide it again now" : `Show for ${G.PEEK_MINUTES} minutes`;
    peek.setAttribute("aria-label", `${item.name}: ${peek.title.toLowerCase()}`);
    peek.addEventListener("click", () => change(({ sites, peek: p }) => {
      const mine = { ...(p[site] || {}) };
      if (until) {
        // Hiding one thing again while everything is back: the others keep their time.
        if (mine.all > Date.now()) for (const other of G.listOf(site, sites[site])) mine[other.id] = Math.max(mine[other.id] || 0, mine.all);
        delete mine.all;
        delete mine[item.id];
      } else mine[item.id] = Date.now() + G.PEEK_MINUTES * MIN;
      p[site] = mine;
    }));
    li.append(peek);
  }

  const knob = document.createElement("button");
  knob.type = "button";
  knob.className = "eraser";
  knob.setAttribute("role", "switch");
  knob.setAttribute("aria-checked", String(item.on));
  knob.setAttribute("aria-label", `Hide ${item.name}`);
  knob.title = item.on ? "Hidden. Click to bring it back for good" : "Visible. Click to hide";
  knob.dataset.id = item.id;
  knob.addEventListener("click", () => change(({ sites, peek }) => {
    const entry = (sites[site] ??= G.emptySite());
    if (item.builtIn) (entry.switches ??= {})[item.id] = !item.on;
    else entry.rules.find((r) => r.id === item.id).on = !item.on;
    if (peek[site]) delete peek[site][item.id];
  }));
  li.append(knob);
  return li;
};

const render = async () => {
  const { sites, peek } = await G.read();
  const entry = sites[site];
  const items = G.listOf(site, entry);
  const now = Date.now();
  const { hidden } = G.hiddenNow(site, sites, peek, now);
  const paused = !!entry?.paused;
  const n = hidden.length + (entry?.forget ? 1 : 0); // the history counts as one thing
  $("count").textContent = paused ? "Hiding is paused" : n === 0 ? "Nothing rubbed out" : n === 1 ? "1 thing rubbed out" : `${n} things rubbed out`;
  GommeTrace.render(site, entry);

  const held = document.activeElement?.dataset?.id;
  const place = $("list").scrollTop;
  $("list").replaceChildren(...items.map((i) => row(i, G.shownUntil(peek, site, i.id, now), paused)));
  $("list").scrollTop = place;
  if (held) $("list").querySelector(`[data-id="${CSS.escape(held)}"]`)?.focus();

  const on = items.filter((i) => i.on);
  const back = on.filter((i) => G.shownUntil(peek, site, i.id, now));
  $("paused").hidden = !paused;
  $("all").hidden = !paused && !on.length;
  $("all").textContent = paused ? "Start again on this site" : back.length ? "Hide everything again now" : `Show everything for ${G.PEEK_MINUTES} minutes`;
  $("all").onclick = () => change(({ sites: s, peek: p }) => {
    if (paused) s[site].paused = false;
    else p[site] = back.length ? {} : { all: Date.now() + G.PEEK_MINUTES * MIN };
  });
};

const cannot = (text) => {
  $("site").textContent = "Gomme";
  $("cannot").textContent = text;
  $("cannot").hidden = false;
};

const pick = async () => {
  if (!(await allowed())) {
    await chrome.storage.session.set({ pending: { tabId: tab.id, site, at: Date.now() } });
    const yes = await chrome.permissions.request({ origins: G.originsOf(site) }).catch((e) => {
      $("ask").textContent = `The browser refused to ask: ${e.message}`; // never fail in silence
      return false;
    });
    if (!yes) await chrome.storage.session.remove("pending");
    if (yes) window.close(); // the background starts the picker
    return;
  }
  await chrome.runtime.sendMessage({ type: "pick", tabId: tab.id });
  window.close();
};

(async () => {
  $("sites").addEventListener("click", async () => {
    const hash = site && (await G.read()).sites[site] ? `#${site}` : "";
    await chrome.tabs.create({ url: chrome.runtime.getURL(`sites.html${hash}`) });
    window.close();
  });
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  site = tab?.url && G.siteOf(tab.url);
  if (!site || /^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url)) {
    return cannot("Open a website first. Chrome keeps its own pages off limits.");
  }
  $("site").textContent = site;
  $("main").hidden = false;
  $("ask").hidden = await allowed();
  $("pick").addEventListener("click", pick);
  await render();
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && (c.sites || c.peek)) render();
  });
  setInterval(render, 20000);
})();
