// My sites, the backup and updates.
const G = globalThis.Gomme;
const B = globalThis.GommeBackup;
const $ = (id) => document.getElementById(id);
const YT = G.YOUTUBE;

const change = (work) =>
  navigator.locks.request("gomme-sites", async () => {
    const { sites } = await G.read();
    const answer = work(sites);
    await chrome.storage.local.set({ sites });
    return answer;
  });

const when = (t) => {
  const d = new Date(t);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const day = new Date(d).setHours(0, 0, 0, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  if (day === today) return `today at ${time}`;
  if (today - day <= 90000000) return `yesterday at ${time}`;
  return `on ${d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} at ${time}`;
};
const things = (n) => (n === 1 ? "1 thing" : `${n} things`);

// ---- Toast ----
let toastTimer;
const toast = (text, undo) => {
  const t = $("toast");
  t.firstElementChild.textContent = text;
  const b = t.querySelector("button");
  b.hidden = !undo;
  b.onclick = () => {
    t.hidden = true;
    undo();
  };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 9000);
};

// ---- Navigation ----
const view = () => decodeURIComponent(location.hash.slice(1));
const show = (id) => {
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== id;
};
let known = {};
const render = async () => {
  const { sites } = await G.read();
  known = sites;
  const names = Object.keys(sites).sort((a, b) => (b === YT) - (a === YT) || a.localeCompare(b));
  let now = view();
  if (!["welcome", "backup", "updates"].includes(now) && !sites[now]) now = names[0] || "welcome";

  $("nav-sites").replaceChildren(...names.map((name) => {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `#${name}`;
    const label = document.createElement("span");
    label.textContent = name;
    const n = document.createElement("b");
    n.textContent = sites[name].paused ? "paused" : G.listOf(name, sites[name]).filter((r) => r.on).length + (sites[name].forget ? 1 : 0);
    a.append(label, n);
    if (name === now) a.setAttribute("aria-current", "page");
    li.append(a);
    return li;
  }));
  for (const a of $("nav-more").querySelectorAll("a")) a.toggleAttribute("aria-current", a.hash === `#${now}`);
  const state = await B.status();
  $("dot").hidden = !(state.on && state.trouble);

  if (now === "welcome") show("v-welcome");
  else if (now === "backup") {
    show("v-backup");
    await renderBackup(state);
  } else if (now === "updates") {
    show("v-updates");
    $("u-mine").textContent = GommeUpdate.mine();
  } else {
    show("v-site");
    await renderSite(now, sites[now]);
  }
};
addEventListener("hashchange", () => {
  scrollTo(0, 0);
  render();
});

// ---- One site ----
let editing = null;
const renderSite = async (site, entry) => {
  const items = G.listOf(site, entry);
  $("s-name").textContent = site;
  $("s-count").textContent = entry.paused ? "Hiding is paused here: everything shows." : `${things(items.filter((i) => i.on).length + (entry.forget ? 1 : 0))} rubbed out`;
  $("s-open").href = site === YT ? "https://www.youtube.com/" : `https://${site}/`;
  $("s-pause").textContent = entry.paused ? "Start again on this site" : "Pause hiding on this site";
  $("s-pause").onclick = () => change((s) => { s[site].paused = !s[site].paused; });
  $("s-delete").lastElementChild.textContent = site === YT ? "Show everything again on YouTube" : "Delete this site";
  $("s-delete").onclick = () => removeSite(site);
  await GommeTrace.render(site, entry);
  const missing = await missingFor([site]);
  $("s-allow").hidden = !missing.length;
  $("s-allow-go").onclick = () => allow([site]);

  $("rules-none").hidden = items.length > 0;
  if (editing && $("rules").contains(document.activeElement)) return; // do not wipe a name being typed
  $("rules").replaceChildren(...items.map((item) => ruleRow(site, item, entry.paused)));
};

