#!/usr/bin/env node
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertDigest, DATE, ISO_WITH_ZONE, normaliseUrl } from "./validate-digest.mjs";
import { isApprovedPrimarySource } from "./source-policy.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dataValue = process.env.AI_KOL_DATA_REPO;
if (!dataValue || !dataValue.startsWith("/")) throw new Error("Set AI_KOL_DATA_REPO to an absolute private data repository path.");
const dataRoot = resolve(dataValue);
if (dataRoot === root || dataRoot.startsWith(`${root}/`)) throw new Error("AI_KOL_DATA_REPO must be outside the public repository.");

const args = process.argv.slice(2);
const dateArg = args.find((arg) => arg.startsWith("--date="))?.slice(7);
const timezone = process.env.AI_KOL_TIMEZONE ?? "Australia/Sydney";
const date = dateArg ?? new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
if (!DATE.test(date)) throw new Error("Use --date=YYYY-MM-DD.");
const runTime = process.env.AI_KOL_RUN_TIME ?? "07:00";
if (!/^\d{2}:\d{2}$/.test(runTime) || Number(runTime.slice(0, 2)) > 23 || Number(runTime.slice(3)) > 59) throw new Error("AI_KOL_RUN_TIME must use HH:MM.");
const fixturePath = args.find((arg) => arg.startsWith("--fixture="))?.slice(10) ?? args.find((arg) => arg.startsWith("--input="))?.slice(8);
const fixture = Boolean(fixturePath ?? (args.includes("--fixture") || args.includes("--input")));
const dryRun = args.includes("--dry-run");
const model = process.env.AI_KOL_MODEL ?? "gpt-5.6-luna";
const codexTimeoutMs = Number(process.env.AI_KOL_CODEX_TIMEOUT_MS ?? 1800000);
if (!Number.isInteger(codexTimeoutMs) || codexTimeoutMs < 60000) throw new Error("AI_KOL_CODEX_TIMEOUT_MS must be an integer of at least 60000.");

const roster = JSON.parse(await readFile(join(root, "config/kols.json"), "utf8"));
if (!Array.isArray(roster.kols) || roster.kols.length !== 15) throw new Error("config/kols.json must contain exactly 15 KOLs.");
const sourceKinds = new Set(["blog", "newsletter", "x", "bluesky", "linkedin", "youtube", "paper", "other"]);
const text = (value) => typeof value === "string" && value.trim().length > 0;

function zonedDateTimeToUtc(dateValue, timeValue, zone) {
  const [year, month, day] = dateValue.split("-").map(Number);
  const [hour, minute] = timeValue.split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  const parts = (instant) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant).filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const local = parts(new Date(guess));
    const displayed = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute));
    guess += target - displayed;
  }
  return new Date(guess);
}

const windowEnd = zonedDateTimeToUtc(date, runTime, timezone);
const windowStart = new Date(windowEnd.getTime() - 86400000);
const digestPath = join(dataRoot, "data/digests", `${date}.json`);
const indexPath = join(dataRoot, "data/index.json");
const researchDir = join(dataRoot, "data/research");
const researchPath = join(researchDir, `${date}.json`);

try {
  await access(digestPath);
  throw new Error(`Digest already exists for ${date}; refusing to overwrite it.`);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

function addUrl(value, urls) {
  const url = normaliseUrl(value);
  if (url) urls.add(url);
}

function addUrlsFromSignal(value, urls) {
  if (value && typeof value === "object") addUrl(value.url, urls);
  if (typeof value === "string") for (const match of value.match(/https:\/\/\S+/g) ?? []) addUrl(match.replace(/[),.;]+$/, ""), urls);
}

