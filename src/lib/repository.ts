import { parseDailyDigest, parseDigestIndex, type DailyDigest, type DigestIndex } from "./domain";

const TARGET = Object.freeze({ owner: "page-apps", name: "ai-kol-insights-data", branch: "main" });

interface GitHubFile {
  type: string;
  content?: string;
  encoding?: string;
}

function decodeBase64(value: string): string {
  const bytes = Uint8Array.from(atob(value.replace(/\n/g, "")), (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export class PrivateDigestRepository {
  readonly #token: string;
  constructor(token: string) { this.#token = token; }

  async #request(path: string): Promise<Response> {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${this.#token}`,
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
    });
    if (response.ok) return response;
    if (response.status === 401) throw new Error("GitHub did not accept this PAT. Check that it is active and copied in full.");
    if (response.status === 403 || response.status === 404) throw new Error(`This PAT needs Contents: read access to ${TARGET.owner}/${TARGET.name}.`);
    throw new Error(`GitHub returned ${response.status} while loading the private digest.`);
  }

  async verify(): Promise<string> {
    const [accountResponse] = await Promise.all([
      this.#request("/user"),
      this.#request(`/repos/${TARGET.owner}/${TARGET.name}`),
    ]);
    const account = await accountResponse.json() as { login?: unknown };
    if (typeof account.login !== "string" || !account.login) throw new Error("GitHub did not return an account for this PAT.");
    return account.login;
  }

  async #jsonFile(path: string): Promise<unknown> {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const response = await this.#request(`/repos/${TARGET.owner}/${TARGET.name}/contents/${encodedPath}?ref=${encodeURIComponent(TARGET.branch)}`);
    const file = await response.json() as GitHubFile;
    if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string") throw new Error(`The private repository path ${path} is not a readable file.`);
    try { return JSON.parse(decodeBase64(file.content)); }
    catch { throw new Error(`The private repository path ${path} does not contain valid JSON.`); }
  }

  async index(): Promise<DigestIndex> { return parseDigestIndex(await this.#jsonFile("data/index.json")); }
  async digest(path: string): Promise<DailyDigest> {
    if (!/^data\/digests\/\d{4}-\d{2}-\d{2}\.json$/.test(path)) throw new Error("The digest index requested an unsafe repository path.");
    return parseDailyDigest(await this.#jsonFile(path));
  }
}
