// Draws the PNG icons from the two SVG files. Run: node tests/icons.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { chromium } = createRequire("/opt/npm-tools/node_modules/")("playwright");
const dir = new URL("../extension/icons/", import.meta.url).pathname;
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const p = await b.newPage();
for (const [size, file] of [[16, "small"], [32, "small"], [48, "icon"], [128, "icon"]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${readFileSync(`${dir}${file}.svg`, "utf8")}`);
  await p.screenshot({ path: `${dir}${size}.png`, omitBackground: true });
}
await b.close();
