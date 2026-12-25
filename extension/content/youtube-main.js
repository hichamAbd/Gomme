// Runs inside YouTube's own page, only to read the icon names of the buttons
// under a video and on a channel, and the address of a channel's tabs. Those
// say what a thing does in every language. It marks the extra ones with
// data-gomme-extra and does nothing else.
(() => {
  const EXTRA = /MONEY|HEART|SUPER|CONTENT_CUT|CLIP|SPARK|GEMINI|YOUCHAT|AI_|SHOP|SPONSOR|PROMOTE|MEGAPHONE|HYPE/i;
  const text = (x) => (typeof x === "string" ? x : "");

  const flag = (el, extra) => {
    if (el.hasAttribute("data-gomme-extra") !== extra) el.toggleAttribute("data-gomme-extra", extra);
  };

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
        flag(host, labels.has(label));
      }
    }
  };

  // A channel's page: the Join button and the shop tab.
  const markChannel = () => {
    for (const page of document.querySelectorAll('ytd-browse[page-subtype="channels"]')) {
      const data = page.data;
      if (!data) continue;
      const shops = new Set();
      for (const { tabRenderer: tab } of data.contents?.twoColumnBrowseResultsRenderer?.tabs || []) {
        const address = text(tab?.endpoint?.commandMetadata?.webCommandMetadata?.url);
        if (/\/store$/.test(address)) shops.add(text(tab.title));
      }
      for (const tab of page.querySelectorAll("yt-tab-shape")) flag(tab, shops.has(tab.getAttribute("tab-title")));

      const labels = new Set();
      const rows = data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.actions?.flexibleActionsViewModel?.actionsRows || [];
      for (const row of rows) {
        for (const item of row.actions || []) {
          const { icon, label } = inside(item);
          if (label && EXTRA.test(icon)) labels.add(label);
        }
      }
      for (const button of page.querySelectorAll("yt-flexible-actions-view-model button")) {
        flag(button.closest("yt-flexible-actions-view-model > *, .ytFlexibleActionsViewModelAction") || button, labels.has(button.getAttribute("aria-label")));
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
      try { markChannel(); } catch {}
    }, 200);
  };
  const watch = () => {
    new MutationObserver(queue).observe(document.documentElement, { childList: true, subtree: true });
    queue();
  };
  if (document.documentElement) watch();
  else document.addEventListener("DOMContentLoaded", watch);
})();
