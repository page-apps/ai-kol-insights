import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isApprovedPrimarySource } from "../scripts/source-policy.mjs";
import { assertDigest } from "../scripts/validate-digest.mjs";

const roster = JSON.parse(await readFile(new URL("../config/kols.json", import.meta.url), "utf8"));
const simon = roster.kols.find((person) => person.id === "simon-willison");
const chip = roster.kols.find((person) => person.id === "chip-huyen");

test("source policy accepts a person's own post and rejects another account or secondary domain", () => {
  assert.equal(isApprovedPrimarySource("https://x.com/chipro/status/123", chip), true);
  assert.equal(isApprovedPrimarySource("https://x.com/chiphuyen/status/123", chip), false);
  assert.equal(isApprovedPrimarySource("https://simonwillison.net/2026/Aug/20/example/", simon), true);
  assert.equal(isApprovedPrimarySource("https://example.com/simon-willison", simon), false);

  const andrew = roster.kols.find((person) => person.id === "andrew-ng");
  assert.equal(isApprovedPrimarySource("https://www.deeplearning.ai/the-batch/issue-314/", andrew), true);
  assert.equal(isApprovedPrimarySource("https://www.deeplearning.ai/courses/", andrew), false);

  const arvind = roster.kols.find((person) => person.id === "arvind-narayanan");
  assert.equal(isApprovedPrimarySource("https://www.cs.princeton.edu/~arvindn/papers/", arvind), true);
  assert.equal(isApprovedPrimarySource("https://www.cs.princeton.edu/~other/", arvind), false);
});

test("digest validation enforces people, provenance, freshness, and relationships", () => {
  const digest = {
    schema: "ai-kol-insights/digest/v1",
    date: "2026-01-01",
    window: { start: "2025-12-30T19:30:00.000Z", end: "2025-12-31T19:30:00.000Z", timezone: "Australia/Sydney" },
    generated: { model: "gpt-5.6-luna", at: "2025-12-31T19:30:00.000Z" },
    title: "Fixture edition",
    dek: "A deterministic contract test.",
    executiveSummary: ["Synthetic data only."],
    themes: [{ id: "verification", title: "Verification", summary: "Source validation matters.", insightIds: ["fixture-1"] }],
    insights: [{
      id: "fixture-1", personId: simon.id, personName: simon.name, personRole: simon.role,
      publishedAt: "2025-12-31T12:00:00+11:00",
      source: { url: "https://simonwillison.net/", title: "Fixture source", kind: "other" },
      headline: "Fixture", summary: "Fixture summary.", thesis: "Fixture thesis.", whyItMatters: "Fixture consequence.",
      signals: ["Synthetic"], topics: ["testing"], confidence: "low",
    }],
    tensions: [],
    watchNext: ["Replace fixtures with primary-source research."],
  };
  assert.equal(assertDigest(digest, { roster: roster.kols }), true);
  const stale = structuredClone(digest);
  stale.insights[0].publishedAt = "2025-12-29T12:00:00Z";
  assert.throws(() => assertDigest(stale, { roster: roster.kols }), /outside the exact research window/);
});
