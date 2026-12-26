import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "playwright-core";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4321/onion-blog/";
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const screenshotsDir = path.join(projectRoot, "docs", "assets", "phase-04");
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";

const pageUrl = (route = "") => new URL(route, baseURL).href;
const homepage = JSON.parse(await readFile(path.join(projectRoot, "config", "homepage.json"), "utf8"));

async function waitForTheme(page, expected) {
  await page.waitForFunction(
    (theme) => document.documentElement.dataset.theme === theme,
    expected,
  );
}

async function readAppearance(page) {
  return page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    preference: document.documentElement.dataset.themePreference,
    effects: document.documentElement.dataset.effects,
    storedTheme: window.localStorage.getItem("onion-theme"),
    storedEffects: window.localStorage.getItem("onion-effects"),
    footerTheme: document.querySelector("[data-theme-status]")?.textContent?.trim(),
    footerPreference: document
      .querySelector("[data-theme-preference-status]")
      ?.textContent?.trim(),
    footerEffects: document.querySelector("[data-effects-status]")?.textContent?.trim(),
  }));
}

async function openAppearance(page) {
  const details = page.locator("#appearance-menu");
  if (!(await details.evaluate((element) => element.open))) {
    await page.locator(".appearance__trigger").click();
  }
  await page.waitForFunction(() => {
    const element = document.querySelector("#appearance-menu");
    return element instanceof HTMLDetailsElement && element.open;
  });
}

