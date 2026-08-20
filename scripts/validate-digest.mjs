#!/usr/bin/env node
import { readFile } from "node:fs/promises";

export const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
export const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = new Set(["blog", "newsletter", "x", "bluesky", "linkedin", "youtube", "paper", "other"]);
const text = (value) => typeof value === "string" && value.trim().length > 0;
export function normaliseUrl(value) { try { const url = new URL(String(value)); url.hash = ""; return url.toString().replace(/\/$/, ""); } catch { return ""; } }

export function assertDigest(value, { roster = [], expectedDate, windowStart, windowEnd } = {}) {
  if (!value || typeof value !== "object" || value.schema !== "ai-kol-insights/digest/v1") throw new Error("Unsupported digest schema.");
  if (!DATE.test(value.date) || (expectedDate && value.date !== expectedDate)) throw new Error("Digest has an invalid date.");
  if (!value.window || !ISO_WITH_ZONE.test(value.window.start) || !ISO_WITH_ZONE.test(value.window.end) || !text(value.window.timezone)) throw new Error("Digest has an invalid research window.");
  const start = windowStart?.getTime() ?? Date.parse(value.window.start); const end = windowEnd?.getTime() ?? Date.parse(value.window.end); if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error("Digest window is invalid.");
  if (!text(value.title) || !text(value.dek) || !Array.isArray(value.executiveSummary) || !value.executiveSummary.every(text) || !Array.isArray(value.themes) || !Array.isArray(value.insights) || !Array.isArray(value.tensions) || !Array.isArray(value.watchNext) || !value.watchNext.every(text)) throw new Error("Digest sections are incomplete.");
  if (!value.generated || !text(value.generated.model) || !ISO_WITH_ZONE.test(String(value.generated.at ?? ""))) throw new Error("Digest generation metadata is invalid.");
  const known = new Map(roster.map((kol) => [kol.id, kol])); const ids = new Set(); const urls = new Set();
  for (const [index, insight] of value.insights.entries()) {
    const person = known.get(insight?.personId); if (!person || insight.personName !== person.name || insight.personRole !== person.role) throw new Error(`Insight ${index + 1} references an unknown person or role.`);
    for (const field of ["id", "headline", "summary", "thesis", "whyItMatters"]) if (!text(insight[field])) throw new Error(`Insight ${index + 1} is missing ${field}.`);
    if (ids.has(insight.id)) throw new Error(`Duplicate insight id: ${insight.id}`); ids.add(insight.id);
    if (!ISO_WITH_ZONE.test(String(insight.publishedAt ?? ""))) throw new Error(`Insight ${index + 1} has an invalid timestamp.`);
    const timestamp = Date.parse(insight.publishedAt); if (!Number.isFinite(timestamp) || timestamp < start || timestamp >= end) throw new Error(`Insight ${index + 1} is outside the exact research window.`);
    if (!insight.source || !text(insight.source.url) || !text(insight.source.title) || !KINDS.has(insight.source.kind)) throw new Error(`Insight ${index + 1} has invalid source metadata.`);
    const url = normaliseUrl(insight.source.url); if (!url || !/^https?:\/\//.test(url) || urls.has(url)) throw new Error(`Duplicate or invalid source URL: ${url}`); urls.add(url);
    if (!Array.isArray(insight.signals) || !insight.signals.every(text) || !Array.isArray(insight.topics) || !insight.topics.every(text) || !["high", "medium", "low"].includes(insight.confidence)) throw new Error(`Insight ${index + 1} has invalid signals, topics or confidence.`);
  }
  for (const theme of value.themes) if (!text(theme?.id) || !text(theme.title) || !text(theme.summary) || !Array.isArray(theme.insightIds) || theme.insightIds.some((id) => !ids.has(id))) throw new Error("Theme references an unknown insight.");
  for (const tension of value.tensions) if (!text(tension?.title) || !text(tension.summary) || !Array.isArray(tension.insightIds) || tension.insightIds.some((id) => !ids.has(id))) throw new Error("Tension references an unknown insight.");
  return true;
}

if (process.argv[1]?.endsWith("validate-digest.mjs")) { const path = process.argv.find((arg) => arg.startsWith("--file="))?.slice(7); if (!path) throw new Error("Use --file=PATH."); const value = JSON.parse(await readFile(path, "utf8")); if (value.schema !== "ai-kol-insights/digest/v1") throw new Error("A roster is required for full digest validation."); console.log(`Digest structure loaded: ${path}`); }
