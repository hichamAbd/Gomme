// The "Leave no history" line, the same in the panel and in My sites.
(() => {
  const G = globalThis.Gomme;
  const box = document.getElementById("trace");
  const knob = box.querySelector(".eraser");
  const hint = box.querySelector(".trace-hint");
  const past = box.querySelector(".trace-past");
  const say = past.querySelector("span");
  const go = past.querySelector("button");
  let site = "";
  let on = false;

  const change = (work) =>
    navigator.locks.request("gomme-sites", async () => {
      const { sites } = await G.read();
      work(sites);
      await chrome.storage.local.set({ sites });
    });

  const render = async (name, entry) => {
    if (name !== site) past.hidden = true;
    site = name;
    const can = await G.canForget();
    on = !!entry?.forget && can;
    knob.setAttribute("aria-checked", String(on));
    knob.setAttribute("aria-label", `Leave no history of ${site}`);
    box.classList.toggle("bad-now", !!entry?.forget && !can);
    hint.textContent = entry?.forget && !can
      ? "Not working: the browser's permission is missing. Switch it on again."
      : on
      ? "Pages here leave the history by themselves. You stay signed in."
      : "Take this site's pages out of the browser's history.";
    if (!on) return void (past.hidden = true);
    const n = (await G.pagesOf(site)).length;
    if (site !== name) return;
    past.hidden = n === 0;
    say.textContent = n === 1 ? "1 older page is still in the history." : `${n.toLocaleString("en-GB")} older pages are still in the history.`;
    go.textContent = n === 1 ? "Delete it for good" : "Delete them for good";
  };

  knob.addEventListener("click", async () => {
    const name = site;
    if (on) return change((sites) => {
      delete sites[name].forget;
      if (name !== G.YOUTUBE && !sites[name].rules.length) delete sites[name];
    });
    if (!(await G.canForget())) {
      // The browser may close the panel to ask: the background then finishes.
      chrome.storage.session.set({ pendingForget: { site: name, at: Date.now() } });
      const yes = await chrome.permissions.request({ permissions: G.TRACES }).catch(() => false);
      if (!yes) return chrome.storage.session.remove("pendingForget");
    }
    await change((sites) => { (sites[name] ??= G.emptySite()).forget ??= Date.now(); });
    await chrome.storage.session.remove("pendingForget");
  });
  go.addEventListener("click", async () => {
    go.disabled = true;
    const urls = await G.pagesOf(site);
    for (let i = 0; i < urls.length; i += 100) {
      await Promise.all(urls.slice(i, i + 100).map((url) => chrome.history.deleteUrl({ url })));
    }
    go.disabled = false;
    past.hidden = true;
    hint.textContent = "Done. New pages leave the history by themselves too.";
  });

  globalThis.GommeTrace = { render };
})();
