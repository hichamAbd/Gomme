// Shared by every part of Gomme: pages, background and content scripts.
// Classic script on purpose, because content scripts cannot be modules.
//
// What is stored in chrome.storage.local:
//   sites: { "youtube.com": { paused, forget, switches: { shorts: true, … }, rules: [ { id, name, sel, many, on, at } ] } }
//          forget: the time since when the site's pages are kept out of the browser's history
//   peek:  { "youtube.com": { all: time, "<id>": time } }   things shown again until that time
(() => {
  if (globalThis.Gomme) return;

  const VERSION = 1;
  const PEEK_MINUTES = 10;

  // YouTube's ready-made switches. `start` is their state on the first day.
  const YOUTUBE = "youtube.com";
  const SWITCHES = [
    { id: "shorts", name: "Shorts", hint: "Everywhere. Links to a Short open in the normal player.", start: true },
    { id: "games", name: "Games", hint: "The games built into YouTube.", start: true },
    { id: "menu", name: "Left menu extras", hint: "Explore, More from YouTube and the rest.", start: true },
    { id: "sponsored", name: "Sponsored tiles and mixes", hint: "In lists. Ads inside videos are not touched.", start: true },
    { id: "side", name: "Suggested videos", hint: "The column next to a video. The video gets the space.", start: true },
    { id: "end", name: "End-of-video suggestions", hint: "The cards and the wall of videos.", start: true },
    { id: "comments", name: "Comments and live chat", hint: "Under a video, and next to a live one.", start: true },
    { id: "extras", name: "Extra buttons and shop", hint: "Join, Thanks, Clip, Ask, merch.", start: true },
    { id: "scroll", name: "Endless scroll", hint: "Replaced by pages, with Previous and Next.", start: true },
    { id: "home", name: "Home page suggestions", hint: "The whole wall of videos on the home page.", start: false },
    { id: "autoplay", name: "Autoplay", hint: "Stops the next video from starting by itself.", start: false },
  ];

  const siteOf = (url) => {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return u.hostname.replace(/^www\./, "");
    } catch {
      return null;
    }
  };

  // The addresses a site needs permission for: with and without www.
  const originsOf = (site) => {
    if (site === YOUTUBE) return ["https://www.youtube.com/*"];
    const plain = /^[\d.]+$|:|^localhost$/.test(site);
    return plain ? [`*://${site}/*`] : [`*://${site}/*`, `*://www.${site}/*`];
  };

  // What "Leave no history" needs. Chrome asks once, the first time it is used.
  // history: remove pages; sessions and tabs: clean "Recently closed".
  const TRACES = ["history", "sessions", "tabs"];
  const canForget = () => chrome.permissions.contains({ permissions: TRACES });

  // A site and everything under it: auth.example.org belongs to example.org.
  const covers = (site, url) => {
    const host = siteOf(url);
    return !!host && (host === site || host.endsWith(`.${site}`));
  };

  // Pages of a site that are in the history now.
  const pagesOf = async (site, since = 0) =>
    (await chrome.history.search({ text: "", startTime: since, maxResults: 1000000 })).map((h) => h.url).filter((u) => covers(site, u));

  const firstYouTube = () => ({
    paused: false,
    switches: Object.fromEntries(SWITCHES.map((s) => [s.id, s.start])),
    rules: [],
  });

  const emptySite = () => ({ paused: false, rules: [] });

  const read = async () => {
    const { sites = {}, peek = {} } = await chrome.storage.local.get(["sites", "peek"]);
    return { sites, peek };
  };

  // A list that comes from outside: only what Gomme knows, in the right shape.
  // A selector must be nothing but a selector.
  const isSelector = (sel) => {
    try {
      document.createDocumentFragment().querySelector(sel);
      return true;
    } catch { return false; }
  };
  const cleanSites = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const sites = {};
    for (const [name, entry] of Object.entries(raw)) {
      if (!entry || typeof entry !== "object" || siteOf(`https://${name}/`) !== name) continue;
      const clean = { paused: !!entry.paused, rules: [] };
      if (entry.forget) clean.forget = Date.now(); // from now on, on this computer
      if (name === YOUTUBE) clean.switches = Object.fromEntries(SWITCHES.map((s) => [s.id, !!(entry.switches?.[s.id] ?? s.start)]));
      for (const r of Array.isArray(entry.rules) ? entry.rules : []) {
        if (typeof r?.sel !== "string" || !isSelector(r.sel)) continue;
        clean.rules.push({ id: String(r.id), name: String(r.name).slice(0, 80), sel: r.sel, many: !!r.many, on: r.on !== false, at: Number(r.at) || Date.now() });
      }
      sites[name] = clean;
    }
    return sites;
  };

  // One list for a site: YouTube's switches first, then what was picked by hand.
  const listOf = (site, entry) => {
    const list = [];
    if (site === YOUTUBE) {
      for (const s of SWITCHES) {
        list.push({ id: s.id, name: s.name, hint: s.hint, on: !!entry?.switches?.[s.id], builtIn: true });
      }
    }
    for (const r of entry?.rules || []) list.push({ ...r, builtIn: false });
    return list;
  };

  const shownUntil = (peek, site, id, now = Date.now()) => {
    const p = peek?.[site];
    if (!p) return 0;
    const until = Math.max(p.all || 0, p[id] || 0);
    return until > now ? until : 0;
  };

  // The ids hidden right now, and when that next changes by itself.
  const hiddenNow = (site, sites, peek, now = Date.now()) => {
    const entry = sites[site];
    const hidden = [];
    let next = 0;
    if (entry && !entry.paused) {
      for (const item of listOf(site, entry)) {
        if (!item.on) continue;
        const until = shownUntil(peek, site, item.id, now);
        if (until) next = next ? Math.min(next, until) : until;
        else hidden.push(item);
      }
    }
    return { hidden, next };
  };

  globalThis.Gomme = {
    VERSION, PEEK_MINUTES, YOUTUBE, SWITCHES,
    TRACES, canForget, covers, pagesOf, siteOf, originsOf, firstYouTube, emptySite, isSelector, cleanSites, read, listOf, shownUntil, hiddenNow,
  };
})();
