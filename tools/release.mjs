// Prepares what the site publishes: version.json (read by "Check for updates")
// and Gomme.zip (the first installation).
// Run after every change: node tools/release.mjs "One plain line on what's new."
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const ext = join(root, "extension");
const notes = process.argv[2];
if (!notes) throw new Error("Say what's new, in one plain line.");
const { version } = JSON.parse(readFileSync(join(ext, "manifest.json")));
const old = existsSync(join(root, "version.json")) ? JSON.parse(readFileSync(join(root, "version.json"))) : null;
if (old && old.published && Number(version) < old.version) throw new Error("The version in manifest.json went down.");

const walk = (dir) => readdirSync(dir).sort().flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const files = walk(ext).map((f) => ({ path: relative(ext, f), sha256: createHash("sha256").update(readFileSync(f)).digest("hex") }));
writeFileSync(join(root, "version.json"), `${JSON.stringify({ version: Number(version), notes, files }, null, 1)}\n`);

const temp = mkdtempSync(join(tmpdir(), "gomme-zip-"));
cpSync(ext, join(temp, "Gomme"), { recursive: true });
rmSync(join(root, "Gomme.zip"), { force: true });
execFileSync("zip", ["-qrX", join(root, "Gomme.zip"), "Gomme"], { cwd: temp });
rmSync(temp, { recursive: true });
console.log(`version ${version}, ${files.length} files`);
