import { readFileSync } from "node:fs";
import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeKatex from "rehype-katex";
import rehypeSlug from "rehype-slug";
import remarkMath from "remark-math";

const site = JSON.parse(
  readFileSync(new URL("./config/site.json", import.meta.url), "utf8"),
);

function stripRawHtml(tree) {
  if (!tree || typeof tree !== "object" || !Array.isArray(tree.children)) {
    return;
  }
  tree.children = tree.children.filter((child) => child?.type !== "html");
  for (const child of tree.children) {
    stripRawHtml(child);
  }
}

function remarkStripRawHtml() {
  return (tree) => stripRawHtml(tree);
}

function prefixSitePath(value) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.startsWith(site.base)
  ) {
    return value;
  }

  return `${site.base}${value.slice(1)}`;
}

function rehypeSiteLinks() {
  const walk = (node) => {
    if (!node || typeof node !== "object") {
      return;
    }

    if (node.type === "element") {
      const properties = node.properties ?? {};
      if (node.tagName === "a" && typeof properties.href === "string") {
        properties.href = prefixSitePath(properties.href);
      }
      if (node.tagName === "img" && typeof properties.src === "string") {
        properties.src = prefixSitePath(properties.src);
        properties.loading = "lazy";
        properties.decoding = "async";
      }
    }

    if (Array.isArray(node.children)) {
      node.children.forEach(walk);
    }
  };

  return (tree) => walk(tree);
}

export default defineConfig({
  site: site.url,
  base: site.base,
  output: "static",
  trailingSlash: "always",
  markdown: {
    shikiConfig: {
      themes: {
        light: "github-light",
        dark: "github-dark",
      },
    },
    processor: unified({
      remarkPlugins: [remarkMath, remarkStripRawHtml],
      rehypePlugins: [
        rehypeSlug,
        [rehypeKatex, { throwOnError: false, strict: "ignore" }],
        [
          rehypeAutolinkHeadings,
          {
            behavior: "append",
            properties: {
              className: ["heading-anchor"],
              ariaLabel: "链接到本小节",
            },
            content: {
              type: "element",
              tagName: "span",
              properties: { ariaHidden: true },
              children: [{ type: "text", value: "#" }],
            },
          },
        ],
        rehypeSiteLinks,
      ],
    }),
  },
  devToolbar: {
    enabled: false,
  },
});