const ruleRow = (site, item, paused) => {
  const li = document.createElement("li");
  const what = document.createElement("div");
  what.className = "what";
  const title = document.createElement("p");
  title.className = "title";
  const inner = document.createElement("span");
  inner.textContent = item.name;
  inner.classList.toggle("gone", item.on && !paused);
  title.append(inner);
  what.append(title);
  const hint = item.builtIn ? item.hint : `${item.many ? "Everything like it" : "Just this one"}, added ${when(item.at)}`;
  if (hint) {
    const p = document.createElement("p");
    p.className = "soft";
    p.textContent = hint;
    what.append(p);
  }
  li.append(what);

  const tool = (icon, label, act) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tool";
    b.innerHTML = GommeIcons[icon];
    b.title = label;
    b.setAttribute("aria-label", `${label}: ${item.name}`);
    b.addEventListener("click", act);
    li.append(b);
  };
  if (!item.builtIn) {
    tool("pen", "Rename", () => rename(site, item, title));
    tool("bin", "Delete", () => removeRule(site, item));
  }
  const knob = document.createElement("button");
  knob.type = "button";
  knob.className = "eraser";
  knob.setAttribute("role", "switch");
  knob.setAttribute("aria-checked", String(item.on));
  knob.setAttribute("aria-label", `Hide ${item.name}`);
  knob.addEventListener("click", async () => {
    await change((s) => {
      if (item.builtIn) (s[site].switches ??= {})[item.id] = !item.on;
      else s[site].rules.find((r) => r.id === item.id).on = !item.on;
    });
    await render();
    document.querySelector(`#rules [aria-label="Hide ${CSS.escape(item.name)}"]`)?.focus();
  });
  li.append(knob);
  return li;
};

const rename = (site, item, title) => {
  const input = document.createElement("input");
  input.value = item.name;
  input.maxLength = 80;
  input.setAttribute("aria-label", "New name");
  editing = item.id;
  title.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editing = null;
    const name = input.value.trim();
    if (save && name && name !== item.name) await change((s) => { s[site].rules.find((r) => r.id === item.id).name = name; });
    await render();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
};

const removeRule = async (site, item) => {
  let was, at;
  await change((s) => {
    at = s[site].rules.findIndex((r) => r.id === item.id);
    [was] = s[site].rules.splice(at, 1);
  });
  toast(`Deleted: ${item.name}`, () => change((s) => { (s[site] ??= G.emptySite()).rules.splice(at, 0, was); }));
};

const removeSite = async (site) => {
  let was;
  await change((s) => {
    was = s[site];
    if (site === YT) s[site] = { ...(was.forget && { forget: was.forget }), paused: false, switches: Object.fromEntries(G.SWITCHES.map((x) => [x.id, false])), rules: [] };
    else delete s[site];
  });
  if (site !== YT) {
    history.replaceState(null, "", "#");
    await chrome.permissions.remove({ origins: G.originsOf(site) }).catch(() => {});
    await render();
  }
  toast(site === YT ? "Everything shows again on YouTube" : `Deleted: ${site}`, async () => {
    if (site !== YT) await chrome.permissions.request(needs({ [site]: was })).catch(() => {});
    await change((s) => { s[site] = was; });
    location.hash = `#${site}`;
  });
};

// ---- Permissions (after bringing a backup to a new PC) ----
const missingFor = async (names) => {
  const { sites } = await G.read();
  const canForget = await G.canForget();
  const out = [];
  for (const n of names) {
    const hides = n !== YT && sites[n]?.rules.length;
    if ((sites[n]?.forget && !canForget) || (hides && !(await chrome.permissions.contains({ origins: [G.originsOf(n)[0]] })))) out.push(n);
  }
  return out;
};
const needs = (sites) => {
  const names = Object.keys(sites);
  return {
    origins: names.filter((n) => n !== YT && sites[n].rules.length).flatMap(G.originsOf),
    permissions: names.some((n) => sites[n].forget) ? G.TRACES : [],
  };
};
const allow = async (names) => {
  const all = known; // read before the click: Chrome wants the question right after it
  await chrome.permissions.request(needs(Object.fromEntries(names.filter((n) => all[n]).map((n) => [n, all[n]])))).catch(() => false);
  render();
};

// ---- Backup ----
let pendingChoice = null;
const renderBackup = async (state) => {
  $("b-off").hidden = state.on;
  $("b-choose").hidden = !pendingChoice;
  $("b-on").hidden = !state.on || !!pendingChoice;
  if (!state.on || pendingChoice) return;
  $("b-state").textContent = !state.waiting && !state.last
    ? "Nothing has been copied from this PC yet."
    : state.waiting
    ? state.last ? `Some changes are waiting. Last copy: ${when(state.last)}.` : "The first copy is waiting."
    : `Everything is backed up. Last copy: ${when(state.last)}.`;
  $("b-where").textContent = state.waiting
    ? `Gomme tries again by itself, every half hour, when ${state.address} can be reached.`
    : `On ${state.address}. A new copy leaves a minute after each change.`;
  $("b-trouble").textContent = state.trouble || "";
};