async function chooseTheme(page, mood) {
  await openAppearance(page);
  await page.locator(".theme-option", { hasText: mood }).click();
  await page.waitForFunction(
    (label) => {
      const input = document.querySelector('input[name="theme-preference"]:checked');
      return input?.closest(".theme-option")?.textContent?.includes(label) ?? false;
    },
    mood,
  );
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

    const buttons = [...document.querySelectorAll(".button")].map((element) => {
      const rect = element.getBoundingClientRect();
      return { text: element.textContent?.trim(), height: Math.round(rect.height) };
    });

    return {
      viewportWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      offscreen: offscreen.slice(0, 5),
      buttons,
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
  assert.deepEqual(
    result.offscreen,
    [],
    `${label}: interactive elements extend beyond viewport`,
  );
  for (const button of result.buttons) {
    assert.ok(
      button.height >= 44,
      `${label}: button "${button.text}" is only ${button.height}px high`,
    );
  }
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
  const page = await context.newPage();

  page.on("pageerror", (error) => issues.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      const intentionalNotFound =
        message.text().includes("status of 404") &&
        message.location().url.includes("/this-page-does-not-exist/");
      if (intentionalNotFound) {
        return;
      }
      issues.push(`console: ${message.text()}`);
    }
  });
  page.on("requestfailed", (request) => {
    issues.push(
      `requestfailed: ${request.url()} — ${request.failure()?.errorText ?? "unknown error"}`,
    );
  });

  // 1. Baseline + desktop screenshot (dark is the primary visual direction).
  await page.goto(pageUrl(), { waitUntil: "networkidle" });
  assert.equal(await page.title(), "Onion Blog｜个人技术博客与开发者作品集");
  assert.equal(await page.locator("h1").isVisible(), true);
  const heroText = await page.locator("h1").innerText();
  assert.ok(heroText.includes(homepage.title) && heroText.includes(homepage.titleAccent));
  let appearance = await readAppearance(page);
  assert.deepEqual(
    {
      theme: appearance.theme,
      preference: appearance.preference,
      effects: appearance.effects,
    },
    { theme: "dark", preference: "system", effects: "on" },
  );
  assert.equal(appearance.footerTheme, "dark");
  await page.screenshot({
    path: path.join(screenshotsDir, "home-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  console.log("PASS  default system preference resolves to dark; desktop layout renders");

  // 2. System-follow reacts to live OS color-scheme changes without reload.
  await page.emulateMedia({ colorScheme: "light" });
  await waitForTheme(page, "light");
  appearance = await readAppearance(page);
  assert.equal(appearance.preference, "system");
  assert.equal(appearance.footerTheme, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await waitForTheme(page, "dark");
  console.log("PASS  system-follow updates live in both directions");

  // 3. Manual theme choice overrides the OS, persists, and wins after reload.
  await chooseTheme(page, "浅色");
  appearance = await readAppearance(page);
  assert.equal(appearance.theme, "light");
  assert.equal(appearance.preference, "light");
  assert.equal(appearance.storedTheme, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(80);
  assert.equal((await readAppearance(page)).theme, "light");
  await page.reload({ waitUntil: "networkidle" });
  appearance = await readAppearance(page);
  assert.equal(appearance.theme, "light");
  assert.equal(appearance.preference, "light");
  assert.equal(appearance.footerTheme, "light");
  assert.equal(appearance.footerPreference, "浅色");
  console.log("PASS  manual light theme overrides system and persists across reload");

  // 4. System-follow can be selected again; live changes resume.
  await chooseTheme(page, "跟随系统");
  appearance = await readAppearance(page);
  assert.equal(appearance.preference, "system");
  assert.equal(appearance.theme, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await waitForTheme(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await waitForTheme(page, "dark");
  console.log("PASS  returning to system-follow works and resumes live updates");

  // 5. Keyboard opening and Escape closure of the appearance popover.
  if (await page.locator("#appearance-menu").evaluate((element) => element.open)) {
    await page.locator(".appearance__trigger").click();
  }
  await page.waitForFunction(
    () => document.querySelector("#appearance-menu")?.hasAttribute("open") === false,
  );
  await page.locator(".appearance__trigger").focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => document.querySelector("#appearance-menu")?.hasAttribute("open") === true,
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.querySelector("#appearance-menu")?.hasAttribute("open") === false,
  );
  assert.equal(
    await page.evaluate(() => document.activeElement?.classList.contains("appearance__trigger")),
    true,
  );
  console.log("PASS  appearance menu opens from the keyboard and Escape returns focus");

  // 6. Decorative motion switch turns animations off, stores the choice, restores.
  await openAppearance(page);
  const motionBefore = await page.evaluate(() => ({
    backdrop: getComputedStyle(document.querySelector(".site-backdrop")).animationName,
    main: getComputedStyle(document.querySelector(".site-main")).animationName,
  }));
  assert.notEqual(motionBefore.backdrop, "none");
  assert.notEqual(motionBefore.main, "none");
  await page.locator(".effects-row").click();
  appearance = await readAppearance(page);
  assert.equal(appearance.effects, "off");
  assert.equal(appearance.storedEffects, "off");
  assert.equal(appearance.footerEffects, "off");
  const motionAfter = await page.evaluate(() => ({
    backdrop: getComputedStyle(document.querySelector(".site-backdrop")).animationName,
    main: getComputedStyle(document.querySelector(".site-main")).animationName,
    pulse: getComputedStyle(document.querySelector(".status-dot"), "::after").animationName,
  }));
  assert.deepEqual(motionAfter, { backdrop: "none", main: "none", pulse: "none" });
  await page.reload({ waitUntil: "networkidle" });
  assert.equal((await readAppearance(page)).effects, "off");
  await openAppearance(page);
  await page.locator(".effects-row").click();
  assert.equal((await readAppearance(page)).effects, "on");
  console.log("PASS  decorative motion can be disabled, persists, and re-enables");

  // 7. prefers-reduced-motion neutralises animation duration even when effects are on.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await page.evaluate(() => ({
    backdropDuration: getComputedStyle(document.querySelector(".site-backdrop")).animationDuration,
    buttonTransition: getComputedStyle(document.querySelector(".button")).transitionDuration,
  }));
  assert.ok(Number.parseFloat(reduced.backdropDuration) < 0.01, reduced.backdropDuration);
  assert.ok(Number.parseFloat(reduced.buttonTransition) < 0.01, reduced.buttonTransition);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  console.log("PASS  prefers-reduced-motion is respected");

  // 8. Primary navigation, about page, skip link, and 404 page.
  assert.equal(await page.locator("#main-content").count(), 1);
  assert.equal(await page.locator(".skip-link").getAttribute("href"), "#main-content");
  await page.locator(".site-nav a", { hasText: "关于" }).click();
  await page.waitForURL(pageUrl("about/"));
  assert.equal(await page.locator("h1").isVisible(), true);
  assert.match(await page.locator("h1").innerText(), /先有清楚的骨架/);
  assert.equal(
    await page.locator('link[rel="canonical"]').getAttribute("href"),
    "https://lswzx.github.io/onion-blog/about/",
  );
  await page.screenshot({
    path: path.join(screenshotsDir, "about-desktop-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  const notFoundResponse = await page.goto(pageUrl("this-page-does-not-exist/"), {
    waitUntil: "networkidle",
  });
  assert.equal(notFoundResponse?.status(), 404);
  assert.match(await page.locator("h1").innerText(), /这条路径没有内容/);
  console.log("PASS  home → about navigation, canonical URL, and custom 404 work");

  // 9. No horizontal overflow or off-screen controls at common widths.
  const widths = [320, 360, 390, 768, 1024, 1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ["", "about/", "this-page-does-not-exist/"]) {
      await page.goto(pageUrl(route), { waitUntil: "networkidle" });
      await assertNoHorizontalOverflow(page, `${width}px /${route || ""}`);
    }
  }
  console.log("PASS  no horizontal overflow or off-screen controls at 320–1440px");

  // 10. Mobile popover stays inside the viewport and touch targets remain usable.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(pageUrl(), { waitUntil: "networkidle" });
  await openAppearance(page);
  const popover = await page.locator(".appearance__panel").boundingBox();
  assert.ok(popover, "appearance panel should be visible");
  assert.ok(popover.x >= 0, `popover left edge ${popover.x}`);
  assert.ok(popover.x + popover.width <= 391, `popover right edge ${popover.x + popover.width}`);
  await chooseTheme(page, "浅色");
  await openAppearance(page);
  await page.locator(".appearance__trigger").click();
  await page.waitForFunction(
    () => document.querySelector("#appearance-menu")?.hasAttribute("open") === false,
  );
  await page.screenshot({
    path: path.join(screenshotsDir, "home-mobile-light.png"),
    fullPage: true,
    animations: "disabled",
  });
  console.log("PASS  mobile appearance popover fits the viewport; light theme screenshot saved");

  // 11. Screenshot of the open appearance panel for design review.
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(pageUrl(), { waitUntil: "networkidle" });
  await chooseTheme(page, "深色");
  await openAppearance(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: path.join(screenshotsDir, "appearance-panel-dark.png"),
    animations: "disabled",
  });
  console.log("PASS  desktop appearance panel screenshot saved");

  assert.deepEqual(issues, [], `Browser reported errors:\n${issues.join("\n")}`);
  console.log("PASS  no console errors, page errors, or failed requests");
  console.log(`\nPhase 4 browser acceptance passed at ${baseURL}`);
} finally {
  await browser.close();
}
