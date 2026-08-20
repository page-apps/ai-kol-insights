import { CredentialVault } from "./credentials";
import { PrivateDigestRepository } from "./repository";
import type { DailyDigest, DigestIndex, Insight } from "./domain";

const vault = new CredentialVault();
const state: { account: string | null; index: DigestIndex | null; digest: DailyDigest | null; repository: PrivateDigestRepository | null } = {
  account: null, index: null, digest: null, repository: null,
};

const $ = <T extends Element>(selector: string): T => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing UI element: ${selector}`);
  return node;
};

const dateFormatter = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney", timeZoneName: "short" });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" })[character] ?? character);
const shortDate = (value: string) => dateFormatter.format(new Date(`${value}T12:00:00Z`));

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let installPrompt: InstallPromptEvent | null = null;
const installButton = document.querySelector<HTMLButtonElement>("[data-install]");
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event as InstallPromptEvent;
  installButton?.removeAttribute("hidden");
});
installButton?.addEventListener("click", () => {
  if (!installPrompt) return;
  void installPrompt.prompt().then(() => installPrompt?.userChoice).finally(() => {
    installPrompt = null;
    installButton.setAttribute("hidden", "");
  });
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton?.setAttribute("hidden", "");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const appBase = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/`;
    void navigator.serviceWorker.register(`${appBase}service-worker.js`, { scope: appBase })
      .catch((error) => console.warn("AI Field Notes could not enable offline mode.", error));
  });
}

function setStatus(label: string, detail: string, tone: "idle" | "working" | "ready" | "error" = "idle"): void {
  $("[data-status-label]").textContent = label;
  $("[data-status-detail]").textContent = detail;
  $("[data-status]").setAttribute("data-tone", tone);
}

function showConnected(connected: boolean): void {
  document.querySelectorAll<HTMLElement>("[data-locked]").forEach((element) => element.toggleAttribute("hidden", connected));
  $("[data-reader]").toggleAttribute("hidden", !connected);
  $("[data-disconnect]").toggleAttribute("hidden", !connected);
  $("[data-connect]").toggleAttribute("hidden", connected);
}

function renderArchive(index: DigestIndex, selected: string): void {
  const select = $<HTMLSelectElement>("[data-date-select]");
  select.replaceChildren(...index.digests.map((entry) => {
    const option = document.createElement("option");
    option.value = entry.path;
    option.textContent = `${shortDate(entry.date)} · ${entry.insightCount} insights`;
    option.selected = entry.date === selected;
    return option;
  }));
}

function renderThemes(digest: DailyDigest): void {
  const element = $("[data-themes]");
  if (!digest.themes.length) { element.innerHTML = ""; return; }
  element.innerHTML = digest.themes.map((theme, index) => `
    <article class="theme-card">
      <span class="theme-number">${String(index + 1).padStart(2, "0")}</span>
      <div><h3>${escapeHtml(theme.title)}</h3><p>${escapeHtml(theme.summary)}</p></div>
    </article>`).join("");
}

function sourceLabel(insight: Insight): string {
  const labels: Record<string, string> = { x: "X", bluesky: "Bluesky", linkedin: "LinkedIn", youtube: "YouTube", blog: "Blog", newsletter: "Newsletter", paper: "Paper", other: "Source" };
  return labels[insight.source.kind] ?? "Source";
}

