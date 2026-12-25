// The backup on the home server. Everything is encrypted here, in Chrome,
// before it leaves: the server only ever holds scrambled text.
//
// Password -> PBKDF2 -> two keys: one encrypts (never leaves this computer),
// one signs requests (shared with the server once, when it is set up).
(() => {
  if (globalThis.GommeBackup) return;
  const ROUNDS = 600000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  const b64 = (buf) => {
    let s = "";
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s);
  };
  const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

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

  // ---- Keys ----
  const keysFrom = async (password, salt) => {
    const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: unb64(salt), iterations: ROUNDS }, base, 512
    );
    const lock = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
    const sign = await crypto.subtle.importKey("raw", bits.slice(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return { lock, sign, signRaw: bits.slice(32) };
  };

  // ---- Talking to the server ----
  const call = async (address, method, path, body, sign) => {
    const text = body === undefined ? "" : JSON.stringify(body);
    const headers = { "X-Gomme": "1" };
    if (text) headers["Content-Type"] = "application/json";
    if (sign) {
      const time = String(Date.now());
      const digest = hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
      headers["X-Gomme-Time"] = time;
      headers["X-Gomme-Sign"] = hex(await crypto.subtle.sign("HMAC", sign, enc.encode([method, path, time, digest].join("\n"))));
    }
    let res;
    try {
      res = await fetch(address + path, {
        method, headers, body: text || undefined, cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Trouble("away", "Your server didn't answer.");
    }
    if (res.status === 403) throw new Trouble("password", "That password doesn't match this backup.");
    if (res.status === 409) throw new Trouble("claimed", "This server already holds a Gomme backup.");
    if (!res.ok) throw new Trouble("server", `Your server refused (${res.status}).`);
    const answer = await res.json().catch(() => null);
    if (!answer || answer.app !== "gomme") throw new Trouble("other", "Something answered at that address, but it isn't Gomme's backup program.");
    return answer;
  };

  const lockUp = async (key, data) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const box = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(data)));
    return { iv: b64(iv), box: b64(box) };
  };
  const unlock = async (key, { iv, box }) => {
    try {
      return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(box))));
    } catch {
      throw new Trouble("password", "That password doesn't match this backup.");
    }
  };

  // ---- What the pages use ----
  const setUp = async (address, password) => {
    const hello = await call(address, "GET", "/hello");
    const salt = hello.salt || b64(crypto.getRandomValues(new Uint8Array(16)));
    const keys = await keysFrom(password, salt);
    if (!hello.salt) await call(address, "POST", "/claim", { salt, key: b64(keys.signRaw) });
    const { backups } = await call(address, "GET", "/backups", undefined, keys.sign); // also proves the password
    await put("backup", { address, lock: keys.lock, sign: keys.sign });
    return { backups };
  };

  const status = async () => {
    const setup = await get("backup");
    const { backupState = {} } = await chrome.storage.local.get("backupState");
    return { on: !!setup, address: setup?.address, ...backupState };
  };

  const send = async () => {
    const setup = await get("backup");
    if (!setup) return false;
    const { sites = {} } = await chrome.storage.local.get("sites");
    try {
      await call(setup.address, "PUT", "/backup", await lockUp(setup.lock, { v: 1, sites }), setup.sign);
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
    return (await call(setup.address, "GET", "/backups", undefined, setup.sign)).backups;
  };

  const fetchOne = async (id) => {
    const setup = await get("backup");
    const { backup } = await call(setup.address, "GET", `/backup/${id}`, undefined, setup.sign);
    const data = await unlock(setup.lock, backup);
    if (data?.v !== 1 || typeof data.sites !== "object") throw new Trouble("other", "This backup can't be read by this version of Gomme.");
    return data.sites;
  };

  const forget = async () => {
    await drop("backup");
    await chrome.storage.local.remove("backupState");
  };

  globalThis.GommeBackup = { cleanAddress, patternOf, setUp, status, send, list, fetchOne, forget, drawer: { get, put, drop } };
})();
