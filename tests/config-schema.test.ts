import assert from "node:assert/strict";
import test from "node:test";
import { homepageSchema, siteSchema, themeSchema } from "../src/lib/schemas.ts";

const validSite = {
  name: "Onion Blog",
  wordmark: "onion.blog",
  description: "个人技术博客与开发者作品集。",
  url: "https://lswzx.github.io",
  base: "/onion-blog/",
  language: "zh-CN",
  startYear: 2026,
  repository: "https://github.com/LSwzx/onion-blog",
};

test("site schema accepts root and single-segment base paths", () => {
  assert.equal(siteSchema.safeParse(validSite).success, true);
  assert.equal(siteSchema.safeParse({ ...validSite, base: "/" }).success, true);
  assert.equal(
    siteSchema.safeParse({ ...validSite, url: "http://127.0.0.1:4321" }).success,
    true,
  );
});

test("site schema rejects malformed deployment paths and URLs", () => {
  for (const base of ["onion-blog/", "/onion-blog", "//", "/bad path/", "/a//b/"]) {
    assert.equal(
      siteSchema.safeParse({ ...validSite, base }).success,
      false,
      `base ${JSON.stringify(base)} should be rejected`,
    );
  }

  assert.equal(
    siteSchema.safeParse({ ...validSite, url: "not-a-url" }).success,
    false,
  );
});

test("homepage schema requires a well-formed action and principle indexes", () => {
  const validHomepage = {
    eyebrow: "DEVELOPER NOTES / 个人站点",
    title: "把想法写成",
    titleAccent: "可以回看的东西。",
    description: "一段简介。",
    primaryAction: { label: "了解本站", href: "/about/" },
    secondaryAction: { label: "GitHub", href: "https://github.com/LSwzx", external: true },
    principles: [{ index: "01", title: "静态优先", description: "构建时生成。" }],
  };

  assert.equal(homepageSchema.safeParse(validHomepage).success, true);
  assert.equal(
    homepageSchema.safeParse({
      ...validHomepage,
      principles: [{ ...validHomepage.principles[0], index: "1" }],
    }).success,
    false,
  );
  assert.equal(
    homepageSchema.safeParse({
      ...validHomepage,
      primaryAction: { label: "broken", href: "javascript:alert(1)" },
    }).success,
    false,
  );
});

test("theme schema accepts only the supported modes", () => {
  assert.equal(themeSchema.safeParse({ defaultMode: "system", decorativeEffects: true }).success, true);
  assert.equal(themeSchema.safeParse({ defaultMode: "light", decorativeEffects: false }).success, true);
  assert.equal(themeSchema.safeParse({ defaultMode: "auto", decorativeEffects: true }).success, false);
});