function insightCard(insight: Insight): string {
  return `<article class="insight-card" data-insight data-person="${escapeHtml(insight.personId)}" data-topics="${escapeHtml(insight.topics.join(" ").toLowerCase())}" data-search="${escapeHtml(`${insight.personName} ${insight.headline} ${insight.summary} ${insight.thesis} ${insight.topics.join(" ")}`.toLowerCase())}">
    <header class="insight-byline">
      <div class="monogram" aria-hidden="true">${escapeHtml(insight.personName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2))}</div>
      <div><strong>${escapeHtml(insight.personName)}</strong><span>${escapeHtml(insight.personRole)}</span></div>
      <span class="confidence confidence-${insight.confidence}">${escapeHtml(insight.confidence)} confidence</span>
    </header>
    <div class="insight-body">
      <p class="eyebrow">${escapeHtml(sourceLabel(insight))} · ${escapeHtml(timeFormatter.format(new Date(insight.publishedAt)))}</p>
      <h3>${escapeHtml(insight.headline)}</h3>
      <p>${escapeHtml(insight.summary)}</p>
      <div class="thesis"><span>The thesis</span><p>${escapeHtml(insight.thesis)}</p></div>
      <div class="why"><span>Why it matters</span><p>${escapeHtml(insight.whyItMatters)}</p></div>
      ${insight.signals.length ? `<ul class="signals">${insight.signals.map((signal) => `<li>${escapeHtml(signal)}</li>`).join("")}</ul>` : ""}
    </div>
    <footer><div class="tags">${insight.topics.map((topic) => `<button type="button" data-topic-button="${escapeHtml(topic)}">${escapeHtml(topic)}</button>`).join("")}</div><a href="${escapeHtml(insight.source.url)}" target="_blank" rel="noreferrer">Read ${escapeHtml(insight.source.title)} <span aria-hidden="true">↗</span></a></footer>
  </article>`;
}

