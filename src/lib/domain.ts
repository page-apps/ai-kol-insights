export const INDEX_SCHEMA = "ai-kol-insights/index/v1";
export const DIGEST_SCHEMA = "ai-kol-insights/digest/v1";

export interface DigestIndexEntry {
  date: string;
  path: string;
  title: string;
  dek: string;
  insightCount: number;
  peopleCount: number;
  topics: string[];
}

export interface DigestIndex {
  schema: typeof INDEX_SCHEMA;
  latestDate: string | null;
  updatedAt: string | null;
  digests: DigestIndexEntry[];
}

export type SourceKind = "blog" | "newsletter" | "x" | "bluesky" | "linkedin" | "youtube" | "paper" | "other";
export type Confidence = "high" | "medium" | "low";

export interface Insight {
  id: string;
  personId: string;
  personName: string;
  personRole: string;
  publishedAt: string;
  source: { url: string; title: string; kind: SourceKind };
  headline: string;
  summary: string;
  thesis: string;
  whyItMatters: string;
  signals: string[];
  topics: string[];
  confidence: Confidence;
}

export interface DigestTheme {
  id: string;
  title: string;
  summary: string;
  insightIds: string[];
}

export interface DigestTension {
  title: string;
  summary: string;
  insightIds: string[];
}

export interface DailyDigest {
  schema: typeof DIGEST_SCHEMA;
  date: string;
  window: { start: string; end: string; timezone: string };
  generated: { model: string; at: string };
  title: string;
  dek: string;
  executiveSummary: string[];
  themes: DigestTheme[];
  insights: Insight[];
  tensions: DigestTension[];
  watchNext: string[];
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const date = (value: unknown): value is string => text(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const timestamp = (value: unknown): value is string => text(value) && Number.isFinite(Date.parse(value));
const absoluteUrl = (value: unknown): value is string => {
  if (!text(value)) return false;
  try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
};

function validIndexEntry(value: unknown): value is DigestIndexEntry {
  return record(value) && date(value.date) && text(value.path) && value.path === `data/digests/${value.date}.json` &&
    text(value.title) && text(value.dek) && Number.isInteger(value.insightCount) && Number(value.insightCount) >= 0 &&
    Number.isInteger(value.peopleCount) && Number(value.peopleCount) >= 0 && texts(value.topics);
}

export function parseDigestIndex(value: unknown): DigestIndex {
  if (!record(value) || value.schema !== INDEX_SCHEMA || !(value.latestDate === null || date(value.latestDate)) ||
    !(value.updatedAt === null || timestamp(value.updatedAt)) || !Array.isArray(value.digests) || !value.digests.every(validIndexEntry)) {
    throw new Error("The private repository returned an unsupported digest index.");
  }
  const digestDates = value.digests.map((entry) => entry.date);
  if (new Set(digestDates).size !== digestDates.length) throw new Error("The digest index contains duplicate dates.");
  if (value.latestDate !== null && !digestDates.includes(value.latestDate)) throw new Error("The digest index latest date is missing.");
  return value as unknown as DigestIndex;
}

function validInsight(value: unknown): value is Insight {
  if (!record(value) || !text(value.id) || !text(value.personId) || !text(value.personName) || !text(value.personRole) ||
    !timestamp(value.publishedAt) || !record(value.source) || !absoluteUrl(value.source.url) || !text(value.source.title) ||
    !["blog", "newsletter", "x", "bluesky", "linkedin", "youtube", "paper", "other"].includes(String(value.source.kind)) ||
    !text(value.headline) || !text(value.summary) || !text(value.thesis) || !text(value.whyItMatters) || !texts(value.signals) ||
    !texts(value.topics) || !["high", "medium", "low"].includes(String(value.confidence))) return false;
  return true;
}

function validTheme(value: unknown): value is DigestTheme {
  return record(value) && text(value.id) && text(value.title) && text(value.summary) && texts(value.insightIds);
}

function validTension(value: unknown): value is DigestTension {
  return record(value) && text(value.title) && text(value.summary) && texts(value.insightIds);
}

export function parseDailyDigest(value: unknown): DailyDigest {
  if (!record(value) || value.schema !== DIGEST_SCHEMA || !date(value.date) || !record(value.window) ||
    !timestamp(value.window.start) || !timestamp(value.window.end) || !text(value.window.timezone) || !record(value.generated) ||
    !text(value.generated.model) || !timestamp(value.generated.at) || !text(value.title) || !text(value.dek) ||
    !texts(value.executiveSummary) || !Array.isArray(value.themes) || !value.themes.every(validTheme) ||
    !Array.isArray(value.insights) || !value.insights.every(validInsight) || !Array.isArray(value.tensions) ||
    !value.tensions.every(validTension) || !texts(value.watchNext)) {
    throw new Error("The private repository returned an unsupported daily digest.");
  }
  const ids = value.insights.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error("The digest contains duplicate insight identifiers.");
  const known = new Set(ids);
  for (const group of [...value.themes, ...value.tensions]) {
    if (group.insightIds.some((id) => !known.has(id))) throw new Error("The digest contains a broken insight relationship.");
  }
  const start = Date.parse(value.window.start);
  const end = Date.parse(value.window.end);
  if (start >= end || value.insights.some((item) => Date.parse(item.publishedAt) < start || Date.parse(item.publishedAt) >= end)) {
    throw new Error("The digest contains an insight outside its research window.");
  }
  return value as unknown as DailyDigest;
}
