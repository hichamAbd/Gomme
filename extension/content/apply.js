// Runs on each site you use Gomme on, before the page shows.
// Hides what was picked by hand, and tells the YouTube part which switches are on.
(() => {
  if (globalThis.GommeApply) return;
  const G = globalThis.Gomme;
  const site = G.siteOf(location.href);
  if (!site) return;

  // Left by a copy from before an update, on a page that stayed open.
  for (const old of document.querySelectorAll("style[data-gomme-style]")) old.remove();

  let style = null;
  let timer = 0;
  let current = [];

  const ensureStyle = () => {
    if (style && style.isConnected) return style;
    style = document.createElement("style");
    style.setAttribute("data-gomme-style", "");
    (document.head || document.documentElement).append(style);
    return style;
  };

  // Rules go in one by one, through the sheet and not as text: one selector
  // the browser refuses cannot break the others, and the page's own
  // security policy does not apply.
  const paint = () => {
    if (!chrome.runtime?.id) return; // Gomme was updated: the new copy takes over.
    const picks = current.filter((r) => !r.builtIn && r.sel);
    if (!picks.length && !style) return;
    const sheet = ensureStyle().sheet;
    if (!sheet) return;
    while (sheet.cssRules.length) sheet.deleteRule(0);
    for (const r of picks) {
      if (!G.isSelector(r.sel)) continue;
      try {
        sheet.insertRule(`${r.sel}{display:none!important}`, sheet.cssRules.length);
      } catch {}
    }
  };

  const update = async () => {
    let state;
    try {
      state = await G.read();
    } catch {
      return; // Gomme was updated or removed: this copy retires.
    }
    const { hidden, next } = G.hiddenNow(site, state.sites, state.peek);
    current = hidden;
    paint();
    globalThis.GommeYouTube?.set(new Set(hidden.filter((r) => r.builtIn).map((r) => r.id)));
    clearTimeout(timer);
    if (next) timer = setTimeout(update, Math.max(250, next - Date.now() + 50));
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.sites || changes.peek)) update();
  });
  // A sleeping tab can miss the end of the ten minutes.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) update();
  });
  // Some pages rebuild their head and drop styles they do not know.
  new MutationObserver(() => {
    if (style && !style.isConnected) paint();
  }).observe(document, { childList: true, subtree: false });
  document.addEventListener("DOMContentLoaded", () => {
    if (document.head) {
      new MutationObserver(() => {
        if (style && !style.isConnected) paint();
      }).observe(document.head, { childList: true });
    }
    paint();
  });

  globalThis.GommeApply = { update, site };
  update();
})();
