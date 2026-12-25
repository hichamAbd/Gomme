// Runs inside YouTube's own page, only to read the icon names of the buttons
// under a video. The icon says what a button does in every language. It marks
// the extra ones with data-gomme-extra and does nothing else.
(() => {
  const EXTRA = /MONEY|HEART|SUPER|CONTENT_CUT|CLIP|SPARK|GEMINI|YOUCHAT|AI_|SHOP|SPONSOR|PROMOTE|MEGAPHONE|HYPE/i;
  const text = (x) => (typeof x === "string" ? x : "");

  const inside = (item) => {
    const holder = item?.menuFlexibleItemRenderer?.topLevelButton || item || {};
    const button = Object.values(holder)[0] || {};
    return {
      icon: text(button.iconName) || text(button.icon?.iconType),
      label: text(button.accessibilityText) || text(button.accessibility?.label) || text(button.accessibilityData?.accessibilityData?.label),
    };
  };

  const mark = () => {
    for (const menu of document.querySelectorAll("ytd-watch-metadata ytd-menu-renderer")) {
      const data = menu.data;
      if (!data) continue;
      const labels = new Set();
      for (const item of [...(data.topLevelButtons || []), ...(data.flexibleItems || [])]) {
        const { icon, label } = inside(item);
        if (label && EXTRA.test(icon) && !/LIKE/.test(icon)) labels.add(label);
      }
      for (const host of menu.querySelectorAll("#top-level-buttons-computed > *, #flexible-item-buttons > *")) {
        const label = host.querySelector("button, a")?.getAttribute("aria-label") || "";
        const extra = labels.has(label);
        if (host.hasAttribute("data-gomme-extra") !== extra) host.toggleAttribute("data-gomme-extra", extra);
      }
    }
  };

  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      try { mark(); } catch {}
    }, 200);
  };
  const watch = () => {
    new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true });
    queue();
  };
  if (document.documentElement) watch();
  else document.addEventListener("DOMContentLoaded", watch);
})();
