// Shared by every part of Gomme: pages, background and content scripts.
// Classic script on purpose, because content scripts cannot be modules.
//
// What is stored in chrome.storage.local:
//   sites: { "youtube.com": { paused, switches: { shorts: true, … }, rules: [ { id, name, sel, many, on, at } ] } }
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
    siteOf, originsOf, firstYouTube, emptySite, read, listOf, shownUntil, hiddenNow,
  };
})();
