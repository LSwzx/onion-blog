import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distDir = path.join(repoRoot, "dist");
const evidenceDir = path.join(repoRoot, "docs", "assets", "phase-08");
const commentsPath = path.join(repoRoot, "config", "comments.json");
const basePath = "/onion-blog/";
const expectedOrigin = "https://lswzx.github.io";
const expectedBase = `${expectedOrigin}${basePath}`;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const publishedIds = [
  "building-onion-blog",
  "theme-system-notes",
  "markdown-reading-notes",
  "cxx-merge-sort",
  "cxx-bigint-template",
  "cpp-stl-containers",
  "huffman-tree-notes",
  "python-getting-started",
];
let checks = 0;

function pass(label) {
  checks += 1;
  console.log(`  ok ${checks} - ${label}`);
}

function runBuild() {
  const result = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["build"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    throw new Error("pnpm build failed");
  }
}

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

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};

async function startStaticServer() {
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        response.writeHead(400).end("bad path");
        return;
      }
      if (!pathname.startsWith(basePath)) {
        response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found");
        return;
      }
      let relative = pathname.slice(basePath.length);
      if (relative === "" || relative.endsWith("/")) {
        relative += "index.html";
      }
      const filePath = path.resolve(distDir, relative);
      if (!filePath.startsWith(path.resolve(distDir) + path.sep)) {
        response.writeHead(400).end("bad path");
        return;
      }
      let body;
      let status = 200;
      try {
        body = await readFile(filePath);
      } catch {
        status = 404;
        body = await readFile(path.join(distDir, "404.html"));
      }
      const extension = path.extname(filePath).toLowerCase();
      response.writeHead(status, {
        "content-type": contentTypes[extension] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      response.end(body);
    } catch (error) {
      response.writeHead(500).end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return {
    server,
    baseURL: `http://127.0.0.1:${port}${basePath}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
    },
  };
}

function pngDimensions(buffer) {
  assert.equal(buffer.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

async function pageSnapshot(page) {
  return page.evaluate(() => {
    const meta = (key) =>
      document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content") ?? null;
    const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map((script) =>
      JSON.parse(script.textContent ?? "null"),
    );
    return {
      title: document.title,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
      alternate: document.querySelector('link[rel="alternate"][type="application/rss+xml"]')?.getAttribute("href") ?? null,
      sitemap: document.querySelector('link[rel="sitemap"]')?.getAttribute("href") ?? null,
      robots: meta("robots"),
      ogType: meta("og:type"),
      ogTitle: meta("og:title"),
      ogDescription: meta("og:description"),
      ogUrl: meta("og:url"),
      ogImage: meta("og:image"),
      ogImageAlt: meta("og:image:alt"),
      ogImageWidth: meta("og:image:width"),
      ogImageHeight: meta("og:image:height"),
      articlePublished: meta("article:published_time"),
      articleModified: meta("article:modified_time"),
      articleSection: meta("article:section"),
      articleTags: [...document.querySelectorAll('meta[property="article:tag"]')].map((item) =>
        item.getAttribute("content"),
      ),
      twitterCard: meta("twitter:card"),
      twitterImage: meta("twitter:image"),
      jsonLd,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

async function assertNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `${label}: page overflows horizontally by ${overflow}px`);
}

let browser;
let serverHandle;
let originalComments = null;
let commentsConfigDirty = false;

try {
  originalComments = await readFile(commentsPath, "utf8");
  const originalCommentsConfig = JSON.parse(originalComments);
  if (originalCommentsConfig.enabled) {
    // Normal feed/SEO checks expect the shipped default without comments.
    await writeFile(
      commentsPath,
      `${JSON.stringify({ ...originalCommentsConfig, enabled: false }, null, 2)}\n`,
    );
    commentsConfigDirty = true;
  }
  runBuild();
  await mkdir(evidenceDir, { recursive: true });

  // ---- Build output: feeds, sitemap, robots and privacy guarantees ----
  const rssText = await readFile(path.join(distDir, "rss.xml"), "utf8");
  const sitemapText = await readFile(path.join(distDir, "sitemap.xml"), "utf8");
  const robotsText = await readFile(path.join(distDir, "robots.txt"), "utf8");
  const allBuildFiles = await walkFiles(distDir);
  for (const filePath of allBuildFiles) {
    const bytes = await readFile(filePath);
    assert.equal(
      bytes.includes(Buffer.from("DRAFT_ONLY_SENTINEL_7f3c")),
      false,
      `draft sentinel leaked into ${path.relative(distDir, filePath)}`,
    );
  }
  assert.equal(allBuildFiles.some((filePath) => filePath.includes(`${path.sep}draft-roadmap${path.sep}`)), false);
  pass("build output contains no draft sentinel or draft route in any artifact");

  assert.equal((rssText.match(/<item>/g) ?? []).length, publishedIds.length);
  assert.match(rssText, new RegExp(`<link>${expectedBase}</link>`));
  assert.equal(rssText.includes("draft-roadmap"), false);
  assert.equal(rssText.includes("DRAFT_ONLY"), false);
  for (const id of publishedIds) {
    assert.ok(rssText.includes(`${expectedBase}posts/${id}/`), `RSS should include ${id}`);
  }
  assert.match(rssText, /<language>zh-CN<\/language>/);
  assert.match(rssText, /<lastBuildDate>[^<]+<\/lastBuildDate>/);
  assert.match(rssText, /<pubDate>[^<]+<\/pubDate>/);
  pass(`rss.xml is a ${publishedIds.length}-item published-only feed with project-base links and stable metadata`);

  const sitemapLocs = [...sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  const expectedSitemapCount = publishedIds.length + 8;
  assert.equal(sitemapLocs.length, expectedSitemapCount);
  assert.equal(new Set(sitemapLocs).size, expectedSitemapCount);
  for (const loc of sitemapLocs) {
    assert.ok(loc.startsWith(expectedBase), `sitemap loc lacks project base: ${loc}`);
  }
  for (const id of publishedIds) {
    assert.ok(sitemapLocs.includes(`${expectedBase}posts/${id}/`));
  }
  assert.ok(sitemapLocs.includes(`${expectedBase}projects/onion-blog/`));
  assert.ok(sitemapLocs.includes(`${expectedBase}privacy/`));
  for (const excluded of [
    `${expectedBase}search/`,
    `${expectedBase}draft-roadmap/`,
    `${expectedBase}admin/`,
    `${expectedBase}projects/sample-project/`,
    `${expectedBase}404.html`,
    `${expectedBase}rss.xml`,
  ]) {
    assert.equal(sitemapLocs.includes(excluded), false, `sitemap should exclude ${excluded}`);
  }
  pass(`sitemap.xml lists the ${expectedSitemapCount} public canonical pages and excludes search/noindex/drafts/admin`);

  assert.match(robotsText, /^User-agent: \*\nAllow: \/\n/);
  assert.ok(robotsText.includes(`Sitemap: ${expectedBase}sitemap.xml`));
  assert.equal(robotsText.includes("admin"), false);
  pass("robots.txt allows crawling and points to the project-base sitemap");

  const ogPng = await readFile(path.join(distDir, "images", "og-default.png"));
  const ogDims = pngDimensions(ogPng);
  assert.deepEqual(ogDims, { width: 1200, height: 630 });
  assert.ok(ogPng.length > 20_000);
  pass("default social card exists as a 1200x630 PNG in the static build");

  const notFoundHtml = await readFile(path.join(distDir, "404.html"), "utf8");
  const searchHtml = await readFile(path.join(distDir, "search", "index.html"), "utf8");
  assert.match(notFoundHtml, /<meta name="robots" content="noindex">/);
  assert.match(searchHtml, /<meta name="robots" content="noindex">/);
  assert.equal(searchHtml.includes('"@type":"WebSite"'), false);
  pass("search and 404 pages are explicitly noindex and do not emit WebSite JSON-LD");

  // ---- Browser checks against the static build ----
  browser = await chromium.launch({ channel: browserChannel, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "zh-CN" });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  const requestedHosts = new Set();
  page.on("request", (request) => requestedHosts.add(new URL(request.url()).host));

  serverHandle = await startStaticServer();
  const baseURL = serverHandle.baseURL;
  const url = (route) => new URL(route, baseURL).href;

  await page.goto(url(""));
  await page.locator(".hero").waitFor();
  let snapshot = await pageSnapshot(page);
  assert.equal(snapshot.canonical, expectedBase);
  assert.equal(snapshot.ogType, "website");
  assert.equal(snapshot.ogUrl, expectedBase);
  assert.equal(snapshot.ogImage, `${expectedBase}images/og-default.png`);
  assert.equal(snapshot.ogImageWidth, "1200");
  assert.equal(snapshot.ogImageHeight, "630");
  assert.equal(snapshot.ogImageAlt, "Onion Blog：个人技术博客与开发者作品集");
  assert.equal(snapshot.twitterCard, "summary_large_image");
  assert.equal(snapshot.twitterImage, snapshot.ogImage);
  assert.equal(snapshot.alternate, `${expectedBase}rss.xml`);
  assert.equal(snapshot.sitemap, `${expectedBase}sitemap.xml`);
  assert.equal(snapshot.robots, null);
  assert.deepEqual(snapshot.jsonLd.map((item) => item["@type"]), ["WebSite"]);
  assert.equal(snapshot.jsonLd[0].url, expectedBase);
  pass("home page has canonical, OG/Twitter image tags, feed discovery and WebSite JSON-LD");

  await page.locator(".site-footer a[href$='privacy/']").waitFor();
  await page.locator(".site-footer a[href$='rss.xml']").waitFor();
  pass("footer exposes privacy and RSS links");

  await page.goto(url("posts/building-onion-blog/"));
  await page.locator(".post__title").waitFor();
  snapshot = await pageSnapshot(page);
  const postURL = `${expectedBase}posts/building-onion-blog/`;
  assert.equal(snapshot.canonical, postURL);
  assert.equal(snapshot.ogType, "article");
  assert.equal(snapshot.ogUrl, postURL);
  assert.equal(snapshot.articlePublished, "2026-12-24T00:00:00.000Z");
  assert.equal(snapshot.articleModified, "2026-12-24T00:00:00.000Z");
  assert.equal(snapshot.articleSection, "项目笔记");
  assert.deepEqual(snapshot.articleTags, ["Astro", "静态站点", "架构"]);
  assert.equal(snapshot.ogImage, `${expectedBase}images/og-default.png`);
  assert.deepEqual(snapshot.jsonLd.map((item) => item["@type"]), ["WebSite", "BlogPosting", "BreadcrumbList"]);
  const posting = snapshot.jsonLd[1];
  assert.equal(posting.headline, "从空白仓库开始：Onion Blog 的搭建笔记");
  assert.equal(posting.datePublished, "2026-12-24");
  assert.equal(posting.dateModified, "2026-12-24");
  assert.equal(posting.url, postURL);
  assert.deepEqual(posting.keywords, ["Astro", "静态站点", "架构"]);
  assert.equal(posting.mainEntityOfPage["@id"], postURL);
  assert.equal(snapshot.jsonLd[2].itemListElement[2].item, postURL);
  assert.equal(await page.locator("[data-comments]").count(), 0);
  assert.equal(await page.getByRole("button", { name: "加载评论" }).count(), 0);
  pass("post pages emit article OG tags, BlogPosting/Breadcrumb JSON-LD and no comments when disabled");

  await page.goto(url("posts/markdown-reading-notes/"));
  await page.locator(".post__title").waitFor();
  snapshot = await pageSnapshot(page);
  assert.equal(snapshot.jsonLd[1]["@type"], "BlogPosting");
  assert.equal(snapshot.jsonLd[1].articleSection, "工程实践");
  assert.equal(snapshot.ogType, "article");
  assert.equal(await page.locator("[data-comments]").count(), 0);
  pass("second post keeps unique structured data and still does not load comments while disabled");

  await page.goto(url("projects/onion-blog/"));
  await page.locator(".project-detail__content").waitFor();
  snapshot = await pageSnapshot(page);
  assert.equal(snapshot.canonical, `${expectedBase}projects/onion-blog/`);
  assert.equal(snapshot.ogType, "article");
  assert.equal(snapshot.articlePublished, null);
  assert.equal(snapshot.articleSection, "项目");
  assert.deepEqual(snapshot.jsonLd.map((item) => item["@type"]), ["WebSite", "CreativeWork", "BreadcrumbList"]);
  assert.equal(snapshot.jsonLd[1].name, "Onion Blog");
  assert.ok(snapshot.jsonLd[1].sameAs.includes("https://github.com/LSwzx/onion-blog"));
  assert.equal(await page.locator("[data-comments]").count(), 0);
  pass("project detail has CreativeWork/Breadcrumb JSON-LD and no published-time claim");

  await page.goto(url("search/"));
  await page.locator("[data-search-root]").waitFor();
  snapshot = await pageSnapshot(page);
  assert.equal(snapshot.robots, "noindex");
  assert.equal(snapshot.jsonLd.length, 0);
  assert.equal(snapshot.ogType, "website");
  pass("search page remains functional metadata-wise but is noindex and excluded from structured data");

  await page.goto(url("privacy/"));
  await page.locator(".privacy__header h1").waitFor();
  const privacyText = await page.locator(".privacy__body").innerText();
  assert.match(privacyText, /Giscus/);
  assert.match(privacyText, /未启用/);
  assert.match(privacyText, /GitHub Discussions/);
  assert.match(privacyText, /RSS/);
  assert.match(privacyText, /公开仓库/);
  assert.ok(await page.locator('a[href*="github.com"]').count() > 0);
  assert.equal((await pageSnapshot(page)).robots, null);
  await assertNoHorizontalOverflow(page, "privacy desktop");
  await page.screenshot({ path: path.join(evidenceDir, "privacy-desktop.png"), fullPage: true });
  pass("privacy page discloses static hosting, search, RSS, public repository and Giscus third-party boundaries");

  await page.goto(url("about/"));
  await page.locator(".about__body").waitFor();
  const aboutText = await page.locator(".about__body").innerText();
  assert.match(aboutText, /第八阶段/);
  assert.match(aboutText, /RSS/);
  assert.ok(await page.locator('a[href$="privacy/"]').count() > 0);
  pass("about page accurately reflects the completed stage and points to the privacy page");

  // Validate the served XML through the browser's real XML parser.
  const xmlChecks = await page.evaluate(async ({ rssUrl, sitemapUrl }) => {
    const rssResponse = await fetch(rssUrl);
    const sitemapResponse = await fetch(sitemapUrl);
    const rssText = await rssResponse.text();
    const sitemapText = await sitemapResponse.text();
    const rssDoc = new DOMParser().parseFromString(rssText, "application/xml");
    const sitemapDoc = new DOMParser().parseFromString(sitemapText, "application/xml");
    return {
      rssStatus: rssResponse.status,
      sitemapStatus: sitemapResponse.status,
      rssType: rssResponse.headers.get("content-type"),
      sitemapType: sitemapResponse.headers.get("content-type"),
      rssError: Boolean(rssDoc.querySelector("parsererror")),
      sitemapError: Boolean(sitemapDoc.querySelector("parsererror")),
      rssItems: rssDoc.querySelectorAll("item").length,
      sitemapUrls: sitemapDoc.querySelectorAll("urlset > url").length,
    };
  }, { rssUrl: url("rss.xml"), sitemapUrl: url("sitemap.xml") });
  assert.equal(xmlChecks.rssStatus, 200);
  assert.equal(xmlChecks.sitemapStatus, 200);
  assert.equal(xmlChecks.rssError, false);
  assert.equal(xmlChecks.sitemapError, false);
  assert.equal(xmlChecks.rssItems, publishedIds.length);
  assert.equal(xmlChecks.sitemapUrls, expectedSitemapCount);
  pass("served rss.xml and sitemap.xml are well-formed XML with the expected item counts");

  const ogResponse = await page.evaluate(async (imageUrl) => {
    const response = await fetch(imageUrl);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { status: response.status, type: response.headers.get("content-type"), length: bytes.length };
  }, url("images/og-default.png"));
  assert.equal(ogResponse.status, 200);
  assert.equal(ogResponse.type, "image/png");
  assert.equal(ogResponse.length, ogPng.length);
  pass("the social card URL is served with image/png and the expected bytes");

  const thirdPartyHosts = [...requestedHosts].filter((host) => host !== new URL(baseURL).host);
  assert.deepEqual(thirdPartyHosts, [], "normal static pages must not request third-party hosts");
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
  pass("all normal page navigation stayed same-origin and produced no console errors");

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "zh-CN" });
  const mobilePage = await mobileContext.newPage();
  await mobilePage.goto(url("privacy/"));
  await mobilePage.locator(".privacy__header h1").waitFor();
  await assertNoHorizontalOverflow(mobilePage, "privacy 390px");
  await mobilePage.screenshot({ path: path.join(evidenceDir, "privacy-mobile.png"), fullPage: true });
  await mobilePage.goto(url(""));
  await mobilePage.locator(".hero").waitFor();
  await assertNoHorizontalOverflow(mobilePage, "home 390px");
  await mobileContext.close();
  pass("privacy and home pages fit a 390px viewport without horizontal overflow");

  await context.close();

  // ---- Fixture: temporarily enable Giscus to verify opt-in lazy loading ----
  const enabledComments = { ...JSON.parse(originalComments), enabled: true };
  await writeFile(commentsPath, `${JSON.stringify(enabledComments, null, 2)}\n`);
  commentsConfigDirty = true;
  runBuild();

  const commentsContext = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: "zh-CN" });
  const commentsPage = await commentsContext.newPage();
  const commentsRequests = [];
  commentsPage.on("request", (request) => commentsRequests.push(request.url()));
  let giscusRequests = 0;
  await commentsPage.route("https://giscus.app/**", async (route) => {
    giscusRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: "window.__onionGiscusStubLoaded = true;",
    });
  });
  await commentsPage.goto(url("posts/building-onion-blog/"));
  await commentsPage.locator("[data-comments]").waitFor();
  const commentsRoot = commentsPage.locator("[data-comments]");
  assert.equal(await commentsRoot.getAttribute("data-comments-state"), null);
  assert.equal(giscusRequests, 0, "Giscus must not be requested before opt-in");
  assert.equal(commentsRequests.some((request) => request.includes("giscus.app")), false);
  assert.equal(await commentsPage.locator("[data-comments-gate]").isVisible(), true);
  assert.equal(await commentsPage.locator("[data-comments-mount]").isVisible(), false);
  assert.equal(await commentsPage.locator("[data-comments-mount] script").count(), 0);
  assert.match(await commentsPage.locator("[data-comments-gate]").innerText(), /点击后才会请求 giscus\.app/);
  pass("enabled Giscus renders only an opt-in gate: no script, iframe or giscus.app request before click");

  await commentsPage.getByRole("button", { name: "加载评论" }).click();
  await commentsPage.waitForFunction(() => window.__onionGiscusStubLoaded === true);
  const giscusScript = commentsPage.locator('[data-comments-mount] script[src="https://giscus.app/client.js"]');
  await giscusScript.waitFor({ state: "attached" });
  assert.equal(giscusRequests, 1);
  assert.equal(await commentsRoot.getAttribute("data-comments-state"), "loaded");
  assert.equal(await commentsPage.locator("[data-comments-gate]").isVisible(), false);
  assert.equal(await commentsPage.locator("[data-comments-mount]").getAttribute("hidden"), null);
  assert.equal(await commentsPage.locator("[data-comments-status]").isVisible(), false);
  const attributes = await giscusScript.evaluate((element) => Object.fromEntries(
    [...element.attributes].map((attribute) => [attribute.name, attribute.value]),
  ));
  assert.equal(attributes["data-repo"], "LSwzx/onion-blog");
  assert.equal(attributes["data-repo-id"], "R_kgDOWdWfBQ");
  assert.equal(attributes["data-category"], "Announcements");
  assert.equal(attributes["data-category-id"], "DIC_kwDOWdWfBc4DOVgz");
  assert.equal(attributes["data-mapping"], "pathname");
  assert.equal(attributes["data-strict"], "0");
  assert.equal(attributes["data-reactions-enabled"], "1");
  assert.equal(attributes["data-emit-metadata"], "0");
  assert.equal(attributes["data-input-position"], "top");
  assert.equal(attributes["data-theme"], "preferred_color_scheme");
  assert.equal(attributes["data-lang"], "zh-CN");
  assert.equal(attributes["data-loading"], "lazy");
  assert.equal(attributes.crossorigin, "anonymous");
  assert.equal(attributes.async, "");
  pass("click creates one giscus.app/client.js script with configured Giscus attributes and updates state");

  await commentsPage.goto(url("privacy/"));
  await commentsPage.locator(".privacy__header h1").waitFor();
  assert.match(await commentsPage.locator(".privacy__body").innerText(), /Giscus 评论区已启用/);
  pass("privacy disclosure switches to the enabled-Giscus wording when the fixture is enabled");

  await commentsContext.close();

  console.log(`\nPhase 8 acceptance passed: ${checks} checks`);
} finally {
  await serverHandle?.close().catch(() => undefined);
  await browser?.close().catch(() => undefined);
  if (commentsConfigDirty && originalComments !== null) {
    await writeFile(commentsPath, originalComments).catch((error) => {
      console.error("Failed to restore config/comments.json:", error);
    });
    try {
      runBuild();
    } catch (error) {
      console.error("Failed to rebuild after restoring disabled comments:", error);
    }
  }
}
