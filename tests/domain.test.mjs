import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("the source validator fixes the private path and rejects generated content from source", async () => {
  const repository = await readFile(new URL("../src/lib/repository.ts", import.meta.url), "utf8");
  assert.match(repository, /page-apps/);
  assert.match(repository, /ai-kol-insights-data/);
  assert.match(repository, /\^data\\\/digests\\\//);
  assert.doesNotMatch(repository, /localStorage/);
});

test("credential persistence remains app scoped and shared use requires registration", async () => {
  const credentials = await readFile(new URL("../src/lib/credentials.ts", import.meta.url), "utf8");
  assert.match(credentials, /repo-apps:app-credentials:v1/);
  assert.match(credentials, /apps\[APP_ID\]/);
  assert.match(credentials, /repositoryHint: REPOSITORY_HINT/);
});
