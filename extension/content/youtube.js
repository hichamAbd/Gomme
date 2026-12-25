// YouTube: turns the switches on and off, opens Shorts in the normal player,
// and replaces the endless scroll with pages.
(() => {
  if (globalThis.GommeYouTube) return;
  const root = document.documentElement;
  let on = new Set();

  // Left by a copy from before an update, on a page that stayed open.
  for (const old of document.querySelectorAll(".gomme-pager")) old.remove();
  for (const old of document.querySelectorAll("[data-gomme-off]")) old.removeAttribute("data-gomme-off");

  // ---- Shorts open in the normal player ----
  const leaveShorts = () => {
    if (!on.has("shorts")) return;
    const m = location.pathname.match(/^\/shorts(?:\/([\w-]+))?/);
    if (m) location.replace(m[1] ? `/watch?v=${m[1]}` : "/");
  };
  addEventListener("click", (e) => {
    if (!on.has("shorts") || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const link = e.target instanceof Element && e.target.closest('a[href^="/shorts/"]');
    const id = link && link.getAttribute("href").match(/^\/shorts\/([\w-]+)/)?.[1];
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.assign(`/watch?v=${id}`);
  }, true);

  // ---- The filter button "Shorts" above search results ----
  const markChips = () => {
    for (const chip of document.querySelectorAll("yt-chip-cloud-chip-renderer:not([data-gomme-seen]), chip-shape:not([data-gomme-seen])")) {
      const text = chip.textContent.trim();
      if (!text) continue;
      chip.setAttribute("data-gomme-seen", "");
      chip.toggleAttribute("data-gomme-shorts-chip", text === "Shorts");
    }
  };

  // ---- Suggested videos: give the free column to the video ----
  const widen = () => {
    const flexy = document.querySelector("ytd-watch-flexy");
    let wide = on.has("side") && !!flexy;
    if (wide) {
      const chat = !on.has("comments") && flexy.querySelector("#chat-container ytd-live-chat-frame:not([hidden])");
      const panel = flexy.querySelector('#secondary ytd-engagement-panel-section-list-renderer[visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]');
      const list = flexy.querySelector("#secondary ytd-playlist-panel-renderer:not([hidden])");
      wide = !chat && !panel && !list;
    }
    if (root.hasAttribute("data-gomme-wide") === wide) return;
    root.toggleAttribute("data-gomme-wide", wide);
    // YouTube measures the page only when told that it changed.
    requestAnimationFrame(() => dispatchEvent(new Event("resize")));
    setTimeout(() => dispatchEvent(new Event("resize")), 400);
  };

  // ---- Autoplay ----
  let turnedOff = false;
  const autoplay = () => {
    const knob = document.querySelector(".ytp-autonav-toggle-button");
    if (!knob) return;
    const active = knob.getAttribute("aria-checked") === "true";
    if (on.has("autoplay") && active) {
      knob.click();
      turnedOff = true;
    } else if (!on.has("autoplay") && turnedOff && !active) {
      knob.click();
      turnedOff = false;
    }
  };

  // ---- Pages instead of the endless scroll ----
  const LISTS = [
    { find: "ytd-rich-grid-renderer > #contents", top: "page" },
    { find: "ytd-search ytd-section-list-renderer > #contents", top: "page" },
    { find: 'ytd-browse:not([page-subtype="playlist"]) ytd-two-column-browse-results-renderer > #primary > ytd-section-list-renderer > #contents', top: "page" },
    { find: "ytd-comments ytd-item-section-renderer > #contents", top: "list" },
    { find: "#related ytd-item-section-renderer > #contents", top: "list" },
  ];
  const MORE = "ytd-continuation-item-renderer";
  const pagers = new Map(); // list element -> Pager

  class Pager {
    constructor(list, top) {
      this.list = list;
      this.top = top;
      this.key = "";
      this.seen = new Map(); // address -> where you were, for the Back button
      this.bar = document.createElement("nav");
      this.bar.className = "gomme-pager";
      this.bar.setAttribute("aria-label", "Pages");
      this.back = document.createElement("button");
      this.back.type = "button";
      this.back.textContent = "Previous";
      this.where = document.createElement("span");
      this.next = document.createElement("button");
      this.next.type = "button";
      this.next.textContent = "Next";
      this.note = document.createElement("p");
      this.note.setAttribute("aria-live", "polite");
      this.bar.append(this.back, this.where, this.next, this.note);
      this.back.addEventListener("click", () => this.go(this.page - 1));
      this.next.addEventListener("click", () => this.forward());
      this.reset();
    }
    reset() {
      this.starts = [0]; // where each page starts in the list
      this.page = 0;
      this.stopWaiting();
    }
    stopWaiting() {
      clearTimeout(this.wait);
      this.loading = false;
      this.list.removeAttribute("data-gomme-loading");
    }
    items() {
      return [...this.list.children].filter((c) => c.localName !== MORE && c !== this.bar);
    }
    more() {
      return [...this.list.children].some((c) => c.localName === MORE);
    }
    refresh() {
      const items = this.items();
      const key = location.pathname + location.search;
      if (key !== this.key) {
        this.seen.set(this.key, { starts: this.starts, page: this.page });
        this.key = key;
        this.reset();
        const before = this.seen.get(key);
        if (before && items.length > before.starts.at(-1)) Object.assign(this, before);
      } else if (items.length <= this.starts.at(-1) && !this.loading) {
        this.reset(); // emptied and filled again, by a filter for example
      }
      if (this.loading && items.length > this.pending) {
        this.starts.push(this.pending);
        this.page = this.starts.length - 1;
        this.stopWaiting();
        this.note.textContent = "";
        this.scrollUp();
      }
      const from = this.loading ? Infinity : this.starts[this.page];
      const to = this.starts[this.page + 1] ?? Infinity;
      items.forEach((item, i) => {
        const off = i < from || i >= to;
        if (item.hasAttribute("data-gomme-off") !== off) item.toggleAttribute("data-gomme-off", off);
      });
      const last = this.page === this.starts.length - 1;
      const show = items.length > 0 && (this.starts.length > 1 || this.more());
      if (show && this.bar.previousElementSibling !== this.list) this.list.after(this.bar);
      if (!show && this.bar.isConnected) this.bar.remove();
      const label = `Page ${this.loading ? this.starts.length + 1 : this.page + 1}`;
      if (this.where.textContent !== label) this.where.textContent = label;
      this.back.disabled = this.loading || this.page === 0;
      this.next.disabled = this.loading || (last && !this.more());
    }
    go(page) {
      if (page < 0 || page >= this.starts.length) return;
      this.page = page;
      this.note.textContent = "";
      this.refresh();
      this.scrollUp();
    }
    forward() {
      if (this.page < this.starts.length - 1) return this.go(this.page + 1);
      if (!this.more()) return;
      this.loading = true;
      this.pending = this.items().length;
      this.note.textContent = "";
      this.list.setAttribute("data-gomme-loading", "");
      this.refresh();
      this.scrollUp();
      // YouTube loads when its marker comes into view: a nudge in case it already is.
      setTimeout(() => dispatchEvent(new Event("scroll")), 100);
      this.wait = setTimeout(() => {
        this.stopWaiting();
        this.note.textContent = "YouTube didn't send the next page. Press Next to try again.";
        this.refresh();
      }, 12000);
    }
    scrollUp() {
      if (this.top === "page") return scrollTo(0, 0);
      const anchor = this.list.closest("ytd-comments, #related") || this.list;
      const y = anchor.getBoundingClientRect().top + scrollY - 80;
      if (y < scrollY) scrollTo(0, Math.max(0, y));
    }
    remove() {
      this.stopWaiting();
      this.bar.remove();
      for (const item of this.items()) item.removeAttribute("data-gomme-off");
    }
  }

  const paginate = () => {
    for (const [list, pager] of pagers) {
      if (!list.isConnected || !on.has("scroll")) {
        pager.remove();
        pagers.delete(list);
      }
    }
    if (!on.has("scroll")) return;
    for (const { find, top } of LISTS) {
      for (const list of document.querySelectorAll(find)) {
        if (list.closest("[hidden]")) continue; // a page kept aside for the Back button
        if (!pagers.has(list)) pagers.set(list, new Pager(list, top));
        pagers.get(list).refresh();
      }
    }
  };

  // ---- Keeping up with YouTube, which never reloads its pages ----
  let queued = false;
  const tick = () => {
    queued = false;
    if (!alive()) return watcher.disconnect();
    leaveShorts();
    if (on.has("shorts")) markChips();
    widen();
    paginate();
    autoplay();
  };
  const queue = () => {
    if (queued) return;
    queued = true;
    setTimeout(tick, 60);
  };
  const alive = () => !!chrome.runtime?.id; // false once Gomme was updated
  const watcher = new MutationObserver(queue);
  watcher.observe(document, {
    childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "visibility", "page-subtype"],
  });
  for (const name of ["yt-navigate-finish", "yt-page-data-updated"]) document.addEventListener(name, queue);

  globalThis.GommeYouTube = {
    set(ids) {
      on = ids;
      root.setAttribute("data-gomme", [...ids].join(" "));
      leaveShorts();
      queue();
    },
  };
})();
