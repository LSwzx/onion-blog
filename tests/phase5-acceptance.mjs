import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4321/onion-blog/";
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const distDir = path.join(projectRoot, "dist");
const screenshotsDir = path.join(projectRoot, "docs", "assets", "phase-05");
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const pageUrl = (route = "") => new URL(route, baseURL).href;

async function walkFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath)));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

async function assertNoHorizontalOverflow(page, label) {
  const result = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const offscreen = [];

    for (const element of document.querySelectorAll("a, button, summary, input")) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        continue;
      }
      if (rect.left < -1 || rect.right > viewportWidth + 1) {
        offscreen.push({
          element: element.tagName,
          text: element.textContent?.trim().slice(0, 40),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        });
      }
    }

    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      offscreen: offscreen.slice(0, 5),
      buttons: [...document.querySelectorAll(".button")]
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            text: element.textContent?.trim(),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          };
        })
        .filter((button) => button.width > 0 && button.height > 0),
    };
  });

  assert.ok(
    result.documentWidth <= result.viewportWidth + 1,
    `${label}: document scrollWidth ${result.documentWidth} exceeds viewport ${result.viewportWidth}`,
  );
  assert.ok(
    result.bodyWidth <= result.viewportWidth + 1,
    `${label}: body scrollWidth ${result.bodyWidth} exceeds viewport ${result.viewportWidth}`,
  );
  assert.deepEqual(result.offscreen, [], `${label}: interactive elements extend beyond viewport`);
  for (const button of result.buttons) {
    assert.ok(button.height >= 44, `${label}: button "${button.text}" is ${button.height}px high`);
  }
}

async function waitForSearchSummary(page, fragment) {
  await page.waitForFunction(
    (text) => document.querySelector("[data-search-summary]")?.textContent?.includes(text) ?? false,
    fragment,
  );
}

async function waitForResultTypes(page, allowedType = "all") {
  await page.waitForFunction(
    (type) => {
      const results = [...document.querySelectorAll(".search-result")];
      return (
        results.length > 0 &&
        (type === "all" || results.every((item) => item.dataset.contentType === type))
      );
    },
    allowedType,
  );
}

async function waitForNoResults(page) {
  await page.waitForFunction(() => {
    const empty = document.querySelector("[data-search-empty]");
    return empty instanceof HTMLElement && !empty.hidden;
  });
}

async function waitForLoadedImages(page) {
  await page.waitForFunction(() =>
    [...document.images].every((image) => image.complete && image.naturalWidth > 0),
  );
}

try {
  const response = await fetch(baseURL);
  assert.ok(
    response.ok,
    `Preview server is not reachable at ${baseURL}. Run "pnpm build" and "pnpm preview" first.`,
  );
} catch (error) {
  if (error instanceof Error && error.message.includes("Preview server is not reachable")) {
    throw error;
  }
  throw new Error(
    `Cannot reach ${baseURL}. Start the preview server first: pnpm build && pnpm preview --port 4321`,
    { cause: error },
  );
}

// Build-output checks: published-only index, no draft bytes, complete module coverage.
const indexRecords = JSON.parse(await readFile(path.join(distDir, "search-index.json"), "utf8"));
assert.equal(indexRecords.length, 14);
assert.deepEqual(
  Object.fromEntries(
    ["post", "project", "friend", "navigation"].map((type) => [
      type,
      indexRecords.filter((record) => record.type === type).length,
    ]),
  ),
  { post: 3, project: 2, friend: 4, navigation: 5 },
);
assert.equal(indexRecords.some((record) => record.id === "post:draft-roadmap"), false);
assert.equal(indexRecords.some((record) => record.title.includes("草稿")), false);
assert.equal(existsSync(path.join(distDir, "posts", "draft-roadmap")), false);
assert.equal(existsSync(path.join(distDir, "projects", "sample-project")), false);

for (const file of await walkFiles(distDir)) {
  const bytes = await readFile(file);
  assert.equal(
    bytes.includes(Buffer.from("DRAFT_ONLY_SENTINEL_7f3c")),
    false,
    `Draft sentinel leaked into ${path.relative(distDir, file)}`,
  );
}

