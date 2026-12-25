// The backup on the home server. No password, by the owner's choice: the copy
// stays on the home network, and any Gomme there can bring it back.
(() => {
  if (globalThis.GommeBackup) return;
  const G = globalThis.Gomme;

  class Trouble extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  // ---- A drawer that web pages and content scripts cannot open ----
  const db = () =>
    new Promise((ok, no) => {
      const r = indexedDB.open("gomme", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("drawer");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
  const drawer = async (mode, work) => {
    const d = await db();
    try {
      return await new Promise((ok, no) => {
        const t = d.transaction("drawer", mode);
        const r = work(t.objectStore("drawer"));
        t.oncomplete = () => ok(r?.result);
        t.onerror = () => no(t.error);
      });
    } finally {
      d.close();
    }
  };
  const get = (key) => drawer("readonly", (s) => s.get(key));
  const put = (key, value) => drawer("readwrite", (s) => s.put(value, key));
  const drop = (key) => drawer("readwrite", (s) => s.delete(key));

  // ---- Address ----
  const cleanAddress = (typed) => {
    let t = typed.trim();
    if (!t) return null;
    if (!/^https?:\/\//i.test(t)) t = `http://${t}`;
    try {
      const u = new URL(t);
      if (!u.port && u.protocol === "http:" && !/:80(\/|$)/.test(t)) u.port = "8377";
      return u.origin;
    } catch {
      return null;
    }
  };
  const patternOf = (address) => {
    const u = new URL(address);
    return `${u.protocol}//${u.hostname}/*`;
  };

  // ---- Talking to the server ----
  const OLD = "The program on your server is an older version. Update it with the message on Gomme's page.";
  const call = async (address, method, path, body) => {
    const headers = { "X-Gomme": "1" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let res;
    try {
      res = await fetch(address + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Trouble("away", "Your server didn't answer.");
    }
    if (res.status === 403) throw new Trouble("old", OLD); // version 1 wanted signatures
    if (!res.ok) throw new Trouble("server", `Your server refused (${res.status}).`);
    const answer = await res.json().catch(() => null);
    if (!answer || answer.app !== "gomme") throw new Trouble("other", "Something answered at that address, but it isn't Gomme's backup program.");
    return answer;
  };

  // Copies made by Gomme 1 were locked with a password. The browser that made
  // them still has the key.
  const unlock = async (lock, { iv, box }) => {
    const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    try {
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes(iv) }, lock, bytes(box))));
    } catch {
      throw new Trouble("locked", "This older copy was locked with a password and can't be opened here.");
    }
  };

  // ---- What the pages use ----
  const usable = (backups, setup) => backups.filter((b) => !b.locked || setup?.lock);
  const setUp = async (address) => {
    const { v } = await call(address, "GET", "/hello");
    if (v !== 2) throw new Trouble("old", OLD);
    const { backups } = await call(address, "GET", "/backups");
    const before = await get("backup");
    const setup = { address, ...(before?.lock && { lock: before.lock }) };
    await put("backup", setup);
    return { backups: usable(backups, setup) };
  };

  const status = async () => {
    const setup = await get("backup");
    const { backupState = {} } = await chrome.storage.local.get("backupState");
    return { on: !!setup?.address, address: setup?.address, ...backupState };
  };

  const send = async () => {
    const setup = await get("backup");
    if (!setup?.address) return false;
    const { sites = {} } = await chrome.storage.local.get("sites");
    try {
      await call(setup.address, "PUT", "/backup", { v: 1, sites });
      await chrome.storage.local.set({ backupState: { waiting: false, last: Date.now(), trouble: "" } });
      return true;
    } catch (e) {
      const { backupState = {} } = await chrome.storage.local.get("backupState");
      await chrome.storage.local.set({ backupState: { ...backupState, waiting: true, trouble: e.code === "away" ? "" : e.message } });
      return false;
    }
  };

  const list = async () => {
    const setup = await get("backup");
    return usable((await call(setup.address, "GET", "/backups")).backups, setup);
  };

  const fetchOne = async (id) => {
    const setup = await get("backup");
    const { backup } = await call(setup.address, "GET", `/backup/${id}`);
    const data = backup?.box ? await unlock(setup.lock, backup) : backup;
    const sites = data?.v === 1 && G.cleanSites(data.sites);
    if (!sites) throw new Trouble("other", "This backup can't be read by this version of Gomme.");
    return sites;
  };

  // Keeps the key of old locked copies, in case they are wanted later.
  const forget = async () => {
    const setup = await get("backup");
    if (setup?.lock) await put("backup", { lock: setup.lock });
    else await drop("backup");
    await chrome.storage.local.remove("backupState");
  };

  globalThis.GommeBackup = { cleanAddress, patternOf, setUp, status, send, list, fetchOne, forget, drawer: { get, put, drop } };
})();
