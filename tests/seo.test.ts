import assert from "node:assert/strict";
import test from "node:test";
import {
  giscusScriptAttributes,
  getGiscusSettings,
  type GiscusConfigLike,
} from "../src/lib/comments.ts";
import { commentsSchema } from "../src/lib/schemas.ts";
import {
  blogPostingJsonLd,
  breadcrumbJsonLd,
  isoDateTime,
  projectJsonLd,
  serializeJsonLd,
  socialImageFor,
  websiteJsonLd,
} from "../src/lib/seo.ts";
import { escapeXml, renderSitemapXml } from "../src/lib/sitemap.ts";

const giscusBase: GiscusConfigLike = {
  enabled: false,
  repo: "LSwzx/onion-blog",
  repoId: "R_kgDOWdWfBQ",
  category: "Announcements",
  categoryId: "DIC_kwDOWdWfBc4DOVgz",
  mapping: "pathname",
  strict: "0",
  reactionsEnabled: "1",
  emitMetadata: "0",
  inputPosition: "top",
  theme: "preferred_color_scheme",
  lang: "zh-CN",
};

test("comments config requires complete Giscus identifiers only when enabled", () => {
  const configBase = { ...giscusBase, provider: "giscus" as const };
  assert.equal(commentsSchema.safeParse(configBase).success, true);
  assert.equal(
    commentsSchema.safeParse({ ...configBase, enabled: true }).success,
    true,
  );
  const missingIds = commentsSchema.safeParse({
    ...configBase,
    enabled: true,
    repoId: "",
    categoryId: "",
  });
  assert.equal(missingIds.success, false);
  if (!missingIds.success) {
    assert.deepEqual(
      missingIds.error.issues.map((issue) => issue.path.join(".")).sort(),
      ["categoryId", "repoId"],
    );
  }
  assert.equal(
    commentsSchema.safeParse({ ...configBase, enabled: true, repo: "not-a-repo" }).success,
    false,
  );
});

test("Giscus helper stays off until enabled and complete", () => {
  assert.equal(getGiscusSettings(giscusBase), null);
  assert.equal(
    getGiscusSettings({ ...giscusBase, enabled: true, repoId: "   " }),
    null,
  );
  const settings = getGiscusSettings({ ...giscusBase, enabled: true });
  assert.ok(settings);
  assert.equal(settings.repoId, "R_kgDOWdWfBQ");
  assert.equal(settings.categoryId, "DIC_kwDOWdWfBc4DOVgz");
  assert.equal("enabled" in settings, false);

  const attributes = giscusScriptAttributes(settings);
  assert.equal(attributes["data-repo"], "LSwzx/onion-blog");
  assert.equal(attributes["data-repo-id"], "R_kgDOWdWfBQ");
  assert.equal(attributes["data-category"], "Announcements");
  assert.equal(attributes["data-category-id"], "DIC_kwDOWdWfBc4DOVgz");
  assert.equal(attributes["data-mapping"], "pathname");
  assert.equal(attributes["data-loading"], "lazy");
  assert.equal(attributes["src"], undefined);
});

test("sitemap XML is well-formed, escaped and only includes supplied public URLs", () => {
  const xml = renderSitemapXml([
    { loc: "https://example.test/onion-blog/", lastmod: "2026-12-25" },
    { loc: "https://example.test/onion-blog/?a=1&b=two" },
  ]);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset /);
  assert.match(xml, /<loc>https:\/\/example\.test\/onion-blog\/<\/loc>/);
  assert.match(xml, /<lastmod>2026-12-25<\/lastmod>/);
  assert.match(xml, /a=1&amp;b=two/);
  assert.equal(xml.includes("DRAFT_ONLY_SENTINEL"), false);
  assert.equal((xml.match(/<url>/g) ?? []).length, 2);
  assert.equal(escapeXml(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&apos;");
});

test("JSON-LD serialization cannot close the inline script element", () => {
  const serialized = serializeJsonLd({
    headline: "</script><script>alert(1)</script>",
    line: "a\u2028b\u2029c",
  });
  assert.equal(serialized.includes("</script>"), false);
  assert.equal(serialized.includes("\u2028"), false);
  assert.deepEqual(JSON.parse(serialized), {
    headline: "</script><script>alert(1)</script>",
    line: "a\u2028b\u2029c",
  });
});

test("social image falls back to the raster default for SVG covers", () => {
  const fallback = socialImageFor("/images/posts/cover-foundation.svg", "封面");
  assert.equal(fallback.url, "https://lswzx.github.io/onion-blog/images/og-default.png");
  assert.equal(fallback.width, 1200);
  assert.equal(fallback.height, 630);
  assert.equal(fallback.alt, "Onion Blog：个人技术博客与开发者作品集");

  const raster = socialImageFor("/uploads/2026/12/photo.webp", "项目截图");
  assert.equal(raster.url, "https://lswzx.github.io/onion-blog/uploads/2026/12/photo.webp");
  assert.equal(raster.alt, "项目截图");
  assert.equal(raster.width, undefined);
});

test("structured data uses absolute project-site URLs and modified dates", () => {
  const website = websiteJsonLd();
  assert.equal(website.url, "https://lswzx.github.io/onion-blog/");
  assert.equal(website.inLanguage, "zh-CN");

  const posting = blogPostingJsonLd({
    id: "sample",
    title: "标题",
    description: "描述",
    date: "2026-12-16",
    updated: "2026-12-25",
    category: "测试",
    tags: ["A", "B"],
    cover: "/images/posts/cover-foundation.svg",
  });
  assert.equal(posting["@type"], "BlogPosting");
  assert.equal(posting.datePublished, "2026-12-16");
  assert.equal(posting.dateModified, "2026-12-25");
  assert.equal(posting.url, "https://lswzx.github.io/onion-blog/posts/sample/");
  assert.deepEqual(posting.keywords, ["A", "B"]);
  assert.deepEqual(posting.image, [
    "https://lswzx.github.io/onion-blog/images/og-default.png",
  ]);

  const project = projectJsonLd({
    id: "sample-project",
    name: "项目",
    description: "描述",
    techStack: ["Astro"],
    github: "https://github.com/LSwzx/onion-blog",
    demo: "https://example.test/",
    cover: "/images/projects/sample-project.svg",
  });
  assert.equal(project["@type"], "CreativeWork");
  assert.deepEqual(project.sameAs, [
    "https://github.com/LSwzx/onion-blog",
    "https://example.test/",
  ]);

  const crumbs = breadcrumbJsonLd([
    { name: "首页", path: "/" },
    { name: "文章", path: "/posts/" },
  ]);
  assert.equal(crumbs["@type"], "BreadcrumbList");
  assert.equal(isoDateTime("2026-12-25"), "2026-12-25T00:00:00.000Z");
});