function renderFilters(digest: DailyDigest): void {
  const people = [...new Map(digest.insights.map((item) => [item.personId, item.personName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const select = $<HTMLSelectElement>("[data-person-filter]");
  select.replaceChildren(new Option("Every voice", ""), ...people.map(([id, name]) => new Option(name, id)));
}

function renderDigest(digest: DailyDigest): void {
  state.digest = digest;
  document.title = `${digest.title} · AI KOL Insights`;
  $("[data-digest-date]").textContent = shortDate(digest.date);
  $("[data-digest-title]").textContent = digest.title;
  $("[data-digest-dek]").textContent = digest.dek;
  $("[data-window]").textContent = `Research window: ${timeFormatter.format(new Date(digest.window.start))} – ${timeFormatter.format(new Date(digest.window.end))}`;
  $("[data-summary]").innerHTML = digest.executiveSummary.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("");
  renderThemes(digest);
  $("[data-insights]").innerHTML = digest.insights.map(insightCard).join("");
  const tensionSection = $("[data-tension-section]");
  tensionSection.toggleAttribute("hidden", digest.tensions.length === 0);
  $("[data-tensions]").innerHTML = digest.tensions.map((tension) => `<article><h3>${escapeHtml(tension.title)}</h3><p>${escapeHtml(tension.summary)}</p></article>`).join("");
  $("[data-watch]").innerHTML = digest.watchNext.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  $("[data-insight-count]").textContent = String(digest.insights.length);
  $("[data-people-count]").textContent = String(new Set(digest.insights.map((item) => item.personId)).size);
  $("[data-theme-count]").textContent = String(digest.themes.length);
  renderFilters(digest);
  $<HTMLInputElement>("[data-search]").value = "";
  $<HTMLSelectElement>("[data-person-filter]").value = "";
  applyFilters();
}

function applyFilters(): void {
  const query = $<HTMLInputElement>("[data-search]").value.trim().toLowerCase();
  const person = $<HTMLSelectElement>("[data-person-filter]").value;
  let visible = 0;
  document.querySelectorAll<HTMLElement>("[data-insight]").forEach((card) => {
    const matches = (!query || card.dataset.search?.includes(query)) && (!person || card.dataset.person === person);
    card.toggleAttribute("hidden", !matches);
    if (matches) visible += 1;
  });
  $("[data-filter-count]").textContent = `${visible} ${visible === 1 ? "insight" : "insights"}`;
  $("[data-empty]").toggleAttribute("hidden", visible !== 0);
}

async function loadDigest(path: string): Promise<void> {
  if (!state.repository) return;
  setStatus("Loading edition", "Fetching and validating the selected private digest", "working");
  const digest = await state.repository.digest(path);
  renderDigest(digest);
  renderArchive(state.index!, digest.date);
  setStatus(`Connected as ${state.account}`, `Private data · updated ${timeFormatter.format(new Date(digest.generated.at))}`, "ready");
}

async function connect(token: string): Promise<void> {
  setStatus("Connecting to GitHub", "Checking account and read access to the fixed private repository", "working");
  const repository = new PrivateDigestRepository(token);
  const account = await repository.verify();
  const index = await repository.index();
  state.repository = repository;
  state.account = account;
  state.index = index;
  showConnected(true);
  if (!index.digests.length || !index.latestDate) {
    $("[data-empty-repository]").removeAttribute("hidden");
    $("[data-edition]").setAttribute("hidden", "");
    setStatus(`Connected as ${account}`, "The private repository is ready; no editions have been generated yet", "ready");
    return;
  }
  $("[data-empty-repository]").setAttribute("hidden", "");
  $("[data-edition]").removeAttribute("hidden");
  const latest = index.digests.find((entry) => entry.date === index.latestDate) ?? index.digests[0];
  if (!latest) throw new Error("The private digest index is empty.");
  await loadDigest(latest.path);
}

function openDialog(): void {
  const dialog = $<HTMLDialogElement>("[data-connect-dialog]");
  $("[data-shared-option]").toggleAttribute("hidden", !vault.hasShared());
  $("[data-connect-error]").textContent = "";
  dialog.showModal();
}

async function attempt(action: () => Promise<void>): Promise<void> {
  try { await action(); }
  catch (error) {
    const message = error instanceof Error ? error.message : "The private reader could not connect.";
    setStatus("Connection failed", message, "error");
    $("[data-connect-error]").textContent = message;
    if (!$<HTMLDialogElement>("[data-connect-dialog]").open) openDialog();
  }
}

document.querySelectorAll<HTMLElement>("[data-connect]").forEach((button) => button.addEventListener("click", openDialog));
$("[data-dialog-close]").addEventListener("click", () => $<HTMLDialogElement>("[data-connect-dialog]").close());
$("[data-token-toggle]").addEventListener("click", () => {
  const input = $<HTMLInputElement>("[data-token]");
  input.type = input.type === "password" ? "text" : "password";
  $("[data-token-toggle]").textContent = input.type === "password" ? "Show" : "Hide";
});
$("[data-token-form]").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>("[data-token]");
  const persistence = $<HTMLInputElement>('input[name="persistence"]:checked').value as "memory" | "session" | "local";
  void attempt(async () => {
    const token = vault.prepare(input.value);
    await connect(token);
    vault.connect(token, persistence);
    input.value = "";
    $<HTMLDialogElement>("[data-connect-dialog]").close();
  });
});
$("[data-use-shared]").addEventListener("click", () => void attempt(async () => {
  const token = vault.sharedToken();
  await connect(token);
  vault.useShared();
  $<HTMLDialogElement>("[data-connect-dialog]").close();
}));
$("[data-disconnect]").addEventListener("click", () => {
  vault.disconnect();
  state.account = null; state.index = null; state.digest = null; state.repository = null;
  showConnected(false);
  setStatus("Private reader", "Connect a fine-grained PAT to load your daily brief", "idle");
});
$("[data-date-select]").addEventListener("change", (event) => void attempt(() => loadDigest((event.target as HTMLSelectElement).value)));
$("[data-search]").addEventListener("input", applyFilters);
$("[data-person-filter]").addEventListener("change", applyFilters);
$("[data-insights]").addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("[data-topic-button]");
  if (!button) return;
  $<HTMLInputElement>("[data-search]").value = button.dataset.topicButton ?? "";
  applyFilters();
  $("[data-filter-bar]").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("[data-print]").addEventListener("click", () => window.print());

showConnected(false);
const restored = vault.restore();
if (restored) void attempt(() => connect(restored));
else setStatus("Private reader", "Connect a fine-grained PAT to load your daily brief", "idle");
