#!/usr/bin/env node
import { readFile } from "node:fs/promises";
const roster = JSON.parse(await readFile(new URL("../config/kols.json", import.meta.url), "utf8"));
if (roster.schema !== "ai-kol-insights/kols/v1" || !Array.isArray(roster.kols) || roster.kols.length !== 15) throw new Error("Roster must contain exactly 15 KOLs.");
const ids = new Set();
for (const kol of roster.kols) { if (!/^[a-z0-9][a-z0-9-]*$/.test(kol.id) || ids.has(kol.id) || !kol.name || !kol.role || !kol.lens || !kol.primary || !Object.keys(kol.primary).length) throw new Error(`Invalid roster entry: ${kol.id ?? "unknown"}.`); ids.add(kol.id); for (const url of Object.values(kol.primary)) if (!/^https:\/\//.test(url)) throw new Error(`Invalid primary URL for ${kol.id}.`); }
console.log(`Validated ${roster.kols.length} curated AI KOLs.`);