await mkdir(screenshotsDir, { recursive: true });

let browser;
try {
  browser = await chromium.launch({ channel: browserChannel, headless: true });
} catch (error) {
  throw new Error(
    `Cannot launch browser channel "${browserChannel}". Set PLAYWRIGHT_CHANNEL to an installed Chrome/Edge channel.`,
    { cause: error },
  );
}

const issues = [];

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "dark",
    reducedMotion: "no-preference",
    locale: "zh-CN",
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "http://127.0.0.1:4321",
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => issues.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      issues.push(`console: ${message.text()}`);
    }
  });
  page.on("requestfailed", (request) => {
    issues.push(
      `requestfailed: ${request.url()} — ${request.failure()?.errorText ?? "unknown error"}`,
    );
  });

  // 1. Homepage exposes the module registry navigation in the agreed order.
  await page.goto(pageUrl(), { waitUntil: "networkidle" });
  assert.deepEqual(
    (await page.locator(".site-nav__link").allTextContents()).map((text) => text.trim()),
    ["首页", "文章", "项目", "友链", "导航", "关于"],
  );
  await page.locator(".site-nav__link", { hasText: "文章" }).click();
  await page.waitForURL(pageUrl("posts/"));
  console.log("PASS  module registry drives header navigation to 文章");

  // 2. Posts list: 3 published items, optional covers, no drafts.
  assert.equal(await page.locator("h1").count(), 1);
  assert.match(await page.locator("h1").innerText(), /把过程写下来/);
  assert.equal(await page.locator("[data-post-row]").count(), 3);
  assert.equal(await page.locator(".post-row--with-cover").count(), 2);
  assert.equal(await page.getByText("DRAFT_ONLY_SENTINEL_7f3c").count(), 0);
  assert.equal(await page.getByText("草稿：下一步要做什么").count(), 0);
  console.log("PASS  posts list shows 3 published posts, optional covers, and no draft");

  // 3. Category and tag filters intersect, sync to the URL, and handle no results.
  const waitRows = (count) =>
    page.waitForFunction(
      (expected) =>
        document.querySelectorAll("[data-post-row]:not([hidden])").length === expected,
      count,
    );

  await page.locator('[data-filter="category"][data-value="前端"]').click();
  await waitRows(1);
  assert.match(await page.locator("[data-post-row]:not([hidden]) .post-row__title").innerText(), /主题系统/);
  assert.equal(new URL(page.url()).searchParams.get("category"), "前端");
  assert.match(await page.locator("[data-archive-status]").innerText(), /显示 1 \/ 3 篇文章/);

  await page.locator('[data-filter="tag"][data-value="可访问性"]').click();
  await waitRows(1);
  assert.equal(new URL(page.url()).searchParams.get("tag"), "可访问性");

  await page.locator('[data-filter="category"][data-value=""]').click();
  await waitRows(1);
  await page.locator('[data-filter="category"][data-value="前端"]').click();
  await waitRows(1);
  await page.locator('[data-filter="tag"][data-value="搜索"]').click();
  await waitRows(0);
  assert.equal(await page.locator("[data-archive-empty]").isVisible(), true);
  assert.match(await page.locator("[data-archive-status]").innerText(), /没有匹配的文章/);
  assert.equal(await page.locator('[data-filter="category"][data-value="前端"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('[data-filter="tag"][data-value="搜索"]').getAttribute("aria-pressed"), "true");

  await page.locator("[data-archive-clear]").click();
  await waitRows(3);
  assert.equal(new URL(page.url()).searchParams.has("category"), false);
  assert.equal(new URL(page.url()).searchParams.has("tag"), false);

  await page.goto(pageUrl("posts/?category=" + encodeURIComponent("工程实践")), {
    waitUntil: "networkidle",
  });
  await waitRows(1);
  assert.match(await page.locator("[data-post-row]:not([hidden]) .post-row__title").innerText(), /Markdown/);
  assert.equal(
    await page.locator('[data-filter="category"][data-value="工程实践"]').getAttribute("aria-pressed"),
    "true",
  );
  await page.goto(pageUrl("posts/"), { waitUntil: "networkidle" });
  await page.screenshot({
    path: path.join(screenshotsDir, "posts-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  console.log("PASS  category × tag filtering, URL state, empty state, and clear/reset work");

  // 4. Article detail: Markdown, rendered TOC/heading anchors, pager, copy, and progress.
  await page.goto(pageUrl("posts/theme-system-notes/"), { waitUntil: "networkidle" });
  assert.equal(await page.locator("h1").count(), 1);
  assert.match(await page.locator("h1").innerText(), /静态博客的主题系统/);
  assert.equal(await page.locator(".post__cover").count(), 0);
  assert.match(await page.locator(".post__reading").innerText(), /约 \d+ 分钟阅读/);
  const tocLinks = page.locator("[data-toc-link]");
  assert.ok((await tocLinks.count()) >= 5);
  const firstTocHref = await tocLinks.first().getAttribute("href");
  assert.match(firstTocHref ?? "", /^#/);
  assert.equal(
    await page.locator(`${firstTocHref}`).count(),
    1,
    "TOC target heading should exist",
  );
  assert.ok((await page.locator(".prose .heading-anchor").count()) >= 4);
  const anchorHref = await page.locator(".prose .heading-anchor").first().getAttribute("href");
  assert.match(anchorHref ?? "", /^#/);
  assert.equal(await page.locator(`${anchorHref}`).count(), 1);
  assert.equal(await page.locator(".prose pre").count(), 2);
  assert.ok((await page.locator(".heading-anchor").first().getAttribute("aria-label"))?.includes("链接"));

  const newerHref = await page.locator(".post-pager--prev").getAttribute("href");
  const olderHref = await page.locator(".post-pager--next").getAttribute("href");
  assert.equal(newerHref, "/onion-blog/posts/building-onion-blog/");
  assert.equal(olderHref, "/onion-blog/posts/markdown-reading-notes/");

  const copyButton = page.locator(".code-copy").first();
  await copyButton.click();
  await page.waitForFunction(
    () => document.querySelector(".code-copy")?.textContent === "已复制",
  );
  const copiedText = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copiedText, /localStorage\.getItem/);

  const progressBefore = await page
    .locator("[data-reading-progress]")
    .evaluate((element) => element.style.transform);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(180);
  const progressAfter = await page.locator("[data-reading-progress]").evaluate((element) => {
    const match = /scaleX\(([\d.]+)\)/.exec(element.style.transform);
    return match ? Number(match[1]) : 0;
  });
  assert.ok(progressAfter > 0.9, `reading progress at bottom was ${progressAfter}`);
  assert.notEqual(progressBefore, "scaleX(1.0000)");
  assert.equal(await page.locator("[data-toc-link][aria-current='location']").count(), 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  console.log("PASS  article detail renders TOC/anchors/pager; copy, progress and scroll-spy work");

  // 5. Another article: image lightbox, focus restore, oldest-post pager boundary.
  await page.goto(pageUrl("posts/markdown-reading-notes/"), { waitUntil: "networkidle" });
  await page.screenshot({
    path: path.join(screenshotsDir, "post-detail-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  assert.equal(await page.locator(".post-pager--prev").count(), 1);
  assert.match(await page.locator(".post-pager--next").innerText(), /已经是最新一篇/);
  const contentImage = page.locator(".prose img").first();
  await contentImage.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const image = document.querySelector(".prose img");
    return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
  });
  assert.equal(await contentImage.getAttribute("role"), "button");
  assert.equal(await contentImage.getAttribute("tabindex"), "0");
  const imageAlt = await contentImage.getAttribute("alt");
  assert.ok(imageAlt && imageAlt.includes("流程"));
  await contentImage.click();
  await page.waitForFunction(() => document.querySelector("[data-lightbox]")?.hasAttribute("open"));
  assert.match(await page.locator("[data-lightbox-image]").getAttribute("src"), /content-pipeline\.svg/);
  assert.equal(await page.locator("[data-lightbox-caption]").innerText(), imageAlt);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("[data-lightbox]")?.hasAttribute("open"));
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains("zoomable") ?? false),
    true,
  );
  console.log("PASS  image lightbox opens, Escape closes it, and focus returns to the image");

  // 6. Projects: image cards, featured marker, links, detail route and legacy absence.
  await page.goto(pageUrl("projects/"), { waitUntil: "networkidle" });
  const projectCards = page.locator(".project-card");
  assert.equal(await projectCards.count(), 2);
  assert.match(await projectCards.first().innerText(), /Onion Blog/);
  assert.equal(await projectCards.first().locator(".project-card__featured").innerText(), "精选");
  assert.equal(await projectCards.nth(1).locator(".sample-badge").innerText(), "示例占位");
  assert.equal(await projectCards.nth(0).locator(".project-link--detail").count(), 1);
  assert.equal(await projectCards.nth(1).locator(".project-link--detail").count(), 0);
  const githubLink = projectCards.first().locator('a[href="https://github.com/LSwzx/onion-blog"]');
  assert.equal(await githubLink.count(), 1);
  assert.equal(await githubLink.getAttribute("target"), "_blank");
  assert.match(await githubLink.getAttribute("rel"), /noopener/);
  await waitForLoadedImages(page);
  await page.screenshot({
    path: path.join(screenshotsDir, "projects-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  await projectCards.first().locator(".project-link--detail").click();
  await page.waitForURL(pageUrl("projects/onion-blog/"));
  assert.equal(await page.locator("h1").count(), 1);
  assert.match(await page.locator("h1").innerText(), /Onion Blog/);
  assert.ok((await page.locator(".prose h2").count()) >= 3);
  assert.ok((await page.locator(".project-spec .tag").count()) >= 3);
  await waitForLoadedImages(page);
  console.log("PASS  project cards, featured marker, links, and Markdown detail route work");

  // 7. Friends: group/item ordering, logo/favicon/initial fallback, broken-image fallback.
  await page.goto(pageUrl("friends/"), { waitUntil: "networkidle" });
  assert.deepEqual(
    (await page.locator(".friend-group__title h2").allTextContents()).map((text) => text.trim()),
    ["示例分组 · 工程", "示例分组 · 设计"],
  );
  assert.equal(await page.locator(".friend-card").count(), 4);
  assert.equal(await page.locator("#friend-example-astro img").getAttribute("src"), "/onion-blog/images/friends/logo-a.svg");
  assert.equal(await page.locator("#friend-example-design img").getAttribute("src"), "/onion-blog/images/friends/favicon-c.svg");
  assert.equal(await page.locator("#friend-example-fallback img").count(), 0);
  assert.equal(await page.locator("#friend-example-fallback .logo-frame__fallback").innerText(), "示");
  assert.equal(await page.locator(".friend-card").first().getAttribute("target"), "_blank");
  await waitForLoadedImages(page);
  await page.screenshot({
    path: path.join(screenshotsDir, "friends-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });

  const fallbackPage = await context.newPage();
  await fallbackPage.route("**/images/friends/logo-a.svg", (route) => route.abort());
  await fallbackPage.goto(pageUrl("friends/"), { waitUntil: "domcontentloaded" });
  await fallbackPage.waitForFunction(() =>
    document.querySelector("#friend-example-astro .logo-frame__image")?.classList.contains("is-broken"),
  );
  assert.equal(
    await fallbackPage.locator("#friend-example-astro .logo-frame").evaluate((element) =>
      element.classList.contains("is-fallback"),
    ),
    true,
  );
  assert.equal(await fallbackPage.locator("#friend-example-astro .logo-frame__fallback").innerText(), "示");
  await fallbackPage.close();
  console.log("PASS  friends groups/items sort correctly; logo, favicon, initial and broken-image fallback work");

  // 8. Navigation: category/item order, local icons, initial fallback, external links.
  await page.goto(pageUrl("navigation/"), { waitUntil: "networkidle" });
  assert.deepEqual(
    (await page.locator(".nav-group__title h2").allTextContents()).map((text) => text.trim()),
    ["开发文档", "平台与工具"],
  );
  assert.deepEqual(
    (await page.locator(".nav-card__name").allTextContents()).map((text) => text.trim()),
    ["Astro Docs", "MDN Web Docs", "TypeScript Handbook", "GitHub Docs", "Cloudflare Workers Docs"],
  );
  assert.equal(await page.locator(".nav-card").count(), 5);
  assert.equal(await page.locator(".nav-card img").count(), 3);
  assert.equal(await page.locator("#nav-mdn .logo-frame__fallback").innerText(), "M");
  assert.equal(await page.locator("#nav-github-docs .logo-frame__fallback").innerText(), "G");
  assert.equal(
    await page.locator('#nav-astro-docs').getAttribute("href"),
    "https://docs.astro.build/",
  );
  await waitForLoadedImages(page);
  await page.screenshot({
    path: path.join(screenshotsDir, "navigation-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  console.log("PASS  navigation categories/items sort correctly with local icons and initial fallbacks");

  // 9. Global Ctrl+K opens the search page with focus in the input.
  await page.keyboard.press("Control+K");
  await page.waitForURL((url) => url.pathname.endsWith("/search/"));
  await page.waitForFunction(() => document.activeElement?.hasAttribute("data-search-input"));
  console.log("PASS  Ctrl+K opens search and focuses the input");

  const input = page.locator("[data-search-input]");
  const results = page.locator(".search-result");

  // 10. Chinese query, body match, highlight, and live updating results.
  await input.fill("主题系统");
  await waitForSearchSummary(page, "主题系统");
  await waitForResultTypes(page, "all");
  assert.ok((await page.locator(".search-result__link", { hasText: "静态博客的主题系统" }).count()) >= 1);
  assert.ok((await page.locator(".search-result mark").count()) >= 1);
  const markTexts = (await page.locator(".search-result mark").allTextContents()).join("");
  assert.ok(markTexts.includes("主题") || markTexts.includes("系统"));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(screenshotsDir, "search-results-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  console.log("PASS  Chinese full-text search updates live with highlighted results");

  await input.fill("中文搜索");
  await waitForSearchSummary(page, "中文搜索");
  await waitForResultTypes(page, "all");
  assert.ok((await page.locator(".search-result__link", { hasText: "Markdown" }).count()) >= 1);
  await input.fill("可访问性");
  await waitForSearchSummary(page, "可访问性");
  await waitForResultTypes(page, "all");
  assert.ok((await page.locator(".search-result__link", { hasText: "主题系统" }).count()) >= 1);
  console.log("PASS  body full-text and tag queries find the expected articles");

  // 11. Cross-type search and filtering.
  await input.fill("Onion");
  await waitForSearchSummary(page, "Onion");
  await waitForResultTypes(page, "all");
  const mixedTypes = new Set(await results.evaluateAll((items) => items.map((item) => item.dataset.contentType)));
  assert.ok(mixedTypes.size >= 2, `expected mixed result types, got ${[...mixedTypes]}`);
  await page.locator('[data-search-type="project"]').click();
  await waitForResultTypes(page, "project");
  assert.ok((await page.locator(".search-result__link", { hasText: "Onion Blog" }).count()) >= 1);
  await page.locator('[data-search-type="post"]').click();
  await waitForResultTypes(page, "post");
  assert.equal(await page.locator(".search-result[data-content-type='project']").count(), 0);
  await page.locator('[data-search-type="all"]').click();
  await waitForResultTypes(page, "all");

  await input.fill("Cloudflare");
  await waitForSearchSummary(page, "Cloudflare");
  await waitForResultTypes(page, "all");
  assert.ok((await page.locator(".search-result[data-content-type='navigation']").count()) >= 1);
  assert.match(
    await page.locator(".search-result[data-content-type='navigation'] .search-result__link").first().getAttribute("href"),
    /\/navigation\/#nav-cloudflare-workers$/,
  );
  await input.fill("示例友链");
  await waitForSearchSummary(page, "示例友链");
  await waitForResultTypes(page, "all");
  assert.ok((await results.count()) >= 4);
  assert.equal(await page.locator(".search-result[data-content-type='friend']").count(), 4);
  console.log("PASS  projects, friends and navigation join the same index and type filters");

  // 12. URL state survives a reload; drafts never appear; no-result state works.
  await input.fill("MiniSearch");
  await waitForSearchSummary(page, "MiniSearch");
  await waitForResultTypes(page, "all");
  await page.locator('[data-search-type="project"]').click();
  await waitForResultTypes(page, "project");
  let searchUrl = new URL(page.url());
  assert.equal(searchUrl.searchParams.get("q"), "MiniSearch");
  assert.equal(searchUrl.searchParams.get("type"), "project");
  await page.reload({ waitUntil: "networkidle" });
  await waitForSearchSummary(page, "MiniSearch");
  await waitForResultTypes(page, "project");
  assert.equal(await page.locator("[data-search-input]").inputValue(), "MiniSearch");
  assert.equal(await page.locator('[data-search-type="project"]').getAttribute("aria-pressed"), "true");

  await page.locator("[data-search-clear]").click();
  await page.waitForFunction(() =>
    (document.querySelector("[data-search-summary]")?.textContent ?? "").startsWith("输入关键词"),
  );
  assert.equal(await page.locator("[data-search-input]").inputValue(), "");
  assert.equal(await page.locator("[data-search-results]").isVisible(), false);
  assert.equal(await page.locator("[data-search-empty]").isVisible(), false);
  searchUrl = new URL(page.url());
  assert.equal(searchUrl.searchParams.has("q"), false);
  assert.equal(searchUrl.searchParams.get("type"), "project");
  assert.equal(await page.locator('[data-search-type="project"]').getAttribute("aria-pressed"), "true");
  await page.locator('[data-search-type="all"]').click();
  await page.waitForFunction(
    () =>
      document.querySelector('[data-search-type="all"]')?.getAttribute("aria-pressed") === "true" &&
      !new URL(window.location.href).searchParams.has("type"),
  );
  searchUrl = new URL(page.url());
  assert.equal(searchUrl.searchParams.has("q"), false);
  assert.equal(searchUrl.searchParams.has("type"), false);

  await page.locator("[data-search-input]").fill("DRAFT_ONLY_SENTINEL_7f3c");
  await waitForNoResults(page);
  assert.match(await page.locator("[data-search-summary]").innerText(), /没有找到/);
  assert.equal(await page.locator(".search-result").count(), 0);
  await page.locator("[data-search-input]").fill("zzzz-no-such-anything");
  await waitForNoResults(page);
  assert.equal(await page.locator("[data-search-results]").isVisible(), false);
  console.log("PASS  search URL state, clear, draft exclusion and no-result feedback work");

  // 13. A result links to the real detail page.
  await page.locator("[data-search-input]").fill("MiniSearch");
  await waitForSearchSummary(page, "MiniSearch");
  await waitForResultTypes(page, "all");
  await page.locator(".search-result__link", { hasText: "Onion Blog" }).first().click();
  await page.waitForURL(pageUrl("projects/onion-blog/"));
  assert.match(await page.locator("h1").innerText(), /Onion Blog/);
  console.log("PASS  a search result navigates to its real detail page");

  // 14. Responsive pass for every public module page; 320–1440 px, no sideways scroll.
  const moduleRoutes = [
    "posts/",
    "posts/theme-system-notes/",
    "posts/markdown-reading-notes/",
    "projects/",
    "projects/onion-blog/",
    "friends/",
    "navigation/",
  ];
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of moduleRoutes) {
      await page.goto(pageUrl(route), { waitUntil: "networkidle" });
      assert.equal(await page.locator("h1").count(), 1, `${width}px /${route}: one h1`);
      await assertNoHorizontalOverflow(page, `${width}px /${route}`);
    }
    await page.goto(pageUrl("search/?q=" + encodeURIComponent("主题") + "&type=post"), {
      waitUntil: "networkidle",
    });
    await page.waitForFunction(
      () => document.querySelectorAll(".search-result").length > 0,
    );
    await assertNoHorizontalOverflow(page, `${width}px /search-results`);
  }
  console.log("PASS  all public module pages fit 320–1440 px without overflow or off-screen controls");

  assert.deepEqual(issues, [], `Browser reported errors:\n${issues.join("\n")}`);
  console.log("PASS  no console errors, page errors, or failed requests");
  console.log(`\nPhase 5 browser acceptance passed at ${baseURL}`);
} finally {
  await browser.close();
}
