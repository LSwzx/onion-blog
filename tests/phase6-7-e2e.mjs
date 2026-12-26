import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createMockGitHub } from "./helpers/mock-github.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backendRoot = path.join(repoRoot, "backend");
const wranglerBin = path.join(backendRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const evidenceDir = path.join(repoRoot, "docs", "assets", "phase-06-07");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let checks = 0;

function pass(label) {
  checks += 1;
  console.log(`  ok ${checks} - ${label}`);
}

async function getFreePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function runAdminBuild() {
  const result = spawnSync(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["--dir", "admin", "build"], {
    cwd: repoRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    throw new Error("Admin build failed; cannot run phase 6/7 E2E against stale assets.");
  }
}

async function waitForWorker(baseUrl, child, logs) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Wrangler exited early (${child.exitCode})\n${logs.join("")}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        return await response.json();
      }
    } catch {
      // not listening yet
    }
    await sleep(500);
  }
  throw new Error(`Wrangler did not become ready\n${logs.join("")}`);
}

async function stopWorker(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    sleep(6_000),
  ]);
}

async function startWorker(mock, workerPort, inspectorPort, tempDir) {
  const logs = [];
  const variables = {
    GITHUB_REPOSITORY: "LSwzx/onion-blog",
    GITHUB_BRANCH: "main",
    AUDIT_BRANCH: "system-audit",
    GITHUB_OAUTH_BASE: mock.url,
    GITHUB_API_BASE: mock.url,
    GITHUB_APP_CLIENT_ID: mock.clientId,
    GITHUB_APP_CLIENT_SECRET: mock.clientSecret,
    ADMIN_GITHUB_IDS: "1001",
    SESSION_TTL_SECONDS: "3600",
    COOKIE_SECURE: "false",
    SESSION_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  };
  const args = [
    wranglerBin,
    "dev",
    "--local",
    "--ip",
    "127.0.0.1",
    "--port",
    String(workerPort),
    "--inspector-port",
    String(inspectorPort),
    "--show-interactive-dev-session=false",
    "--persist-to",
    path.join(tempDir, "state"),
  ];
  for (const [key, value] of Object.entries(variables)) {
    args.push("--var", `${key}:${value}`);
  }
  const child = spawn(process.execPath, args, {
    cwd: backendRoot,
    env: { ...process.env, CI: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => logs.push(chunk.toString()));
  child.stderr.on("data", (chunk) => logs.push(chunk.toString()));
  const baseUrl = `http://127.0.0.1:${workerPort}`;
  const health = await waitForWorker(baseUrl, child, logs);
  return { child, baseUrl, health, logs };
}

async function main() {
  runAdminBuild();
  await fs.mkdir(evidenceDir, { recursive: true });
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "onion-admin-e2e-"));
  const [workerPort, inspectorPort] = await Promise.all([getFreePort(), getFreePort()]);
  const mock = await createMockGitHub({ repoRoot, user: { id: 1001, login: "onion-admin", avatar_url: "" } });
  let worker;
  let browser;
  try {
    worker = await startWorker(mock, workerPort, inspectorPort, tempDir);
    console.log(`Worker ${worker.baseUrl}, mock GitHub ${mock.url}`);
    console.log("health:", JSON.stringify(worker.health));
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const context = await browser.newContext({
      baseURL: worker.baseUrl,
      viewport: { width: 1440, height: 1000 },
    });
    const page = await context.newPage();
    const consoleErrors = [];
    page.on("console", (message) => {
      // Exception-path checks intentionally request 401/403/409/422 responses;
      // Chromium logs those responses as resource errors. Each status is
      // asserted explicitly below, and unexpected 5xx responses are tracked.
      if (
        message.type() === "error" &&
        !message.text().includes("status of 401") &&
        !message.text().includes("status of 403") &&
        !message.text().includes("status of 409") &&
        !message.text().includes("status of 422")
      ) {
        consoleErrors.push(message.text());
      }
    });
    page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
    const serverErrors = [];
    page.on("response", (response) => {
      if (response.status() >= 500) {
        serverErrors.push(`${response.status()} ${response.url()}`);
      }
    });

    // 1. A GitHub account outside the allowlist is denied and never gets a session.
    mock.setUser({ id: 2002, login: "not-admin", avatar_url: "" });
    await page.goto("/auth/login");
    await page.waitForLoadState("networkidle");
    assert.match(page.url(), /\/admin\/\?auth_error=not_allowed/);
    await page.getByText("不在管理员 allowlist").waitFor();
    assert.equal((await context.cookies()).some((cookie) => cookie.name === "onion_admin_session"), false);
    pass("OAuth allowlist denies a non-admin GitHub user without creating a session");

    // 2. A callback with a missing/unknown state is rejected.
    const invalidCallback = await context.request.get("/auth/callback?code=fake&state=fake", {
      maxRedirects: 0,
    });
    assert.equal(invalidCallback.status(), 302);
    assert.match(invalidCallback.headers()["location"] ?? "", /auth_error=/);
    pass("OAuth callback rejects missing or invalid state");

    // 3. The allowlisted admin completes GitHub App OAuth.
    mock.setUser({ id: 1001, login: "onion-admin", avatar_url: "" });
    await page.goto("/auth/login");
    try {
      await page.getByRole("heading", { name: "后台概览" }).waitFor({ timeout: 30_000 });
    } catch (error) {
      console.error("Admin login did not reach dashboard. URL:", page.url());
      console.error("Page text:\n", (await page.locator("body").innerText()).slice(0, 2500));
      console.error("Worker logs:\n", worker.logs.join("").slice(-6000));
      throw error;
    }
    await page.waitForLoadState("networkidle");
    const cookiesAfterLogin = await context.cookies();
    const sessionCookie = cookiesAfterLogin.find((cookie) => cookie.name === "onion_admin_session");
    assert.ok(sessionCookie, "session cookie should exist");
    assert.equal(sessionCookie.httpOnly, true);
    assert.equal(sessionCookie.sameSite, "Lax");
    pass("allowlisted admin logs in with an HttpOnly SameSite=Lax session cookie");

    const me = await page.evaluate(async () => (await fetch("/api/me")).json());
    assert.equal(me.ok, true);
    assert.equal(me.data.user.login, "onion-admin");
    assert.equal(JSON.stringify(me.data).includes("mock-token"), false);
    assert.equal(JSON.stringify(me.data).includes("access_token"), false);
    pass("session response exposes only user/CSRF/repo metadata, never the GitHub token");

    const snapshot = await page.evaluate(async () => (await fetch("/api/bootstrap")).json());
    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.data.posts.some((post) => post.id === "draft-roadmap"), true);
    assert.equal(snapshot.data.configs.some((config) => config.name === "comments"), true);
    pass("bootstrap returns a typed snapshot including drafts and the comments config");

    await page.screenshot({ path: path.join(evidenceDir, "dashboard.png"), fullPage: true });

    await context.addCookies([
      {
        name: "onion_admin_oauth",
        value: "fake-browser-nonce",
        domain: "127.0.0.1",
        path: "/auth",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const stateReplay = await context.request.get("/auth/callback?code=fake&state=fake", {
      maxRedirects: 0,
    });
    assert.equal(stateReplay.status(), 302);
    assert.match(stateReplay.headers()["location"] ?? "", /auth_error=invalid_state/);
    pass("after login, an unknown OAuth state is rejected without disturbing the session");

    // 4. Write a draft, exercise local autosave/reload recovery, then publish.
    await page.goto("/admin/#/posts");
    await page.locator(".page-head h1").waitFor();
    await page.getByRole("button", { name: "新建文章" }).first().click();
    await page.waitForURL(/#\/posts\/new$/);
    await page.getByRole("heading", { name: "写一篇新文章" }).waitFor();

    const postTitle = "后台验收：安全发布";
    const postSlug = "admin-e2e-post";
    const initialBody = [
      "## 自动保存与发布",
      "",
      "这段正文由 **阶段 6/7 浏览器验收** 创建。",
      "",
      "- 草稿先写入 GitHub",
      "- 发布后再进入公开构建",
      "",
    ].join("\n");
    await page.getByLabel(/^标题/).fill(postTitle);
    await page.getByLabel(/^Slug/).fill(postSlug);
    await page.getByLabel(/^分类/).fill("验收");
    await page.getByLabel(/^标签/).fill("后台, 验收， 后台");
    await page.getByLabel(/^摘要/).fill("端到端验收文章摘要");
    await page.getByLabel("文章 Markdown 正文").fill(initialBody);
    await page.waitForTimeout(900);
    const localDraftRaw = await page.evaluate(() => localStorage.getItem("onion-admin:draft:post:new"));
    assert.ok(localDraftRaw, "local draft should be written");
    assert.match(localDraftRaw, /后台验收：安全发布/);
    assert.match(localDraftRaw, /自动保存与发布/);
    pass("post editor autosaves title, metadata and Markdown to browser localStorage");

    await page.reload();
    await page.getByRole("button", { name: "恢复本地草稿" }).waitFor();
    await page.getByRole("button", { name: "恢复本地草稿" }).click();
    assert.equal(await page.getByLabel(/^标题/).inputValue(), postTitle);
    assert.equal(await page.getByLabel(/^Slug/).inputValue(), postSlug);
    assert.equal(await page.getByLabel("文章 Markdown 正文").inputValue(), initialBody);
    pass("local draft survives reload and restores all editor fields without a server round trip");

    await page.getByRole("button", { name: "保存草稿" }).click();
    let dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "确认保存文章草稿？" }).waitFor();
    await page.screenshot({ path: path.join(evidenceDir, "post-draft-confirm.png"), fullPage: true });
    await dialog.getByRole("button", { name: "确认保存草稿" }).click();
    await page.waitForURL(new RegExp(`#/posts/${postSlug}$`), { timeout: 30_000 });
    await page.getByRole("button", { name: "发布文章" }).waitFor();

    const draftMarkdown = mock.fileText(`content/posts/${postSlug}.md`);
    assert.ok(draftMarkdown, "draft Markdown should exist in the pending review branch");
    assert.match(draftMarkdown, /^---\n/);
    assert.match(draftMarkdown, /\nstatus: draft\n/);
    assert.match(draftMarkdown, /后台验收：安全发布/);
    assert.match(draftMarkdown, /自动保存与发布/);
    let topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /content: save draft "后台验收：安全发布"/);
    assert.match(topCommit.commit.message, /Onion-Operation: [0-9a-f-]{36}/i);
    assert.equal(await page.evaluate(() => localStorage.getItem("onion-admin:draft:post:new")), null);
    assert.equal(
      await page.evaluate((slug) => localStorage.getItem(`onion-admin:draft:post:${slug}`), postSlug),
      null,
    );
    pass("draft save creates one Git commit with a normalized Markdown file, trailer and cleared autosave");

    assert.equal(mock.fileText(`content/posts/${postSlug}.md`, "main"), null, "draft must not touch main before review");
    const staleBaseHead = mock.getBranchHead("admin-pending");
    assert.ok(staleBaseHead, "review branch should have a head before merge");
    const draftReview = mock.listPullRequests().find((pullRequest) => pullRequest.state === "open");
    assert.ok(draftReview, "console save must open a review pull request");
    assert.equal(draftReview.head.ref, "admin-pending");
    await page.getByText("待审核改动，尚未上线。").waitFor({ timeout: 15_000 });
    assert.equal(
      await page.getByRole("link", { name: new RegExp(`PR #${draftReview.number}`) }).getAttribute("href"),
      draftReview.html_url,
    );
    pass("console saves land on admin-pending and open a PR while main stays unchanged");

    // The mock simulates the owner clicking “Merge pull request” in GitHub.
    const draftMerge = mock.mergeOpenPullRequest();
    assert.match(mock.fileText(`content/posts/${postSlug}.md`, "main") ?? "", /后台验收：安全发布/);
    const staleAfterMerge = await page.evaluate(
      async ({ csrf, baseHead }) => {
        const response = await fetch("/api/validate", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-csrf-token": csrf,
            "idempotency-key": crypto.randomUUID(),
          },
          body: JSON.stringify({
            kind: "config.save",
            name: "theme",
            data: { defaultMode: "dark", decorativeEffects: false },
            baseHead,
          }),
        });
        return { status: response.status, body: await response.json() };
      },
      { csrf: me.data.csrfToken, baseHead: staleBaseHead },
    );
    assert.equal(staleAfterMerge.status, 200);
    assert.match(staleAfterMerge.body.data.commitMessage, /config: update theme settings/);
    pass("a stale editor baseline whose PR was just merged rebases safely when its touched paths are unchanged");

    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "发布文章" }).waitFor({ timeout: 15_000 });
    await page.getByText("待审核改动，尚未上线。").waitFor({ state: "detached", timeout: 15_000 });
    const afterMergeSnapshot = await page.evaluate(async () => (await fetch("/api/bootstrap")).json());
    assert.equal(afterMergeSnapshot.data.branch, "main");
    assert.equal(afterMergeSnapshot.data.head, draftMerge.mergeCommitSha);
    assert.equal(mock.getBranchHead("admin-pending"), null);
    pass("owner merging the PR advances main, clears the pending state, and cleans up the review branch");

    // 5. Browser optimizes a raster in canvas and uploads validated WebP only.
    const gradientBase64 = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 1000;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("canvas unavailable");
      const gradient = context.createLinearGradient(0, 0, 1600, 1000);
      gradient.addColorStop(0, "#0c7355");
      gradient.addColorStop(0.48, "#f3f0e7");
      gradient.addColorStop(1, "#123456");
      context.fillStyle = gradient;
      context.fillRect(0, 0, 1600, 1000);
      for (let index = 0; index < 36; index += 1) {
        context.beginPath();
        context.fillStyle = index % 2 === 0 ? "rgba(255,255,255,.24)" : "rgba(6,16,12,.18)";
        context.arc((index * 197) % 1600, (index * 283) % 1000, 30 + (index % 8) * 18, 0, Math.PI * 2);
        context.fill();
      }
      context.fillStyle = "#f5fff9";
      context.font = "bold 120px sans-serif";
      context.fillText("ONION BLOG", 90, 190);
      context.font = "36px sans-serif";
      context.fillText("ADMIN E2E / MEDIA OPTIMIZATION", 94, 270);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    const rasterOriginal = Buffer.from(gradientBase64, "base64");
    const editorImageInput = page.locator('.editor-pane--edit input[type="file"]');
    await editorImageInput.setInputFiles({
      name: "e2e-gradient.png",
      mimeType: "image/png",
      buffer: rasterOriginal,
    });
    await page.waitForFunction(
      () => {
        const textarea = document.querySelector('textarea[aria-label="文章 Markdown 正文"]');
        return Boolean(textarea && textarea.value.includes("/uploads/"));
      },
      null,
      { timeout: 30_000 },
    );
    const bodyAfterUpload = await page.getByLabel("文章 Markdown 正文").inputValue();
    const uploadedPath = /!\[[^\]]*\]\((\/uploads\/[^)]+)\)/.exec(bodyAfterUpload)?.[1];
    assert.ok(uploadedPath, "uploaded image path should be inserted into Markdown");
    assert.match(uploadedPath, /^\/uploads\/\d{4}\/\d{2}\/[0-9a-f]{16}\.webp$/);
    const uploadedBytes = mock.fileAt(`public${uploadedPath}`);
    assert.ok(uploadedBytes, "uploaded image should be committed under public/uploads");
    assert.ok(uploadedBytes.length < rasterOriginal.length, "server should store the smaller optimized WebP");
    assert.equal(uploadedBytes.length > 4 && uploadedBytes.toString("latin1", 0, 4) === "RIFF", true);
    const uploadSummary = await page.locator(".editor-pane--edit .upload-control__result").innerText();
    assert.match(uploadSummary, /原图/);
    assert.match(uploadSummary, /WebP/i);
    pass(`browser optimization stored ${rasterOriginal.length} B PNG as ${uploadedBytes.length} B WebP`);

    // 6. Publish with edit confirmation; the mock Actions run completes on the second poll.
    await page.getByRole("button", { name: "发布文章" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "确认发布这篇文章？" }).waitFor();
    const commitMessageInput = dialog.getByLabel(/规范提交信息/);
    assert.match(await commitMessageInput.inputValue(), /content: publish article "后台验收：安全发布"/);
    const customMessage = 'content: publish article "后台验收：安全发布" [e2e]';
    await commitMessageInput.fill(customMessage);
    await page.screenshot({ path: path.join(evidenceDir, "post-publish-confirm.png"), fullPage: true });
    await dialog.getByRole("button", { name: "确认发布 / 保存" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await page.getByText("待审核改动，尚未上线。").waitFor({ timeout: 25_000 });

    const publishedMarkdown = mock.fileText(`content/posts/${postSlug}.md`);
    assert.ok(publishedMarkdown);
    assert.match(publishedMarkdown, /\nstatus: published\n/);
    assert.ok(publishedMarkdown.includes(uploadedPath), "published body should retain uploaded image path");
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^content: publish article "后台验收：安全发布" \[e2e\]/);
    assert.match(topCommit.commit.message, /Onion-Operation: [0-9a-f-]{36}/i);
    assert.match(mock.fileText(`content/posts/${postSlug}.md`, "main") ?? "", /\nstatus: draft\n/);
    await page.screenshot({ path: path.join(evidenceDir, "post-published-editor.png"), fullPage: true });
    pass("publish confirmation edits the commit message and stages the publish on the review branch without touching main");

    mock.mergeOpenPullRequest();
    assert.match(mock.fileText(`content/posts/${postSlug}.md`, "main") ?? "", /\nstatus: published\n/);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.getByText("待审核改动，尚未上线。").waitFor({ state: "detached", timeout: 15_000 });
    assert.equal(mock.getBranchHead("admin-pending"), null);
    pass("manually merged publish changes advance main and disappear from the pending-review banner");

    // 7. Project create -> trash -> restore -> trash -> permanent purge.
    const projectName = "E2E 示例项目";
    const projectId = "admin-e2e-project";
    await page.goto("/admin/#/projects");
    await page.getByRole("heading", { name: "项目", exact: true }).waitFor();
    await page.getByRole("button", { name: "新建项目" }).first().click();
    await page.waitForURL(/#\/projects\/new$/);
    await page.getByRole("heading", { name: "添加一个新项目" }).waitFor();
    await page.getByLabel(/^项目名称/).fill(projectName);
    await page.getByLabel(/^项目 id/).fill(projectId);
    await page.getByLabel(/^项目简介/).fill("这是端到端验收创建的项目简介。");
    await page.getByLabel(/^技术栈/).fill("Astro, Playwright");
    await page.getByLabel(/^排序值/).fill("5");
    await page.getByLabel("启用独立详情页").check();
    await page.locator("textarea.markdown-editor--project").fill("## 验收详情\n\n这是项目详情 Markdown。\n");
    await page.screenshot({ path: path.join(evidenceDir, "project-editor.png"), fullPage: true });
    await page.getByRole("button", { name: "创建项目" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "确认创建这个项目？" }).waitFor();
    await dialog.getByRole("button", { name: "确认提交" }).click();
    await page.waitForURL(new RegExp(`#/projects/${projectId}$`), { timeout: 30_000 });
    await page.getByRole("heading", { name: projectName, exact: true }).waitFor();

    const projectJsonText = mock.fileText(`content/projects/${projectId}.json`);
    assert.ok(projectJsonText);
    const projectJson = JSON.parse(projectJsonText);
    assert.equal(projectJson.name, projectName);
    assert.equal(projectJson.hasDetailPage, true);
    assert.deepEqual(projectJson.techStack, ["Astro", "Playwright"]);
    assert.match(mock.fileText(`content/projects/details/${projectId}.md`) ?? "", /## 验收详情/);
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^project: create "E2E 示例项目"/);
    pass("project editor saves JSON and optional Markdown detail in one commit");

    await page.goto("/admin/#/projects");
    await page.locator(".project-admin-card", { hasText: projectName }).waitFor();
    await page.locator(".project-admin-card", { hasText: projectName }).getByRole("button", { name: "删除" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByText("移入回收站").first().waitFor();
    await page.waitForFunction(
      () => Boolean(document.querySelector(".modal-panel .preview-block")),
      null,
      { timeout: 15_000 },
    );
    await dialog.getByRole("button", { name: "确认移入回收站" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await page.locator(".project-admin-card", { hasText: projectName }).waitFor({ state: "detached" });
    assert.equal(mock.fileText(`content/projects/${projectId}.json`), null);
    assert.equal(mock.fileText(`content/projects/details/${projectId}.md`), null);
    const projectTrashPath = mock
      .listFiles(mock.workspaceBranch())
      .find((filePath) => filePath.startsWith("content/.trash/") && (mock.fileText(filePath) ?? "").includes(projectName));
    assert.ok(projectTrashPath, "soft delete should write a restorable trash record");
    pass("project delete removes both files from the working branch and creates a trash record");

    await page.goto("/admin/#/trash");
    await page.getByRole("heading", { name: "回收站", exact: true }).waitFor();
    let trashItem = page.locator(".trash-item", { hasText: projectName });
    await trashItem.waitFor();
    await trashItem.getByRole("button", { name: "恢复", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: `恢复“${projectName}”？` }).waitFor();
    await dialog.getByRole("button", { name: "确认恢复" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await trashItem.waitFor({ state: "detached" });
    assert.ok(mock.fileText(`content/projects/${projectId}.json`));
    assert.match(mock.fileText(`content/projects/details/${projectId}.md`) ?? "", /## 验收详情/);
    pass("trash restore puts the project JSON and detail Markdown back into the working branch");

    await page.goto("/admin/#/projects");
    await page.locator(".project-admin-card", { hasText: projectName }).waitFor();
    await page.locator(".project-admin-card", { hasText: projectName }).getByRole("button", { name: "删除" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await page.waitForFunction(
      () => Boolean(document.querySelector(".modal-panel .preview-block")),
      null,
      { timeout: 15_000 },
    );
    await dialog.getByRole("button", { name: "确认移入回收站" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await page.goto("/admin/#/trash");
    trashItem = page.locator(".trash-item", { hasText: projectName });
    await trashItem.waitFor();
    await trashItem.getByRole("button", { name: "永久删除" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    const purgeButton = dialog.getByRole("button", { name: "确认永久删除" });
    assert.equal(await purgeButton.isDisabled(), true, "purge must require the explicit checkbox");
    await dialog.getByLabel(/我理解这不是历史抹除/).check();
    assert.equal(await purgeButton.isDisabled(), false);
    await page.screenshot({ path: path.join(evidenceDir, "trash-purge-confirm.png"), fullPage: true });
    await purgeButton.click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await trashItem.waitFor({ state: "detached" });
    assert.equal(
      mock.listFiles(mock.workspaceBranch()).some((filePath) => filePath.startsWith("content/.trash/") && (mock.fileText(filePath) ?? "").includes(projectName)),
      false,
    );
    assert.ok((mock.fileText("content/posts/admin-e2e-post.md") ?? "").includes("发布后再进入公开构建"));
    pass("permanent delete requires explicit acknowledgement and removes only the current trash record");

    // 8. Collections: add a group through the form UI, save, and verify JSON.
    await page.goto("/admin/#/friends");
    await page.locator(".page-head h1", { hasText: "友链" }).waitFor();
    await page.getByRole("button", { name: "添加分组" }).click();
    const friendGroupEditor = page.locator(".group-editor").last();
    await friendGroupEditor.locator("input").first().fill("E2E 友链组");
    await page.getByRole("button", { name: "保存变更" }).click();
    dialog = page.getByRole("dialog");
    try {
      await dialog.waitFor({ timeout: 15_000 });
    } catch (error) {
      console.error("Friends confirm dialog did not appear. Notices:\n", await page.locator(".notice").allInnerTexts());
      console.error("Worker logs:\n", worker.logs.join("").slice(-4000));
      throw error;
    }
    await dialog.getByRole("heading", { name: "确认保存友链变更？" }).waitFor();
    await dialog.getByRole("button", { name: "确认提交" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await page.getByRole("button", { name: "没有未保存的修改" }).waitFor({ timeout: 15_000 });
    const friendsAfter = JSON.parse(mock.fileText("content/friends.json"));
    assert.ok(friendsAfter.groups.some((group) => group.name === "E2E 友链组"));
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^friends: update links/);
    pass("friends editor adds a group and saves validated friends.json");

    await page.goto("/admin/#/navigation");
    await page.locator(".page-head h1", { hasText: "导航" }).waitFor();
    await page.getByRole("button", { name: "添加分组" }).click();
    const navigationGroupEditor = page.locator(".group-editor").last();
    await navigationGroupEditor.locator("input").first().fill("E2E 导航分类");
    await page.getByRole("button", { name: "保存变更" }).click();
    dialog = page.getByRole("dialog");
    try {
      await dialog.waitFor({ timeout: 15_000 });
    } catch (error) {
      console.error("Navigation confirm dialog did not appear. Notices:\n", await page.locator(".notice").allInnerTexts());
      console.error("Worker logs:\n", worker.logs.join("").slice(-4000));
      throw error;
    }
    await dialog.getByRole("heading", { name: "确认保存导航变更？" }).waitFor();
    await dialog.getByRole("button", { name: "确认提交" }).click();
    try {
      await dialog.waitFor({ state: "detached", timeout: 30_000 });
    } catch (error) {
      console.error("Navigation save did not close the dialog. Dialog text:\n", await dialog.innerText());
      console.error("Worker logs:\n", worker.logs.join("").slice(-4000));
      throw error;
    }
    await page.getByRole("button", { name: "没有未保存的修改" }).waitFor({ timeout: 15_000 });
    const navigationAfter = JSON.parse(mock.fileText("content/navigation.json"));
    assert.ok(navigationAfter.groups.some((group) => group.name === "E2E 导航分类"));
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^navigation: update sites/);
    pass("navigation editor adds a group and saves validated navigation.json");

    // 9. Config: invalid schema is rejected in the confirm step; valid JSON commits.
    await page.goto("/admin/#/config");
    await page.locator(".page-head h1", { hasText: "站点配置" }).waitFor();
    await page.getByRole("button", { name: /外观主题/ }).click();
    const configEditor = page.locator("textarea.config-editor");
    await configEditor.waitFor();
    assert.match(await configEditor.inputValue(), /"defaultMode": "system"/);
    await configEditor.fill(
      JSON.stringify({ defaultMode: "auto", decorativeEffects: true }, null, 2) + "\n",
    );
    await page.getByRole("button", { name: "校验并保存" }).click();
    await page.locator(".notice--error").waitFor();
    assert.match(await page.locator(".notice--error").innerText(), /defaultMode/);
    assert.equal(await page.getByRole("dialog").count(), 0);
    pass("config editor surfaces server-side Schema errors instead of opening a confirm dialog");

    await configEditor.fill(
      JSON.stringify({ defaultMode: "dark", decorativeEffects: false }, null, 2) + "\n",
    );
    await page.getByRole("button", { name: "校验并保存" }).click();
    dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("heading", { name: "确认保存“外观主题”配置？" }).waitFor();
    await dialog.getByRole("button", { name: "确认提交" }).click();
    await dialog.waitFor({ state: "detached", timeout: 30_000 });
    await page.waitForFunction(
      () => document.querySelector("textarea.config-editor")?.value.includes('"defaultMode": "dark"') ?? false,
      null,
      { timeout: 15_000 },
    );
    const themeAfter = JSON.parse(mock.fileText("config/theme.json"));
    assert.deepEqual(themeAfter, { defaultMode: "dark", decorativeEffects: false });
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^config: update theme settings/);
    pass("config editor commits a validated theme config and reloads the new baseline");

    // 10. Audit branch: UI reads events that were written outside main.
    await page.goto("/admin/#/audit");
    await page.getByRole("heading", { name: "操作审计" }).waitFor();
    await page.locator(".audit-table").waitFor({ timeout: 20_000 });
    const auditText = await page.locator(".audit-table").innerText();
    assert.match(auditText, /onion-admin/);
    assert.match(auditText, /发布文章/);
    assert.match(auditText, /上传图片/);
    assert.match(auditText, /更新配置/);
    assert.match(auditText, /not-admin/);
    const auditFiles = mock.listFiles("system-audit").filter((filePath) => filePath.startsWith("audit/"));
    assert.ok(auditFiles.length >= 1);
    assert.ok((mock.fileText(auditFiles[0], "system-audit") ?? "").includes("auth.login"));
    assert.equal(mock.listFiles("main").some((filePath) => filePath.startsWith("audit/")), false);
    await page.screenshot({ path: path.join(evidenceDir, "audit.png"), fullPage: true });
    pass("audit UI shows login, publish, upload and config events; audit lives on a separate branch");

    // 11. CSRF / Origin guards, stale-base rejection, and idempotency.
    const missingCsrf = await page.evaluate(async () => {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return { status: response.status, body: await response.json() };
    });
    assert.equal(missingCsrf.status, 403);
    assert.equal(missingCsrf.body.error.code, "CSRF_FAILED");
    const wrongCsrf = await page.evaluate(async () => {
      const response = await fetch("/api/operations", {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": "wrong-token" },
        body: "{}",
      });
      return { status: response.status, body: await response.json() };
    });
    assert.equal(wrongCsrf.status, 403);
    assert.equal(wrongCsrf.body.error.code, "CSRF_FAILED");
    pass("state-changing API rejects missing or incorrect X-CSRF-Token");

    const cookieHeader = `onion_admin_session=${encodeURIComponent(sessionCookie.value)}`;
    const noOriginResponse = await fetch(`${worker.baseUrl}/api/validate`, {
      method: "POST",
      headers: {
        cookie: cookieHeader,
        "content-type": "application/json",
        "x-csrf-token": me.data.csrfToken,
      },
      body: "{}",
    });
    assert.equal(noOriginResponse.status, 403);
    assert.equal((await noOriginResponse.json()).error.code, "ORIGIN_MISMATCH");
    const evilOriginResponse = await fetch(`${worker.baseUrl}/api/validate`, {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        cookie: cookieHeader,
        "content-type": "application/json",
        "x-csrf-token": me.data.csrfToken,
      },
      body: "{}",
    });
    assert.equal(evilOriginResponse.status, 403);
    assert.equal((await evilOriginResponse.json()).error.code, "ORIGIN_MISMATCH");
    pass("mutation endpoints reject missing Origin and cross-origin requests even with a valid session and CSRF token");

    const staleBase = await page.evaluate(async (csrf) => {
      const response = await fetch("/api/validate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": csrf,
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({
          kind: "post.delete",
          id: "admin-e2e-post",
          baseHead: "0".repeat(40),
        }),
      });
      return { status: response.status, body: await response.json() };
    }, me.data.csrfToken);
    assert.equal(staleBase.status, 409);
    assert.equal(staleBase.body.error.code, "CONFLICT");
    pass("a stale baseHead is rejected with 409 CONFLICT before any commit is prepared");

    const idempotencyKey = randomUUID();
    const commitCountBeforeIdem = mock.listCommits(mock.workspaceBranch(), 100).length;
    const idempotency = await page.evaluate(
      async ({ key, csrf }) => {
        const snapshotResponse = await fetch("/api/bootstrap");
        const snapshot = await snapshotResponse.json();
        const operation = {
          kind: "post.save",
          id: "idempotency-e2e",
          data: {
            title: "幂等验收",
            date: "2026-12-25",
            description: "验证同一个幂等键不会重复提交。",
            category: "验收",
            tags: ["验收"],
            status: "draft",
            cover: "",
            sample: false,
          },
          body: "## 幂等\n\n同一操作只能产生一个提交。\n",
          baseHead: snapshot.data.head,
        };
        const send = async (operationToSend, commitMessage) => {
          const response = await fetch("/api/operations", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "x-csrf-token": csrf,
              "idempotency-key": key,
            },
            body: JSON.stringify({ operation: operationToSend, commitMessage }),
          });
          return { status: response.status, body: await response.json() };
        };
        const message = 'content: save draft "幂等验收" [idem]';
        const first = await send(operation, message);
        const replay = await send(operation, message);
        const changed = { ...operation, data: { ...operation.data, title: "幂等验收（不同内容）" } };
        const mismatch = await send(changed, message);
        return { snapshotHead: snapshot.data.head, first, replay, mismatch };
      },
      { key: idempotencyKey, csrf: me.data.csrfToken },
    );
    assert.equal(idempotency.first.status, 200);
    assert.equal(idempotency.first.body.ok, true);
    assert.equal(idempotency.replay.status, 200);
    assert.equal(idempotency.replay.body.data.commitSha, idempotency.first.body.data.commitSha);
    assert.equal(idempotency.replay.body.data.operationId, idempotencyKey);
    assert.equal(idempotency.mismatch.status, 409);
    assert.equal(idempotency.mismatch.body.error.code, "IDEMPOTENCY_KEY_REUSED");
    const commitCountAfterIdem = mock.listCommits(mock.workspaceBranch(), 100).length;
    assert.equal(commitCountAfterIdem, commitCountBeforeIdem + 1);
    assert.ok(mock.fileText("content/posts/idempotency-e2e.md"));
    topCommit = mock.listCommits(mock.workspaceBranch(), 1)[0];
    assert.match(topCommit.commit.message, /^content: save draft "幂等验收" \[idem\]/);
    pass("Idempotency-Key replay returns the original commit; reusing the key with different content is rejected");

    const noWorkflow = await page.evaluate(async (commitSha) => {
      const response = await fetch(`/api/build-status?commitSha=${encodeURIComponent(commitSha)}`);
      return { status: response.status, body: await response.json() };
    }, idempotency.first.body.data.commitSha);
    assert.equal(noWorkflow.status, 200);
    assert.equal(noWorkflow.body.data.state, "no-workflow");
    assert.match(noWorkflow.body.data.label, /尚未发现/);
    pass("build-status reports no-workflow honestly when the commit has no GitHub Actions run");

    // 12. Mobile layout: no horizontal page overflow, edit/preview tabs work.
    const mobilePage = await context.newPage();
    await mobilePage.setViewportSize({ width: 390, height: 844 });
    await mobilePage.goto("/admin/#/");
    await mobilePage.getByRole("heading", { name: "后台概览" }).waitFor();
    const dashboardOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(dashboardOverflow <= 1, `mobile dashboard overflows by ${dashboardOverflow}px`);
    await mobilePage.screenshot({ path: path.join(evidenceDir, "mobile-dashboard.png"), fullPage: true });
    await mobilePage.goto(`/admin/#/posts/${postSlug}`);
    await mobilePage.locator(".page-head h1", { hasText: postTitle }).waitFor();
    const editorOverflow = await mobilePage.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(editorOverflow <= 1, `mobile editor overflows by ${editorOverflow}px`);
    await mobilePage.getByRole("tab", { name: "预览" }).click();
    await mobilePage.locator(".editor-pane--preview").waitFor({ state: "visible" });
    assert.equal(await mobilePage.locator(".editor-pane--edit").isVisible(), false);
    await mobilePage.screenshot({ path: path.join(evidenceDir, "mobile-editor-preview.png"), fullPage: true });
    await mobilePage.close();
    pass("390px viewport has no horizontal overflow and editor preview tabs switch panes");

    // 13. Logout clears the server session and invalidates the old cookie.
    await page.goto("/admin/#/");
    await page.getByRole("heading", { name: "后台概览" }).waitFor();
    await page.getByRole("button", { name: "退出" }).click();
    await page.getByRole("heading", { name: "先证明你是管理员。" }).waitFor({ timeout: 20_000 });
    const cookiesAfterLogout = (await context.cookies()).filter((cookie) => cookie.name === "onion_admin_session");
    assert.equal(cookiesAfterLogout.length, 0);
    const meAfterLogout = await page.evaluate(async () => {
      const response = await fetch("/api/me");
      return { status: response.status, body: await response.json() };
    });
    assert.equal(meAfterLogout.status, 401);
    const oldCookieResponse = await fetch(`${worker.baseUrl}/api/me`, {
      headers: { cookie: cookieHeader },
    });
    assert.equal(oldCookieResponse.status, 401);
    const auditTextAfterLogout = mock
      .listFiles("system-audit")
      .filter((filePath) => filePath.startsWith("audit/"))
      .map((filePath) => mock.fileText(filePath, "system-audit") ?? "")
      .join("\n");
    assert.match(auditTextAfterLogout, /"action":"auth\.logout"/);
    pass("logout clears the session cookie, revokes the old session server-side, and records auth.logout");

    console.log(`\nAcceptance checks passed (${checks}). Unexpected console errors: ${consoleErrors.length}`);
    if (consoleErrors.length > 0) console.log(consoleErrors.join("\n"));
    assert.equal(consoleErrors.length, 0, "browser console should have no errors");
    assert.deepEqual(serverErrors, [], "no page request should return a 5xx response");
  } finally {
    await browser?.close().catch(() => undefined);
    await stopWorker(worker?.child);
    await mock.close().catch(() => undefined);
    await fs.rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }).catch(() => undefined);
  }
}

main().then(
  () => {
    console.log(`\nPhase 6/7 browser/Worker acceptance passed: ${checks} checks`);
  },
  (error) => {
    console.error("\nPhase 6/7 acceptance failed:");
    console.error(error);
    process.exitCode = 1;
  },
);