$("b-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("b-bad").textContent = "";
  const address = B.cleanAddress($("b-address").value);
  if (!address) return void ($("b-bad").textContent = "That address doesn't look right. It should be like 192.168.1.10.");
  const yes = await chrome.permissions.request({ origins: [B.patternOf(address)] });
  if (!yes) return void ($("b-bad").textContent = "Chrome needs your yes to let Gomme talk to your server.");
  $("b-go").disabled = true;
  $("b-go").textContent = "Connecting…";
  try {
    const { backups } = await B.setUp(address);
    if (backups.length) {
      pendingChoice = backups[0];
      $("b-found").textContent = `Your server already has a list, saved ${when(backups[0].at)}. Which one do you want here?`;
    } else await B.send();
  } catch (err) {
    $("b-bad").textContent = err.code === "away"
      ? `Nothing answered at ${address}. Check the address, that you're at home, and that the program is installed on the server.`
      : err.message;
  }
  $("b-go").disabled = false;
  $("b-go").textContent = "Switch on the backup";
  render();
});

const bringBack = async (id, badLine) => {
  try {
    const before = (await G.read()).sites;
    const sites = await B.fetchOne(id);
    await change((s) => {
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, sites);
    });
    pendingChoice = null;
    $("b-list").replaceChildren();
    const missing = await missingFor(Object.keys(sites));
    await render();
    const undo = () => change((s) => {
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, before);
    });
    if (missing.length) askAll(missing);
    toast("Your list is back", undo);
  } catch (err) {
    badLine.textContent = err.message;
  }
};
// One yes in Chrome for all the sites at once.
const askAll = (names) => {
  const box = document.createElement("div");
  box.className = "alert";
  const p = document.createElement("p");
  p.textContent = names.length === 1 ? `One last yes: Chrome must allow Gomme on ${names[0]}.` : `One last yes: Chrome must allow Gomme on ${names.length} of your sites.`;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn main";
  b.textContent = "Allow";
  b.addEventListener("click", async () => {
    await allow(names);
    box.remove();
  });
  box.append(p, b);
  document.querySelector("main .alert.all")?.remove();
  box.classList.add("all");
  $("v-backup").prepend(box);
};
$("b-take").addEventListener("click", () => bringBack(pendingChoice.id, $("b-bad2")));
$("b-keep").addEventListener("click", async () => {
  pendingChoice = null;
  await B.send();
  render();
});
$("b-now").addEventListener("click", async () => {
  $("b-now").disabled = true;
  const done = await B.send();
  $("b-now").disabled = false;
  await render();
  if (!done && !$("b-trouble").textContent) $("b-trouble").textContent = "Your server didn't answer. Are you at home?";
});
$("b-older").addEventListener("click", async () => {
  try {
    const all = await B.list();
    $("b-trouble").textContent = "";
    $("b-list").replaceChildren(...all.map(({ id, at }) => {
      const li = document.createElement("li");
      const s = document.createElement("span");
      s.textContent = when(at).replace(/^./, (c) => c.toUpperCase());
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn";
      b.textContent = "Bring back";
      b.addEventListener("click", () => bringBack(id, $("b-trouble")));
      li.append(s, b);
      return li;
    }));
  } catch (err) {
    $("b-trouble").textContent = err.message;
  }
});
$("b-stop").addEventListener("click", async () => {
  await B.forget();
  $("b-list").replaceChildren();
  render();
  toast("Backup switched off. The copies stay on your server.");
});

// ---- Updates ----
let release = null;
$("u-check").addEventListener("click", async () => {
  const say = $("u-say");
  $("u-check").disabled = true;
  say.textContent = "Looking…";
  try {
    release = await GommeUpdate.latest();
    const newer = release.version > GommeUpdate.mine();
    say.textContent = newer ? `Version ${release.version} is available. ${release.notes}` : "You have the latest version.";
    $("u-go").hidden = $("u-how").hidden = !newer;
    $("u-check").hidden = newer;
  } catch {
    say.textContent = "Gomme can't reach its page. Check your connection and try again later.";
  }
  $("u-check").disabled = false;
});
$("u-go").addEventListener("click", async () => {
  const say = $("u-say");
  $("u-go").disabled = true;
  try {
    await GommeUpdate.install(release);
    say.textContent = "Updated. Gomme restarts now, and this page closes. Reload the sites you have open.";
    setTimeout(() => chrome.runtime.reload(), 1200);
    return;
  } catch (err) {
    say.textContent = {
      folder: "That isn't Gomme's folder. Choose the one that contains manifest.json.",
      offline: "The download stopped. Nothing was changed. Try again later.",
      damaged: "A file arrived damaged. Nothing was changed. Try again in a few minutes.",
    }[err.message] || (err.name === "AbortError" ? "Nothing was changed." : `The update didn't work: ${err.message}`);
  }
  $("u-go").disabled = false;
});

chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && (c.sites || c.backupState)) render();
});
render();
