import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchExcerpt,
  getHighlightTerms,
  splitHighlightSegments,
  tokenizeForSearch,
} from "../src/lib/search-core.ts";

test("search tokenization handles mixed Chinese and Latin text", () => {
  const tokens = tokenizeForSearch("静态站点，Astro Workers！");

  assert.ok(tokens.includes("静态"));
  assert.ok(tokens.includes("态站"));
  assert.ok(tokens.includes("站点"));
  assert.ok(tokens.includes("站"));
  assert.ok(tokens.includes("astro"));
  assert.ok(tokens.includes("workers"));
  assert.ok(tokens.includes("静"));
  assert.ok(!tokens.includes("，"));
});

test("query and indexed Chinese text share the same bigram tokens", () => {
  const documentTokens = tokenizeForSearch("这个静态站点的主题系统");
  const queryTokens = tokenizeForSearch("站点");
  const themeTokens = tokenizeForSearch("主题系统");

  assert.ok(queryTokens.some((token) => documentTokens.includes(token)));
  assert.ok(themeTokens.includes("主题"));
  assert.ok(themeTokens.includes("系统"));
});

test("highlight terms prefer multi-character tokens but keep a single-character fallback", () => {
  assert.deepEqual(getHighlightTerms("站点").sort(), ["站点"]);
  assert.ok(getHighlightTerms("Cloudflare Workers").includes("cloudflare"));
  assert.ok(getHighlightTerms("工作").includes("工作"));
  assert.ok(getHighlightTerms("的").includes("的"));
});

test("highlighting merges overlapping Chinese bigrams into one mark", () => {
  const segments = splitHighlightSegments("静态站点搭建", getHighlightTerms("静态站点"));

  assert.deepEqual(segments, [
    { text: "静态站点", match: true },
    { text: "搭建", match: false },
  ]);
});

test("highlighting is case-insensitive and leaves unmatched text intact", () => {
  const segments = splitHighlightSegments("Astro and ASTRO docs", ["astro"]);

  assert.equal(segments.map((segment) => segment.text).join(""), "Astro and ASTRO docs");
  assert.deepEqual(
    segments.filter((segment) => segment.match).map((segment) => segment.text),
    ["Astro", "ASTRO"],
  );
});

test("excerpts come from the matching body text, or fall back to the summary", () => {
  const record = {
    id: "post:sample",
    type: "post",
    typeLabel: "文章",
    title: "标题",
    summary: "一段摘要",
    body: `${"前文".repeat(100)}这里讲解中文搜索${"后文".repeat(100)}`,
    keywords: [],
    url: "/posts/sample/",
  };

  const excerpt = buildSearchExcerpt(record, ["中文"]);
  assert.match(excerpt, /中文搜索/);
  assert.ok(excerpt.startsWith("…"));
  assert.ok(excerpt.endsWith("…"));
  assert.equal(
    buildSearchExcerpt({ ...record, body: "没有命中的正文" }, ["完全不存在"]),
    "一段摘要",
  );
});
