import { defineConfig } from "astro/config";

const [owner = "page-apps", repository = "ai-kol-insights"] = (
  process.env.GITHUB_REPOSITORY ?? "page-apps/ai-kol-insights"
).split("/");
const isOwnerSite = repository === `${owner}.github.io`;

export default defineConfig({
  site: `https://${owner}.github.io`,
  base: process.env.GITHUB_ACTIONS === "true" && !isOwnerSite ? `/${repository}` : "/",
  output: "static",
  build: { format: "directory" },
});
