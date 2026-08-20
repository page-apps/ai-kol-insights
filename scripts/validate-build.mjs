#!/usr/bin/env node
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve("dist");
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory)) {
    const path = join(directory, entry);
    if ((await stat(path)).isDirectory()) await walk(path); else files.push(path);
  }
}
await walk(root);
if (!files.some((file) => file.endsWith("index.html"))) throw new Error("The Pages build has no index.html.");
const forbidden = [/github_pat_[A-Za-z0-9_]+/, /ghp_[A-Za-z0-9]+/, /AI_KOL_DATA_REPO=/, /data\/digests\/\d{4}-\d{2}-\d{2}\.json[^"']*\{/] ;
for (const file of files) {
  const content = await readFile(file);
  if (content.includes(0)) continue;
  const text = content.toString("utf8");
  for (const pattern of forbidden) if (pattern.test(text)) throw new Error(`Potential private credential or generated record found in ${file}.`);
}
console.info(`Validated ${files.length} public Pages artifacts; no credential or private-record markers found.`);
