// "Check for updates": looks only when asked. Update rewrites Gomme's own
// folder, which Chrome lets a page do once the person has chosen it.
(() => {
  const HOME = "https://hichamabd.github.io/Gomme/";
  const sha = async (buf) =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const mine = () => Number(chrome.runtime.getManifest().version);

  const latest = async () => {
    const res = await fetch(`${HOME}version.json`, { cache: "no-store", credentials: "omit" });
    if (!res.ok) throw new Error("offline");
    const v = await res.json();
    if (!Number.isInteger(v.version) || !Array.isArray(v.files)) throw new Error("offline");
    return v;
  };

  const isGomme = async (folder) => {
    try {
      const m = JSON.parse(await (await (await folder.getFileHandle("manifest.json")).getFile()).text());
      return m.name === "Gomme" && m.key === chrome.runtime.getManifest().key;
    } catch {
      return false;
    }
  };

  // Must start from a click: Chrome shows its own question.
  const folder = async () => {
    const { drawer } = GommeBackup;
    let known = await drawer.get("folder");
    if (known && (await known.requestPermission({ mode: "readwrite" })) === "granted" && (await isGomme(known))) return known;
    known = await showDirectoryPicker({ id: "gomme", mode: "readwrite", startIn: "documents" });
    if (!(await isGomme(known))) {
      const inner = await known.getDirectoryHandle("Gomme").catch(() => null); // the folder above it
      if (inner && (await isGomme(inner))) known = inner;
      else throw new Error("folder");
    }
    await drawer.put("folder", known);
    return known;
  };

  const install = async (release) => {
    const into = await folder();
    // Everything is downloaded and checked before the first file is replaced.
    const files = [];
    for (const { path, sha256 } of release.files) {
      if (!/^[\w.-]+(\/[\w.-]+)*$/.test(path) || path.includes("..")) throw new Error("damaged");
      const res = await fetch(`${HOME}extension/${path}?v=${release.version}`, { cache: "no-store", credentials: "omit" });
      if (!res.ok) throw new Error("offline");
      const data = await res.arrayBuffer();
      if ((await sha(data)) !== sha256) throw new Error("damaged");
      files.push({ path, data });
    }
    files.sort((a, b) => (a.path === "manifest.json") - (b.path === "manifest.json")); // the manifest goes last
    for (const { path, data } of files) {
      const parts = path.split("/");
      const name = parts.pop();
      let dir = into;
      for (const p of parts) dir = await dir.getDirectoryHandle(p, { create: true });
      const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await out.write(data);
      await out.close();
    }
  };

  globalThis.GommeUpdate = { mine, latest, install };
})();
