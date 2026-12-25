import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";

const site = JSON.parse(
  readFileSync(new URL("./config/site.json", import.meta.url), "utf8"),
);

export default defineConfig({
  site: site.url,
  base: site.base,
  output: "static",
  trailingSlash: "always",
  devToolbar: {
    enabled: false,
  },
});