async function existingUrls() {
  const urls = new Set();
  try {
    const index = JSON.parse(await readFile(indexPath, "utf8"));
    for (const entry of index.digests ?? []) for (const url of entry.sourceUrls ?? []) addUrl(url, urls);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const digestDates = new Set();
  try {
    for (const file of await readdir(join(dataRoot, "data/digests"))) {
      if (!file.endsWith(".json")) continue;
      digestDates.add(file.slice(0, -5));
      const digest = JSON.parse(await readFile(join(dataRoot, "data/digests", file), "utf8"));
      for (const insight of digest.insights ?? []) {
        addUrl(insight.source?.url, urls);
        for (const signal of insight.signals ?? []) addUrlsFromSignal(signal, urls);
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  // Only completed editions contribute exclusions. A research artifact can be
  // left behind by a later synthesis failure and must remain retryable.
  try {
    for (const file of await readdir(researchDir)) {
      if (!file.endsWith(".json") || !digestDates.has(file.slice(0, -5))) continue;
      const artifact = JSON.parse(await readFile(join(researchDir, file), "utf8"));
      for (const candidate of artifact.response?.candidates ?? []) for (const signal of candidate.signals ?? []) addUrl(signal.url, urls);
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  urls.delete("");
  return urls;
}

const usedUrls = await existingUrls();
const parseJson = (value) => {
  const clean = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(clean);
  } catch {
    throw new Error("Codex returned invalid JSON.");
  }
};

function ask(prompt, schemaPath) {
  return new Promise((done, fail) => {
    const child = spawn("codex", ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ephemeral", "--model", model, "--output-schema", schemaPath, "-"], { cwd: root, stdio: ["pipe", "pipe", "pipe"], env: process.env });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback(value);
    };
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      const forceKill = setTimeout(() => child.kill("SIGKILL"), 5000);
      forceKill.unref();
      finish(fail, new Error(`Codex exceeded the ${codexTimeoutMs}ms response ceiling.`));
    }, codexTimeoutMs);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.stdin.on("error", (error) => { if (error.code !== "EPIPE") finish(fail, new Error(`Could not send the prompt to Codex: ${error.message}`)); });
    child.on("error", (error) => finish(fail, new Error(`Could not start Codex: ${error.message}`)));
    child.on("close", (code) => code === 0 ? finish(done, stdout.trim()) : finish(fail, new Error(`Codex exited ${code}: ${stderr.trim()}`)));
    child.stdin.end(prompt);
  });
}

const rosterPrompt = roster.kols.map((person) => `- ${person.id}: ${person.name}; role=${person.role}; lens=${person.lens}; primary=${Object.values(person.primary).join(", ")}`).join("\n");
const exclusions = [...usedUrls].join("\n") || "- None recorded.";
const researchPrompt = `Collect and aggregate the fixed AI KOL roster for ${date}. Exact UTC window: ${windowStart.toISOString()} inclusive through ${windowEnd.toISOString()} exclusive; timezone=${timezone}; run time=${runTime}.

Return ONLY one JSON object with:
- coverage: exactly one entry for every roster person, including silent people. Each entry has kolId, status (signals or silent), and checkedSources (the primary URLs you actually checked).
- candidates: one entry per person whose status is signals. Never create multiple candidates for one person. Aggregate every distinct qualifying signal from that person into that person's signals array.

Each signal must be an object with url, title, publishedAt, kind, and claim. claim is a short factual paraphrase of what the source says; do not add editorial analysis, importance, predictions or unsupported context. The source timestamp must be explicitly shown and inside the window. kind is one of blog,newsletter,x,bluesky,linkedin,youtube,paper,other.

Search may be used for discovery, but every signal must be verified at the person's own primary X account, blog, newsletter, paper or repository URL. Check every roster person and do not stop after finding the first few signals. Include all distinct qualifying signals you can verify in the window, while omitting duplicates, reposts without a new claim, undated pages and old posts resurfacing in search. Do not invent posts, quotes, metrics, dates, links, handles or claims. Do not write headlines, theses, why-it-matters statements or cross-KOL themes; the synthesis pass will analyse the collected signals.

Roster:
${rosterPrompt}

Excluded source URLs from completed editions:
${exclusions}

Collection guidance:
${await readFile(join(root, "prompts/editorial.md"), "utf8")}`;

const input = fixture ? JSON.parse(await readFile(resolve(fixturePath ?? join(root, "fixtures/demo-input.json")), "utf8")) : null;
let researchRaw = "";
let researchResult = null;
const emptyResearchSummary = { rosterCount: roster.kols.length, checkedCount: 0, candidateCount: 0, signalCount: 0, silentKols: [], rejectedSignalCount: 0, rejectedCandidateCount: 0 };
async function writeResearchArtifact({ response, rawResponse, validation, summary = emptyResearchSummary }) {
  if (dryRun) return;
  await mkdir(researchDir, { recursive: true });
  const artifact = {
    schema: "ai-kol-insights/research-artifact/v1",
    date,
    window: { start: windowStart.toISOString(), end: windowEnd.toISOString(), timezone },
    generated: { model, at: new Date().toISOString() },
    prompt: researchPrompt,
    rawResponse: rawResponse || "<no Codex response captured>",
    response,
    validation: { rejectedSignals: [], rejectedCandidates: [], ...validation },
    summary,
  };
  await writeFile(researchPath, `${JSON.stringify(artifact, null, 2)}\n`, "utf8");
}
try {
  researchRaw = fixture ? JSON.stringify(input.research ?? input, null, 2) : await ask(researchPrompt, join(root, "schemas/research.schema.json"));
  researchResult = fixture ? (input.research ?? input) : parseJson(researchRaw);
} catch (error) {
  await writeResearchArtifact({ response: researchResult, rawResponse: researchRaw, validation: { status: "failed", error: error instanceof Error ? error.message : String(error) } });
  throw error;
}

function validateResearchResult(value) {
  if (!value || typeof value !== "object" || !Array.isArray(value.candidates) || !Array.isArray(value.coverage)) throw new Error("Research pass must return candidates and full roster coverage.");
  const people = new Map(roster.kols.map((person) => [person.id, person]));
  const coverage = new Map();
  for (const item of value.coverage) {
    if (!people.has(item?.kolId) || coverage.has(item.kolId) || !["signals", "silent"].includes(item.status) || !Array.isArray(item.checkedSources) || item.checkedSources.length === 0 || !item.checkedSources.every((url) => /^https:\/\//.test(String(url)))) throw new Error("Research coverage must contain one checked HTTPS record for every roster person.");
    coverage.set(item.kolId, item);
  }
  if (coverage.size !== roster.kols.length) throw new Error(`Research coverage must include all ${roster.kols.length} roster people.`);
  const candidates = new Map();
  const reportedCandidates = new Set();
  const rejectedSignals = [];
  const rejectedCandidates = [];
  const newUrls = new Set(usedUrls);
  for (const candidate of value.candidates) {
    const person = people.get(candidate?.kolId);
    if (!person || reportedCandidates.has(candidate?.kolId) || !Array.isArray(candidate?.signals) || candidate.signals.length === 0) throw new Error("Research candidates must contain one non-empty signal group per active roster person.");
    reportedCandidates.add(candidate.kolId);
    const signals = [];
    for (const [index, signal] of candidate.signals.entries()) {
      try {
        const url = normaliseUrl(signal?.url);
        const publishedAt = String(signal?.publishedAt ?? "");
        if (!url || !/^https:\/\//.test(url) || !text(signal?.title) || !ISO_WITH_ZONE.test(publishedAt) || !sourceKinds.has(signal?.kind) || !text(signal?.claim)) throw new Error(`Research signal ${person.id} #${index + 1} is incomplete.`);
        if (!isApprovedPrimarySource(url, person)) throw new Error(`Research signal ${person.id} #${index + 1} does not use an approved primary source.`);
        const timestamp = Date.parse(publishedAt);
        if (timestamp < windowStart.getTime() || timestamp >= windowEnd.getTime()) throw new Error(`Research signal ${person.id} #${index + 1} is outside the exact window.`);
        if (newUrls.has(url)) throw new Error(`Research signal ${person.id} repeats source URL ${url}.`);
        newUrls.add(url);
        signals.push({ id: `${date}-${person.id}-signal-${String(index + 1).padStart(2, "0")}`, url, title: String(signal.title).trim(), publishedAt, kind: signal.kind, claim: String(signal.claim).trim() });
      } catch (error) {
        rejectedSignals.push({ kolId: person.id, signalNumber: index + 1, reason: error instanceof Error ? error.message : String(error), signal });
      }
    }
    if (signals.length) candidates.set(candidate.kolId, { person, signals });
    else rejectedCandidates.push({ kolId: person.id, reason: "All reported signals were rejected during local validation." });
  }
  for (const person of roster.kols) {
    const check = coverage.get(person.id);
    if ((check.status === "signals") !== reportedCandidates.has(person.id)) throw new Error(`Research coverage disagrees with candidates for ${person.id}.`);
    if (check.status === "silent" && check.checkedSources.length === 0) throw new Error(`Silent KOL ${person.id} must still record checked sources.`);
  }
  return {
    coverage: roster.kols.map((person) => coverage.get(person.id)),
    groups: roster.kols.filter((person) => candidates.has(person.id)).map((person) => ({ person, signals: candidates.get(person.id).signals })),
    urls: newUrls,
    rejectedSignals,
    rejectedCandidates,
  };
}

let research;
try {
  research = validateResearchResult(researchResult);
} catch (error) {
  await writeResearchArtifact({ response: researchResult, rawResponse: researchRaw, validation: { status: "failed", error: error instanceof Error ? error.message : String(error) } });
  throw error;
}
const researchSummary = {
  rosterCount: roster.kols.length,
  checkedCount: research.coverage.length,
  candidateCount: research.groups.length,
  signalCount: research.groups.reduce((count, group) => count + group.signals.length, 0),
  silentKols: research.coverage.filter((item) => item.status === "silent").map((item) => item.kolId),
  rejectedSignalCount: research.rejectedSignals.length,
  rejectedCandidateCount: research.rejectedCandidates.length,
};
await writeResearchArtifact({ response: researchResult, rawResponse: researchRaw, validation: { status: "passed", rejectedSignals: research.rejectedSignals, rejectedCandidates: research.rejectedCandidates }, summary: researchSummary });

const synthesisInput = research.groups.map(({ person, signals }, index) => ({
  kolId: person.id,
  insightId: `${date}-${String(index + 1).padStart(2, "0")}-${person.id}`,
  personName: person.name,
  personRole: person.role,
  lens: person.lens,
  signals,
}));
const synthesisPrompt = `Analyse ONLY these validated, grouped AI KOL signals for ${date}. The research pass has already checked provenance, timestamps and roster coverage. Your job is editorial analysis of the supplied evidence, not more discovery.

Return ONLY a JSON object with title, dek, executiveSummary, analyses, themes, tensions and watchNext.

Create exactly one analyses entry for every supplied active KOL group and no entry for silent KOLs. Each analysis needs kolId, signalIds, headline, summary, thesis, whyItMatters, topics and confidence. signalIds must include every supplied signal ID for that KOL so no collected signal disappears during synthesis. Aggregate related signals into one coherent analysis per KOL; do not create one insight per post.

Use only the supplied signals. Do not add facts, quotes, URLs, dates, people or claims. Keep the KOL's reported claims distinct from your editorial interpretation, identify uncertainty, and write Australian English. Themes, tensions and watchNext may connect analyses, but must reference only the supplied per-group insightId values.

Validated signal groups:
${JSON.stringify(synthesisInput, null, 2)}`;

let synthesisRaw = "";
let synthesisResult;
if (fixture) {
  const supplied = input.synthesis ?? input.editorial ?? {};
  synthesisResult = supplied.analyses ? supplied : {
    ...supplied,
    analyses: research.groups.map(({ person, signals }) => ({
      kolId: person.id,
      signalIds: signals.map((signal) => signal.id),
      headline: "Synthetic fixture signal",
      summary: "This record exists only to exercise the deterministic fixture path.",
      thesis: "The fixture validates the grouped research and synthesis contract without making a real claim.",
      whyItMatters: "It proves the pipeline can preserve and analyse structured signals.",
      topics: ["testing", "provenance"],
      confidence: "low",
    })),
  };
} else {
  synthesisRaw = await ask(synthesisPrompt, join(root, "schemas/synthesis.schema.json"));
  synthesisResult = parseJson(synthesisRaw);
}

function validateSynthesisResult(value) {
  if (!value || typeof value !== "object" || !text(value.title) || !text(value.dek) || !Array.isArray(value.executiveSummary) || !value.executiveSummary.every(text) || !Array.isArray(value.analyses) || !Array.isArray(value.themes) || !Array.isArray(value.tensions) || !Array.isArray(value.watchNext) || !value.watchNext.every(text)) throw new Error("Synthesis pass returned an incomplete editorial object.");
  const groups = new Map(research.groups.map((group) => [group.person.id, group]));
  const analyses = new Map();
  for (const analysis of value.analyses) {
    const group = groups.get(analysis?.kolId);
    if (!group || analyses.has(analysis.kolId) || !Array.isArray(analysis.signalIds) || !text(analysis.headline) || !text(analysis.summary) || !text(analysis.thesis) || !text(analysis.whyItMatters) || !Array.isArray(analysis.topics) || !analysis.topics.every(text) || !["high", "medium", "low"].includes(analysis.confidence)) throw new Error("Synthesis analyses must contain one complete analysis per active KOL.");
    const expected = new Set(group.signals.map((signal) => signal.id));
    const actual = new Set(analysis.signalIds);
    if (analysis.signalIds.length !== expected.size || actual.size !== expected.size || [...expected].some((id) => !actual.has(id))) throw new Error(`Synthesis analysis for ${analysis.kolId} did not account for every collected signal.`);
    analyses.set(analysis.kolId, analysis);
  }
  if (analyses.size !== groups.size) throw new Error("Synthesis pass omitted an active KOL analysis.");
  return analyses;
}

const analyses = validateSynthesisResult(synthesisResult);
const insights = research.groups.map(({ person, signals }, index) => {
  const analysis = analyses.get(person.id);
  const representative = [...signals].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))[0];
  return {
    id: `${date}-${String(index + 1).padStart(2, "0")}-${person.id}`,
    personId: person.id,
    personName: person.name,
    personRole: person.role,
    publishedAt: representative.publishedAt,
    source: { url: representative.url, title: representative.title, kind: representative.kind },
    headline: String(analysis.headline).trim(),
    summary: String(analysis.summary).trim(),
    thesis: String(analysis.thesis).trim(),
    whyItMatters: String(analysis.whyItMatters).trim(),
    signals: signals.map((signal) => `${signal.publishedAt} — ${signal.claim} ${signal.url}`),
    topics: [...new Set(analysis.topics.map((topic) => String(topic).trim().toLowerCase()).filter(Boolean))],
    confidence: analysis.confidence,
  };
});

const normaliseRefs = (items) => (Array.isArray(items) ? items : []).map((item, index) => ({ id: String(item.id ?? `theme-${index + 1}`), title: String(item.title ?? "").trim(), summary: String(item.summary ?? item.body ?? "").trim(), insightIds: Array.isArray(item.insightIds) ? item.insightIds.map(String) : insights.map((insight) => insight.id) }));
const generatedAt = process.env.AI_KOL_GENERATED_AT ?? (fixture ? windowEnd.toISOString() : new Date().toISOString());
if (!ISO_WITH_ZONE.test(generatedAt)) throw new Error("AI_KOL_GENERATED_AT must be ISO-8601 with timezone.");
const digest = { schema: "ai-kol-insights/digest/v1", date, window: { start: windowStart.toISOString(), end: windowEnd.toISOString(), timezone }, generated: { model, at: generatedAt }, title: String(synthesisResult.title).trim(), dek: String(synthesisResult.dek).trim(), executiveSummary: synthesisResult.executiveSummary.map(String).filter((value) => value.trim()), themes: normaliseRefs(synthesisResult.themes), insights, tensions: normaliseRefs(synthesisResult.tensions).map(({ id, ...tension }) => tension), watchNext: synthesisResult.watchNext.map(String).filter((value) => value.trim()) };
assertDigest(digest, { roster: roster.kols, expectedDate: date, windowStart, windowEnd });

let index = { schema: "ai-kol-insights/index/v1", latestDate: null, updatedAt: null, digests: [] };
try {
  index = JSON.parse(await readFile(indexPath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
if (index.schema !== "ai-kol-insights/index/v1" || !Array.isArray(index.digests)) throw new Error("Private index has an unsupported shape.");
const entry = { date, path: `data/digests/${date}.json`, title: digest.title, dek: digest.dek, insightCount: insights.length, peopleCount: new Set(insights.map((item) => item.personId)).size, topics: [...new Set(insights.flatMap((item) => item.topics))].slice(0, 20) };
index.digests = [...index.digests.filter((item) => item.date !== date), entry].sort((a, b) => b.date.localeCompare(a.date));
index.latestDate = index.digests[0]?.date ?? null;
index.updatedAt = generatedAt;

if (dryRun) {
  console.log(JSON.stringify({ digest, index, researchSummary }, null, 2));
} else {
  await mkdir(join(dataRoot, "data/digests"), { recursive: true });
  const stagingRoot = join(dataRoot, "data", `.${date}.staging`);
  await rm(stagingRoot, { recursive: true, force: true });
  await mkdir(stagingRoot, { recursive: true });
  try {
    const stagedDigest = join(stagingRoot, `${date}.json`);
    await writeFile(stagedDigest, `${JSON.stringify(digest, null, 2)}\n`, "utf8");
    await writeFile(join(stagingRoot, "index.json"), `${JSON.stringify(index, null, 2)}\n`, "utf8");
    assertDigest(JSON.parse(await readFile(stagedDigest, "utf8")), { roster: roster.kols, expectedDate: date, windowStart, windowEnd });
    await rename(stagedDigest, digestPath);
    await rename(join(stagingRoot, "index.json"), indexPath);
  } finally {
    await rm(stagingRoot, { recursive: true, force: true });
  }
  console.log(`Created ${digestPath} with ${insights.length} aggregated KOL insight${insights.length === 1 ? "" : "s"}; saved research evidence to ${researchPath}.`);
}
