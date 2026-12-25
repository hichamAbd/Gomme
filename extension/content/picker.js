// Point at something, click, choose "just this one" or "everything like it".
(() => {
  if (globalThis.GommePicker) return globalThis.GommePicker.restart();

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ======== Choosing a selector that will still work tomorrow ========
  const q = (s) => CSS.escape(s);
  const count = (sel) => {
    try { return document.querySelectorAll(sel).length; } catch { return 0; }
  };
  const only = (sel, el) => {
    try {
      const all = document.querySelectorAll(sel);
      return all.length === 1 && all[0] === el;
    } catch { return false; }
  };

  // Names made by a machine change at every release of a site: css-1x2y3z,
  // sc-bdVaJa, ember1234. Names made by people do not.
  const steady = (name) => {
    if (!name || name.length > 60) return false;
    if (/\d{4,}/.test(name)) return false;
    if (/^(css|sc|jss|jsx|svelte|emotion|chakra|ember|react-aria|radix|headlessui)[-_:]?/i.test(name) && /\d|[a-z][A-Z]/.test(name)) return false;
    if (/^:/.test(name)) return false;
    if (/^[a-z]*$/i.test(name) && name.length <= 3 && /[A-Z]/.test(name)) return false;
    if (/(^|[-_])(?=[a-z0-9]*\d[a-z])[a-z0-9]{5,}$/i.test(name)) return false;
    if (/^_?[A-Za-z0-9]{5,8}$/.test(name) && /[a-z][A-Z]/.test(name) && /[A-Z].*[A-Z]/.test(name)) return false;
    return true;
  };
  // Classes that describe a passing state, not the thing itself.
  const passing = /^(is-|has-|js-)?(active|open|opened|closed|visible|hidden|show|shown|hover|focus|focused|selected|current|loading|loaded|expanded|collapsed|animated?|disabled|first|last|odd|even)$/i;

  const classesOf = (el) => [...el.classList].filter((c) => steady(c) && !passing.test(c)).slice(0, 6);

  const ATTRS = ["data-testid", "data-test-id", "data-test", "data-qa", "data-component", "data-section", "data-type", "name", "itemprop", "role", "aria-label", "title"];
  const partsOf = (el) => {
    const tag = q(el.localName);
    const parts = [];
    if (el.id && steady(el.id)) parts.push(`#${q(el.id)}`);
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && v.length <= 60 && !/\d{4,}/.test(v)) parts.push(`${tag}[${a}="${v.replace(/["\\]/g, "\\$&")}"]`);
    }
    const classes = classesOf(el);
    for (const c of classes) parts.push(`${tag}.${q(c)}`);
    if (classes.length > 1) parts.push(tag + classes.map((c) => `.${q(c)}`).join(""));
    if (el.localName.includes("-")) parts.push(tag); // custom elements are named by people
    if (el.localName === "a" || el.localName === "iframe" || el.localName === "img") {
      const a = el.localName === "a" ? "href" : "src";
      const v = el.getAttribute(a);
      if (v && v.length < 120 && !/[?#]/.test(v) && !/^data:/.test(v)) parts.push(`${tag}[${a}="${v.replace(/["\\]/g, "\\$&")}"]`);
    }
    return parts;
  };
  const place = (el) => {
    const tag = q(el.localName);
    const same = el.parentElement ? [...el.parentElement.children].filter((c) => c.localName === el.localName) : [el];
    return same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(el) + 1})` : tag;
  };

  const selectorForOne = (el) => {
    const own = partsOf(el);
    for (const s of own) if (only(s, el)) return s;
    const ups = [];
    for (let up = el.parentElement; up && up !== document.body && ups.length < 8; up = up.parentElement) ups.push(up);
    for (const up of ups) {
      for (const a of partsOf(up)) {
        for (const s of own) if (only(`${a} ${s}`, el)) return `${a} ${s}`;
      }
    }
    // By position, from the nearest thing with a name of its own.
    let path = place(el);
    for (let up = el.parentElement; up; up = up.parentElement) {
      if (up === document.body || up === document.documentElement) {
        const full = `body > ${path}`;
        return only(full, el) ? full : null;
      }
      for (const a of partsOf(up)) if (only(`${a} > ${path}`, el)) return `${a} > ${path}`;
      path = `${place(up)} > ${path}`;
    }
    return null;
  };

  // "Everything like it": the same kind of thing elsewhere on the page.
  const selectorForMany = (el) => {
    const tag = q(el.localName);
    const classes = classesOf(el);
    const tries = [];
    for (const a of ["data-testid", "data-test-id", "data-component", "data-type"]) {
      const v = el.getAttribute(a);
      if (v && !/\d{4,}/.test(v)) tries.push(`${tag}[${a}="${v.replace(/["\\]/g, "\\$&")}"]`);
    }
    if (classes.length) tries.push(tag + classes.map((c) => `.${q(c)}`).join(""));
    for (const c of classes) tries.push(`${tag}.${q(c)}`);
    if (el.localName.includes("-")) tries.push(tag);
    const parent = el.parentElement;
    if (parent && parent !== document.body) {
      for (const a of partsOf(parent)) tries.push(`${a} > ${tag}`);
    }
    for (const sel of tries) {
      const n = count(sel);
      if (n < 2 || n > 1000) continue;
      const all = [...document.querySelectorAll(sel)];
      if (!all.includes(el)) continue;
      // Not alike if one of them wraps this one, or most of the page.
      if (all.some((o) => o !== el && o.contains(el)) || all.some(tooBig)) continue;
      return { sel, all };
    }
    return null;
  };

  function tooBig(el) {
    if (el === document.body || el === document.documentElement) return true;
    const r = el.getBoundingClientRect();
    const page = Math.max(document.documentElement.scrollHeight, innerHeight);
    return r.width >= innerWidth * 0.9 && r.height >= page * 0.85 && r.height >= innerHeight * 0.85;
  }

  // ======== A name a person would give it ========
  const KINDS = {
    img: "Picture", picture: "Picture", svg: "Icon", video: "Video", audio: "Player", iframe: "Embedded frame", button: "Button", a: "Link",
    nav: "Menu", aside: "Side column", header: "Top bar", footer: "Page footer", form: "Form", input: "Field", table: "Table", ul: "List", ol: "List",
    li: "List item", h1: "Title", h2: "Title", h3: "Title", p: "Paragraph", section: "Section", article: "Article", dialog: "Pop-up",
  };
  const ROLES = { navigation: "Menu", banner: "Top bar", complementary: "Side column", contentinfo: "Page footer", dialog: "Pop-up", search: "Search", button: "Button" };
  const tidy = (t) => {
    const s = (t || "").replace(/\s+/g, " ").trim();
    return s.length > 38 ? `${s.slice(0, 36).trimEnd()}…` : s;
  };
  const nameOf = (el, many) => {
    const kind = ROLES[el.getAttribute("role")] || KINDS[el.localName] || "Block";
    const said = tidy(
      el.getAttribute("aria-label") || el.getAttribute("title") || el.getAttribute("alt") ||
      el.querySelector("h1,h2,h3,h4,[role=heading]")?.textContent ||
      (el.textContent.trim().length <= 60 ? el.textContent : "")
    );
    if (many) return `${kind}s like this`;
    return said ? `${kind}: ${said}` : kind;
  };

  // ======== What you see ========
  const host = document.createElement("div");
  host.setAttribute("data-gomme-picker", "");
  host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:block!important;pointer-events:auto!important";
  const shadow = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    :host { --ink:#1f2c52; --soft:#53618a; --paper:#fff; --line:#dfe7f6; --blue:#3e62bd; --pink:#e5738b; --on-blue:#fff; }
    @media (prefers-color-scheme: dark) { :host { --ink:#e8edfc; --soft:#a7b3d6; --paper:#18213d; --line:#26325a; --blue:#8ba6f2; --pink:#f08ca2; --on-blue:#111a35; } }
    * { box-sizing: border-box; }
    .net { position: absolute; inset: 0; cursor: crosshair; }
    .mark { position: absolute; pointer-events: none; border: 2px solid #e5738b; background: rgba(229,115,139,.22); box-shadow: 0 0 0 1px rgba(255,255,255,.8); border-radius: 3px; }
    .mark.twin { border-width: 1px; background: rgba(229,115,139,.16); }
    .mark.wipe { animation: wipe .34s ease-in forwards; background: rgba(229,115,139,.55); }
    @keyframes wipe { to { clip-path: inset(0 0 0 100%); } }
    .bar { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); width: max-content; max-width: calc(100vw - 32px);
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px 8px; padding: 12px 14px; color: var(--ink); background-color: var(--paper);
      background-image: linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px); background-size: 16px 16px; background-position: -1px -1px;
      border: 1px solid var(--soft); border-radius: 6px; box-shadow: 0 10px 34px rgba(12,20,48,.32); font: 500 14px/1.35 "Segoe UI", system-ui, sans-serif; cursor: default; }
    .bar.top { bottom: auto; top: 20px; }
    .say { padding: 4px 8px 4px 2px; background: var(--paper); max-width: 340px; }
    .say small { display: block; font-weight: 400; font-size: 12.5px; color: var(--soft); }
    button { font: inherit; color: var(--ink); background: var(--paper); border: 1px solid var(--soft); border-radius: 4px; min-height: 36px; padding: 0 12px; cursor: pointer; }
    button:hover { border-color: var(--ink); }
    button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    button.main { background: var(--blue); border-color: var(--blue); color: var(--on-blue); }
    button[hidden] { display: none; }
    button:disabled { opacity: .45; cursor: default; }
    @media (prefers-reduced-motion: reduce) { .mark.wipe { animation: none; } }
  `);
  shadow.adoptedStyleSheets = [sheet];
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const net = make("div", "net");
  const marks = make("div");
  const bar = make("div", "bar");
  bar.setAttribute("role", "dialog");
  bar.setAttribute("aria-label", "Gomme");
  const say = make("div", "say");
  const said = make("span");
  const hint = make("small");
  say.append(said, hint);
  say.setAttribute("aria-live", "polite");
  const bOne = make("button", "main", "Just this one");
  const bMany = make("button", "main", "Everything like it");
  const bUp = make("button", "", "Bigger");
  const bDown = make("button", "", "Smaller");
  const bUndo = make("button", "", "Undo");
  const bDone = make("button", "", "Done");
  for (const b of [bOne, bMany, bUp, bDown, bUndo, bDone]) b.type = "button";
  bar.append(say, bOne, bMany, bUp, bDown, bUndo, bDone);
  shadow.append(net, marks, bar);

  let target = null; // under the mouse, or chosen
  let chosen = false;
  let trail = []; // to come back down after Bigger
  let last = null; // the rule just made, for Undo
  let twins = null;

  const box = (el, cls) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    const m = make("div", `mark ${cls || ""}`);
    m.style.cssText = `left:${r.left - 2}px;top:${r.top - 2}px;width:${r.width + 4}px;height:${r.height + 4}px`;
    marks.append(m);
    return m;
  };
  const draw = (showTwins) => {
    marks.textContent = "";
    if (!target?.isConnected) return;
    if (showTwins && twins) for (const t of twins.all.slice(0, 200)) if (t !== target) box(t, "twin");
    box(target);
  };

  const under = (x, y) => {
    host.style.setProperty("pointer-events", "none", "important");
    net.style.pointerEvents = "none";
    let el = document.elementFromPoint(x, y);
    net.style.pointerEvents = "";
    host.style.setProperty("pointer-events", "auto", "important");
    // A drawing's inner lines are not things: take the whole drawing.
    while (el && el.namespaceURI !== "http://www.w3.org/1999/xhtml" && el.parentElement) el = el.closest("svg") === el ? el.parentElement : el.closest("svg") || el.parentElement;
    return el;
  };
  const visibleParent = (el) => {
    const r = el.getBoundingClientRect();
    let up = el.parentElement;
    while (up && up !== document.body) {
      const p = up.getBoundingClientRect();
      if (p.width - r.width > 3 || p.height - r.height > 3) return up;
      up = up.parentElement;
    }
    return null;
  };

  const show = () => {
    const state = chosen ? "chosen" : last ? "after" : "looking";
    const big = chosen && tooBig(target);
    twins = chosen && !big ? selectorForMany(target) : null;
    if (state === "looking") {
      said.textContent = "Click what you want to hide.";
      hint.textContent = "Press Esc to stop.";
    } else if (state === "after") {
      said.textContent = last.failed ? "That couldn't be hidden." : `Hidden: ${last.name}`;
      hint.textContent = last.failed ? "Try the block around it with Bigger." : "Click something else to hide it too.";
    } else {
      said.textContent = big ? "That's almost the whole page." : nameOf(target);
      hint.textContent = big ? "Choose something smaller." : "Not quite the right size? Use Bigger or Smaller.";
    }
    bOne.hidden = bUp.hidden = bDown.hidden = !chosen;
    bOne.disabled = big;
    bMany.hidden = !twins;
    if (twins) bMany.textContent = `Everything like it (${twins.all.length})`;
    bUp.disabled = !chosen || !visibleParent(target);
    bDown.disabled = !trail.length;
    bUndo.hidden = state !== "after" || !!last?.failed;
    bDone.textContent = chosen ? "Cancel" : "Done";
    draw();
  };

  const choose = (el) => {
    target = el;
    chosen = true;
    trail = [];
    const r = el.getBoundingClientRect();
    bar.classList.toggle("top", r.bottom > innerHeight - 110 && r.top > 140);
    show();
    bOne.focus({ preventScroll: true });
  };

  const hide = async (many) => {
    const el = target;
    const sel = many ? twins?.sel : selectorForOne(el);
    const all = many ? twins.all : [el];
    chosen = false;
    if (!sel) {
      last = { failed: true };
      return show();
    }
    const rule = { id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: nameOf(el, many), sel, many };
    marks.textContent = "";
    if (!reduce) {
      for (const t of all.slice(0, 60)) box(t, "wipe");
      await new Promise((r) => setTimeout(r, 340));
    }
    let answer;
    try {
      answer = await chrome.runtime.sendMessage({ type: "add", rule });
    } catch {}
    last = answer?.ok && answer.value ? rule : { failed: true };
    target = null;
    show();
  };

  const undo = async () => {
    if (!last || last.failed) return;
    await chrome.runtime.sendMessage({ type: "undo", id: last.id }).catch(() => {});
    last = null;
    show();
  };

  const stop = () => {
    host.remove();
    removeEventListener("keydown", onKey, true);
    removeEventListener("scroll", onMove, true);
    removeEventListener("resize", onMove, true);
    chosen = false;
    target = null;
    last = null;
    document.documentElement.focus?.();
  };
  const cancel = () => {
    if (!chosen) return stop();
    chosen = false;
    target = null;
    show();
  };
  function onKey(e) {
    const used = { Escape: cancel, ArrowUp: () => chosen && bigger(), ArrowDown: () => chosen && smaller() }[e.key];
    if (!used) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    used();
  }
  function onMove() {
    draw();
  }
  function bigger() {
    const up = visibleParent(target);
    if (!up) return;
    trail.push(target);
    target = up;
    show();
  }
  function smaller() {
    if (!trail.length) return;
    target = trail.pop();
    show();
  }

  net.addEventListener("mousemove", (e) => {
    if (chosen) return;
    const el = under(e.clientX, e.clientY);
    if (el === target) return;
    target = el === document.body || el === document.documentElement ? null : el;
    draw();
  });
  net.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const el = under(e.clientX, e.clientY);
    if (el && el !== document.body && el !== document.documentElement) choose(el);
  });
  bOne.addEventListener("click", () => hide(false));
  bMany.addEventListener("click", () => hide(true));
  bMany.addEventListener("mouseenter", () => draw(true));
  bMany.addEventListener("mouseleave", () => draw());
  bMany.addEventListener("focus", () => draw(true));
  bMany.addEventListener("blur", () => draw());
  bUp.addEventListener("click", bigger);
  bDown.addEventListener("click", smaller);
  bUndo.addEventListener("click", undo);
  bDone.addEventListener("click", cancel);
  // The page must not see what happens in Gomme's bar.
  for (const type of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "keyup", "keypress"]) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }

  const start = () => {
    if (host.isConnected) return;
    document.documentElement.append(host);
    addEventListener("keydown", onKey, true);
    addEventListener("scroll", onMove, true);
    addEventListener("resize", onMove, true);
    show();
  };
  globalThis.GommePicker = { restart: start };
  start();
})();
