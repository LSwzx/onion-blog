import { z } from "zod";
import type {
  AdminUser,
  AuditEvent,
  BuildStatusResult,
  OperationPreview,
  OperationRequest,
  OperationSuccess,
  PendingReview,
  SessionInfo,
  UploadRequest,
  UploadResult,
} from "../../shared/admin-contract";
import { AdminState } from "./admin-state";
import { createAuditEvent, enqueueAudit, flushAudit, readAuditEvents, recordAudit } from "./audit";
import {
  createOAuthSecrets,
  decryptToken,
  encryptToken,
  newOpaqueToken,
  nonceHash,
  parseAdminIds,
  sessionIdHash,
  stateHash,
  verifyCsrf,
} from "./auth";
import {
  commitPreparedChanges,
  findRecoverableOperation,
  prepareOperationOnCurrentHead,
} from "./commits";
import { Env, OAUTH_COOKIE, SESSION_COOKIE } from "./env";
import { GitHubClient, GitHubError, stripOperationTrailer } from "./github";
import {
  HttpError,
  appendSetCookie,
  base64ToBytes,
  errorResponse,
  jsonResponse,
  readCookie,
  serializeCookie,
  sha256Hex,
} from "./http";
import { validateAndPrepareImage, imageUploadPath } from "./images";
import { parseOperationRequest } from "./operations";
import { RepositoryDataError } from "./repository";
import {
  PENDING_BRANCH,
  ensureReviewPullRequest,
  getActiveReview,
  loadWorkspaceSnapshot,
} from "./review";

export { AdminState };

type StateStub = DurableObjectStub<AdminState>;

interface AuthContext {
  sessionIdHash: string;
  userId: number;
  login: string;
  avatarUrl: string;
  csrfToken: string;
  expiresAt: number;
  token: string;
  github: GitHubClient;
}

const UID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COMMIT_SHA = /^[0-9a-f]{40}$/i;

function stateFor(env: Env): StateStub {
  return env.ADMIN_STATE.get(env.ADMIN_STATE.idFromName("admin"));
}

function cookieSecure(env: Env): boolean {
  return env.COOKIE_SECURE !== "false";
}

function oauthConfigured(env: Env): boolean {
  return Boolean(
    env.GITHUB_APP_CLIENT_ID &&
      env.GITHUB_APP_CLIENT_SECRET &&
      env.SESSION_ENCRYPTION_KEY &&
      env.ADMIN_GITHUB_IDS &&
      parseAdminIds(env.ADMIN_GITHUB_IDS).size > 0,
  );
}

function sessionCookie(env: Env, value: string, maxAge: number): string {
  return serializeCookie(SESSION_COOKIE, value, {
    maxAge,
    path: "/",
    secure: cookieSecure(env),
    httpOnly: true,
    sameSite: "Lax",
  });
}

function oauthCookie(env: Env, value: string, maxAge: number): string {
  return serializeCookie(OAUTH_COOKIE, value, {
    maxAge,
    path: "/auth",
    secure: cookieSecure(env),
    httpOnly: true,
    sameSite: "Lax",
  });
}

function redirectWithCookies(location: string, cookies: string[] = []): Response {
  const headers = new Headers({
    location,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}

function loginErrorRedirect(code: string, cookies: string[] = []): Response {
  return redirectWithCookies(`/admin/?auth_error=${encodeURIComponent(code)}`, cookies);
}

async function requestIpHash(request: Request): Promise<string> {
  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local";
  return sha256Hex(`ip:${ip}`);
}

async function enforceRateLimit(
  state: StateStub,
  bucket: string,
  limit: number,
  windowSec: number,
): Promise<void> {
  const now = Date.now();
  const result = await state.checkRateLimit(bucket, limit, windowSec * 1000, now);
  if (!result.allowed) {
    const retryAfter = Math.max(1, Math.ceil((result.resetAt - now) / 1000));
    throw new HttpError(429, "RATE_LIMITED", "操作过于频繁，请稍后再试。", {
      retryable: true,
      headers: { "retry-after": String(retryAfter) },
    });
  }
}

async function readJsonBody(request: Request, maxChars = 6_000_000): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxChars * 2) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "请求体过大");
  }
  const text = await request.text();
  if (text.length > maxChars) {
    throw new HttpError(413, "PAYLOAD_TOO_LARGE", "请求体过大");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, "INVALID_JSON", "请求体不是有效的 JSON");
  }
}

async function authenticate(request: Request, env: Env, state: StateStub): Promise<AuthContext | null> {
  const sessionId = readCookie(request, SESSION_COOKIE);
  if (!sessionId) {
    return null;
  }
  const idHash = await sessionIdHash(sessionId);
  const session = await state.getSession(idHash, Date.now());
  if (!session) {
    return null;
  }

  if (!parseAdminIds(env.ADMIN_GITHUB_IDS).has(session.userId)) {
    await state.deleteSession(idHash);
    return null;
  }

  let token: string;
  try {
    token = await decryptToken(session.encryptedToken, env);
  } catch {
    await state.deleteSession(idHash);
    return null;
  }

  return {
    sessionIdHash: idHash,
    userId: session.userId,
    login: session.login,
    avatarUrl: session.avatarUrl,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    token,
    github: new GitHubClient({
      token,
      repository: env.GITHUB_REPOSITORY,
      branch: env.GITHUB_BRANCH,
      apiBase: env.GITHUB_API_BASE,
    }),
  };
}

async function requireAuth(request: Request, env: Env, state: StateStub): Promise<AuthContext> {
  const context = await authenticate(request, env, state);
  if (!context) {
    throw new HttpError(401, "AUTH_REQUIRED", "需要先使用管理员 GitHub 账号登录。");
  }
  return context;
}

function assertSameOrigin(request: Request, url: URL): void {
  const origin = request.headers.get("origin");
  if (!origin || origin !== url.origin) {
    throw new HttpError(403, "ORIGIN_MISMATCH", "请求来源校验失败");
  }
}

function requireMutationGuard(request: Request, url: URL, auth: AuthContext): void {
  assertSameOrigin(request, url);
  if (!verifyCsrf(request, auth.csrfToken)) {
    throw new HttpError(403, "CSRF_FAILED", "CSRF 校验失败，请刷新页面后重试。");
  }
}

function requireIdempotencyKey(request: Request): string {
  const key = request.headers.get("idempotency-key")?.trim().toLowerCase() ?? "";
  if (!UID.test(key)) {
    throw new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "请求缺少有效的 Idempotency-Key");
  }
  return key;
}

function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof GitHubError) {
    return new HttpError(
      502,
      error.rateLimited ? "GITHUB_RATE_LIMITED" : "GITHUB_REQUEST_FAILED",
      error.rateLimited
        ? "GitHub API 当前被限流，请稍后重试。"
        : "GitHub API 请求失败，请稍后重试或检查 GitHub App 权限。",
      { retryable: error.retryable, details: [error.apiMessage] },
    );
  }
  if (error instanceof RepositoryDataError) {
    return new HttpError(500, "REPOSITORY_DATA_INVALID", "仓库内容未通过校验，无法完成此操作。");
  }
  return new HttpError(500, "INTERNAL", "服务器内部错误，请稍后重试。");
}

function handleError(error: unknown, requestId?: string): Response {
  const httpError = toHttpError(error);
  if (httpError.status >= 500 && !(error instanceof RepositoryDataError)) {
    console.error(
      "Admin API error",
      httpError.code,
      error instanceof Error ? error.message : "unknown",
    );
  }
  let response = errorResponse(httpError.code, httpError.message, httpError.status, {
    retryable: httpError.retryable,
    details: httpError.details,
    requestId: requestId ?? httpError.requestId,
  });
  if (httpError.headers) {
    const headers = new Headers(response.headers);
    new Headers(httpError.headers).forEach((value, key) => headers.set(key, value));
    response = new Response(response.body, { status: response.status, headers });
  }
  return response;
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/" || url.pathname === "/admin") {
        return redirectWithCookies(url.pathname === "/" ? "/admin/" : `${url.origin}/admin/`);
      }
      if (url.pathname.startsWith("/api/")) {
        return await handleApi(request, env, url);
      }
      if (url.pathname.startsWith("/auth/")) {
        return await handleAuth(request, env, url);
      }
      return await serveAsset(request, env);
    } catch (error) {
      return handleError(error);
    }
  },
} satisfies ExportedHandler<Env>;

// ---- Admin static assets and security headers ----

const ADMIN_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

async function serveAsset(request: Request, env: Env): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  const headers = new Headers(asset.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if ((headers.get("content-type") ?? "").includes("text/html")) {
    headers.set("content-security-policy", ADMIN_CSP);
    headers.set("cache-control", "no-store");
  }
  return new Response(asset.body, { status: asset.status, headers });
}

// ---- OAuth: GitHub App user authorization with PKCE + state + nonce binding ----

async function handleAuth(request: Request, env: Env, url: URL): Promise<Response> {
  const state = stateFor(env);
  if (url.pathname === "/auth/login" && request.method === "GET") {
    return handleLogin(request, env, state, url);
  }
  if (url.pathname === "/auth/callback" && request.method === "GET") {
    return handleCallback(request, env, state, url);
  }
  if (url.pathname === "/auth/logout" && request.method === "POST") {
    return handleLogout(request, env, state, url);
  }
  throw new HttpError(404, "NOT_FOUND", "未知认证入口");
}

async function handleLogin(request: Request, env: Env, state: StateStub, url: URL): Promise<Response> {
  if (!oauthConfigured(env)) {
    throw new HttpError(
      503,
      "OAUTH_NOT_CONFIGURED",
      "GitHub App OAuth 尚未配置。请设置 Worker Secrets 与管理员 allowlist。",
    );
  }
  const ipHash = await requestIpHash(request);
  await enforceRateLimit(state, `oauth-login:${ipHash}`, 30, 600);

  const secrets = await createOAuthSecrets();
  const now = Date.now();
  const redirectUri = `${url.origin}/auth/callback`;
  await state.createOAuthState(
    await stateHash(secrets.state),
    await nonceHash(secrets.nonce),
    secrets.verifier,
    redirectUri,
    now + 10 * 60 * 1000,
    now,
  );

  const authorizeUrl = new URL("/login/oauth/authorize", env.GITHUB_OAUTH_BASE);
  authorizeUrl.searchParams.set("client_id", env.GITHUB_APP_CLIENT_ID);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("state", secrets.state);
  authorizeUrl.searchParams.set("code_challenge", secrets.challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  const response = new Response(null, {
    status: 302,
    headers: {
      location: authorizeUrl.toString(),
      "cache-control": "no-store",
    },
  });
  return appendSetCookie(response, oauthCookie(env, secrets.nonce, 600));
}

async function handleCallback(request: Request, env: Env, state: StateStub, url: URL): Promise<Response> {
  const clearOauthCookie = oauthCookie(env, "", 0);
  if (!oauthConfigured(env)) {
    return loginErrorRedirect("oauth_not_configured", [clearOauthCookie]);
  }

  const ipHash = await requestIpHash(request);
  await enforceRateLimit(state, `oauth-callback:${ipHash}`, 60, 600);

  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const stateValue = url.searchParams.get("state");
  const nonce = readCookie(request, OAUTH_COOKIE);

  if (error || !code || !stateValue || !nonce) {
    await enqueueAudit(
      state,
      createAuditEvent({
        actorGitHubId: null,
        actorLogin: null,
        action: "auth.login",
        objectType: "session",
        objectId: "admin",
        result: "failure",
        errorCode: error ? "oauth_denied" : "invalid_request",
      }),
    );
    return loginErrorRedirect("oauth_cancelled", [clearOauthCookie]);
  }

  const saved = await state.consumeOAuthState(
    await stateHash(stateValue),
    await nonceHash(nonce),
    Date.now(),
  );
  if (!saved) {
    await enqueueAudit(
      state,
      createAuditEvent({
        actorGitHubId: null,
        actorLogin: null,
        action: "auth.login",
        objectType: "session",
        objectId: "admin",
        result: "failure",
        errorCode: "invalid_state",
      }),
    );
    return loginErrorRedirect("invalid_state", [clearOauthCookie]);
  }

  let tokenPayload: {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  try {
    const body = new URLSearchParams({
      client_id: env.GITHUB_APP_CLIENT_ID,
      client_secret: env.GITHUB_APP_CLIENT_SECRET,
      code,
      redirect_uri: saved.redirectUri,
      code_verifier: saved.verifier,
    });
    const tokenResponse = await fetch(new URL("/login/oauth/access_token", env.GITHUB_OAUTH_BASE), {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "onion-blog-admin",
      },
      body,
    });
    tokenPayload = tokenResponse.ok
      ? ((await tokenResponse.json()) as typeof tokenPayload)
      : { error: `http_${tokenResponse.status}` };
  } catch {
    tokenPayload = { error: "network" };
  }

  if (!tokenPayload.access_token) {
    await enqueueAudit(
      state,
      createAuditEvent({
        actorGitHubId: null,
        actorLogin: null,
        action: "auth.login",
        objectType: "session",
        objectId: "admin",
        result: "failure",
        errorCode: tokenPayload.error ?? "token_exchange_failed",
      }),
    );
    return loginErrorRedirect("token_exchange_failed", [clearOauthCookie]);
  }

  const github = new GitHubClient({
    token: tokenPayload.access_token,
    repository: env.GITHUB_REPOSITORY,
    branch: env.GITHUB_BRANCH,
    apiBase: env.GITHUB_API_BASE,
  });

  let user: { id: number; login: string; avatar_url?: string };
  try {
    const userResponse = await fetch(
      new URL("/user", env.GITHUB_API_BASE.replace(/\/+$/, "")),
      {
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${tokenPayload.access_token}`,
          "user-agent": "onion-blog-admin",
        },
      },
    );
    if (!userResponse.ok) {
      throw new Error("user fetch failed");
    }
    user = (await userResponse.json()) as { id: number; login: string; avatar_url?: string };
  } catch {
    await enqueueAudit(
      state,
      createAuditEvent({
        actorGitHubId: null,
        actorLogin: null,
        action: "auth.login",
        objectType: "session",
        objectId: "admin",
        result: "failure",
        errorCode: "user_lookup_failed",
      }),
    );
    return loginErrorRedirect("user_lookup_failed", [clearOauthCookie]);
  }

  if (!parseAdminIds(env.ADMIN_GITHUB_IDS).has(user.id)) {
    await enqueueAudit(
      state,
      createAuditEvent({
        actorGitHubId: user.id,
        actorLogin: user.login,
        action: "auth.login",
        objectType: "session",
        objectId: "admin",
        result: "denied",
        errorCode: "not_allowed",
      }),
    );
    return loginErrorRedirect("not_allowed", [clearOauthCookie]);
  }

  const now = Date.now();
  const maxSession = Number.parseInt(env.SESSION_TTL_SECONDS || "28800", 10);
  const tokenLifetime = Math.max(60, Number(tokenPayload.expires_in ?? 28800));
  const ttlSeconds = Math.max(60, Math.min(Number.isFinite(maxSession) ? maxSession : 28800, tokenLifetime));
  const expiresAt = now + ttlSeconds * 1000;
  const sessionId = newOpaqueToken();
  const csrfToken = newOpaqueToken();
  const idHash = await sessionIdHash(sessionId);

  const oldSession = readCookie(request, SESSION_COOKIE);
  if (oldSession) {
    await state.deleteSession(await sessionIdHash(oldSession));
  }
  await state.createSession(
    {
      idHash,
      userId: user.id,
      login: user.login,
      avatarUrl: user.avatar_url ?? "",
      encryptedToken: await encryptToken(tokenPayload.access_token, env),
      csrfToken,
      createdAt: now,
      expiresAt,
    },
    now,
  );

  await recordAudit(
    env,
    github,
    state,
    createAuditEvent({
      actorGitHubId: user.id,
      actorLogin: user.login,
      action: "auth.login",
      objectType: "session",
      objectId: "admin",
      result: "success",
    }),
  );

  const response = redirectWithCookies("/admin/", [
    oauthCookie(env, "", 0),
    sessionCookie(env, sessionId, ttlSeconds),
  ]);
  return response;
}

async function handleLogout(request: Request, env: Env, state: StateStub, url: URL): Promise<Response> {
  const auth = await requireAuth(request, env, state);
  requireMutationGuard(request, url, auth);
  await state.deleteSession(auth.sessionIdHash);
  try {
    await recordAudit(
      env,
      auth.github,
      state,
      createAuditEvent({
        actorGitHubId: auth.userId,
        actorLogin: auth.login,
        action: "auth.logout",
        objectType: "session",
        objectId: "admin",
        result: "success",
      }),
    );
  } catch {
    // Logout must succeed locally even if the audit branch is unavailable.
  }
  const response = jsonResponse({ loggedOut: true });
  return appendSetCookie(response, sessionCookie(env, "", 0));
}

// ---- API ----

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const state = stateFor(env);

  if (url.pathname === "/api/health" && request.method === "GET") {
    return jsonResponse({ service: "onion-blog-admin", oauthConfigured: oauthConfigured(env) });
  }
  if (url.pathname === "/api/me" && request.method === "GET") {
    const auth = await requireAuth(request, env, state);
    const data: SessionInfo = {
      user: { id: auth.userId, login: auth.login, avatarUrl: auth.avatarUrl } satisfies AdminUser,
      csrfToken: auth.csrfToken,
      expiresAt: new Date(auth.expiresAt).toISOString(),
      repository: env.GITHUB_REPOSITORY,
      branch: env.GITHUB_BRANCH,
    };
    return jsonResponse(data);
  }
  if (url.pathname === "/api/bootstrap" && request.method === "GET") {
    const auth = await requireAuth(request, env, state);
    return jsonResponse(await loadWorkspaceSnapshot(auth.github));
  }
  if (url.pathname === "/api/audit" && request.method === "GET") {
    const auth = await requireAuth(request, env, state);
    await flushAudit(env, auth.github, state);
    return jsonResponse(await readAuditEvents(auth.github, env, 120));
  }
  if (url.pathname === "/api/build-status" && request.method === "GET") {
    const auth = await requireAuth(request, env, state);
    return jsonResponse(await getBuildStatus(auth.github, url.searchParams.get("commitSha") ?? ""));
  }
  if (url.pathname === "/api/media" && request.method === "GET") {
    const auth = await requireAuth(request, env, state);
    return await getMedia(auth.github, url.searchParams.get("path") ?? "");
  }
  if (url.pathname === "/api/validate" && request.method === "POST") {
    const auth = await requireAuth(request, env, state);
    requireMutationGuard(request, url, auth);
    await enforceRateLimit(state, `validate:${auth.userId}`, 120, 60);
    const body = await readJsonBody(request);
    const operation = parseOperationRequest(body);
    const key = request.headers.get("idempotency-key")?.trim().toLowerCase() || crypto.randomUUID();
    if (!UID.test(key)) {
      throw new HttpError(400, "IDEMPOTENCY_KEY_REQUIRED", "Idempotency-Key 不是有效的 UUID");
    }
    const snapshot = await loadWorkspaceSnapshot(auth.github);
    const prepared = await prepareOperationOnCurrentHead(auth.github, operation, snapshot, auth.userId, key);
    const preview: OperationPreview = {
      commitMessage: prepared.message,
      summary: prepared.summary,
      changes: prepared.changes.map((change) => change.path),
    };
    return jsonResponse(preview);
  }
  if (url.pathname === "/api/operations" && request.method === "POST") {
    return await handleOperation(request, env, state, url);
  }
  if (url.pathname === "/api/uploads" && request.method === "POST") {
    return await handleUpload(request, env, state, url);
  }

  throw new HttpError(404, "NOT_FOUND", "未知 API 路径");
}

function operationDescriptor(operation: OperationRequest): {
  action: string;
  objectType: string;
  objectId: string;
} {
  switch (operation.kind) {
    case "post.save":
      return { action: "post.save", objectType: "post", objectId: operation.id };
    case "post.delete":
      return { action: "post.delete", objectType: "post", objectId: operation.id };
    case "project.save":
      return { action: "project.save", objectType: "project", objectId: operation.id };
    case "project.delete":
      return { action: "project.delete", objectType: "project", objectId: operation.id };
    case "friends.save":
      return { action: "friends.update", objectType: "friends", objectId: "content/friends.json" };
    case "navigation.save":
      return { action: "navigation.update", objectType: "navigation", objectId: "content/navigation.json" };
    case "config.save":
      return { action: "config.update", objectType: "config", objectId: operation.name };
    case "trash.restore":
      return { action: "trash.restore", objectType: "trash", objectId: operation.trashId };
    case "trash.purge":
      return { action: "trash.purge", objectType: "trash", objectId: operation.trashId };
  }
}

function normalizeCommitMessage(input: unknown, fallback: string): string {
  if (input === undefined || input === null) {
    return fallback;
  }
  if (typeof input !== "string") {
    throw new HttpError(422, "INVALID_COMMIT_MESSAGE", "提交信息必须是字符串");
  }
  const cleaned = input.replace(/\r\n/g, "\n").replace(/\0/g, "").trim();
  if (!cleaned) {
    return fallback;
  }
  if (cleaned.length > 500) {
    throw new HttpError(422, "INVALID_COMMIT_MESSAGE", "提交信息不能超过 500 个字符");
  }
  return cleaned;
}

function commitTargetFor(snapshot: { branch: string }, github: GitHubClient): {
  branch: string;
  createBranch: boolean;
} {
  if (snapshot.branch === github.branch) {
    return { branch: PENDING_BRANCH, createBranch: true };
  }
  return { branch: snapshot.branch, createBranch: false };
}

async function reviewAfterCommit(
  github: GitHubClient,
  branch: string,
  message: string,
): Promise<PendingReview> {
  try {
    const pullRequest = await ensureReviewPullRequest(github, stripOperationTrailer(message));
    return {
      branch,
      pullRequestNumber: pullRequest.number,
      pullRequestUrl: pullRequest.html_url,
    };
  } catch (error) {
    // The commit is already safely on the review branch. Surface the pending
    // branch even if opening/updating the PR is temporarily unavailable.
    console.error(
      "Review PR unavailable",
      error instanceof GitHubError ? `${error.status}: ${error.apiMessage}` : "unknown",
    );
    return { branch, pullRequestNumber: null, pullRequestUrl: null };
  }
}

async function pendingForBranch(
  github: GitHubClient,
  branch: string,
): Promise<PendingReview | undefined> {
  if (branch === github.branch) return undefined;
  const review = await loadWorkspaceSnapshot(github);
  return review.pendingReview ?? { branch, pullRequestNumber: null, pullRequestUrl: null };
}

async function handleOperation(
  request: Request,
  env: Env,
  state: StateStub,
  url: URL,
): Promise<Response> {
  const auth = await requireAuth(request, env, state);
  requireMutationGuard(request, url, auth);
  await enforceRateLimit(state, `operations:${auth.userId}`, 90, 60);
  const key = requireIdempotencyKey(request);
  const body = await readJsonBody(request);

  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "INVALID_REQUEST", "请求体格式无效");
  }
  const envelope = body as { operation?: unknown; commitMessage?: unknown };
  const operation = parseOperationRequest(envelope.operation);
  const payloadHash = await sha256Hex(
    JSON.stringify({ operation, commitMessage: envelope.commitMessage ?? null }),
  );
  const now = Date.now();
  const begin = await state.beginOperation(key, payloadHash, now);
  let owned = false;
  let preparedAudit = operationDescriptor(operation);
  let result: OperationSuccess | null = null;

  try {
    if (begin.state === "mismatch") {
      throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "同一个幂等键被用于了不同的提交内容", {
        retryable: false,
      });
    }
    if (begin.state === "in_progress") {
      throw new HttpError(409, "OPERATION_IN_PROGRESS", "相同操作正在处理中，请稍后重试。", {
        retryable: true,
        requestId: key,
      });
    }
    if (begin.state === "completed") {
      return jsonResponse(JSON.parse(begin.resultJson) as OperationSuccess);
    }

    owned = begin.state === "new" || begin.state === "retry";

    if (begin.state === "retry") {
      const recovered = await findRecoverableOperation(auth.github, key);
      if (recovered) {
        const pendingReview = await pendingForBranch(auth.github, recovered.branch);
        result = {
          operationId: key,
          commitSha: recovered.commitSha,
          newHead: recovered.newHead,
          message: recovered.message,
          changes: [],
          auditQueued: true,
          ...(pendingReview ? { pendingReview } : {}),
        };
        await state.finishOperation(key, "succeeded", JSON.stringify(result), null, Date.now());
        owned = false;
        await recordAudit(
          env,
          auth.github,
          state,
          createAuditEvent({
            actorGitHubId: auth.userId,
            actorLogin: auth.login,
            action: preparedAudit.action,
            objectType: preparedAudit.objectType,
            objectId: preparedAudit.objectId,
            result: "success",
            commitSha: recovered.commitSha,
            requestId: key,
          }),
        );
        return jsonResponse(result);
      }
    }

    const snapshot = await loadWorkspaceSnapshot(auth.github);
    const prepared = await prepareOperationOnCurrentHead(auth.github, operation, snapshot, auth.userId, key);
    preparedAudit = {
      action: prepared.auditAction,
      objectType: prepared.objectType,
      objectId: prepared.objectId,
    };
    const message = normalizeCommitMessage(envelope.commitMessage, prepared.message);
    const target = commitTargetFor(snapshot, auth.github);
    const commitSha = await commitPreparedChanges(
      auth.github,
      snapshot.head,
      prepared.changes,
      message,
      key,
      target,
    );
    const pendingReview = await reviewAfterCommit(auth.github, target.branch, message);

    result = {
      operationId: key,
      commitSha,
      newHead: commitSha,
      message: stripOperationTrailer(message),
      changes: prepared.changes.map((change) => change.path),
      auditQueued: true,
      pendingReview,
    };
    await state.finishOperation(key, "succeeded", JSON.stringify(result), null, Date.now());
    owned = false;

    await recordAudit(
      env,
      auth.github,
      state,
      createAuditEvent({
        actorGitHubId: auth.userId,
        actorLogin: auth.login,
        action: preparedAudit.action,
        objectType: preparedAudit.objectType,
        objectId: preparedAudit.objectId,
        result: "success",
        commitSha,
        requestId: key,
      }),
    );
    return jsonResponse(result);
  } catch (rawError) {
    const httpError = toHttpError(rawError);
    if (owned) {
      await state.finishOperation(
        key,
        "failed",
        null,
        JSON.stringify({ code: httpError.code, message: httpError.message }),
        Date.now(),
      );
    }
    if (httpError.code !== "IDEMPOTENCY_KEY_REUSED" && httpError.code !== "OPERATION_IN_PROGRESS") {
      await recordAudit(
        env,
        auth.github,
        state,
        createAuditEvent({
          actorGitHubId: auth.userId,
          actorLogin: auth.login,
          action: preparedAudit.action,
          objectType: preparedAudit.objectType,
          objectId: preparedAudit.objectId,
          result: "failure",
          requestId: key,
          errorCode: httpError.code,
        }),
      ).catch(() => false);
    }
    throw httpError;
  }
}

const uploadRequestSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.string().trim().min(3).max(80),
  dataBase64: z.string().min(1),
  originalBytes: z.number().int().positive(),
  alt: z.string().max(300).optional(),
  baseHead: z.string().regex(COMMIT_SHA),
});

async function handleUpload(
  request: Request,
  env: Env,
  state: StateStub,
  url: URL,
): Promise<Response> {
  const auth = await requireAuth(request, env, state);
  requireMutationGuard(request, url, auth);
  await enforceRateLimit(state, `uploads:${auth.userId}`, 20, 60);
  const key = requireIdempotencyKey(request);
  const raw = await readJsonBody(request, 8_000_000);
  const parsedResult = uploadRequestSchema.safeParse(raw);
  if (!parsedResult.success) {
    throw new HttpError(422, "VALIDATION_FAILED", "上传请求参数无效", {
      details: parsedResult.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  const upload = parsedResult.data as UploadRequest;
  const payloadHash = await sha256Hex(JSON.stringify(upload));
  const begin = await state.beginOperation(key, payloadHash, Date.now());
  let owned = false;
  if (begin.state === "mismatch") {
    throw new HttpError(409, "IDEMPOTENCY_KEY_REUSED", "同一个幂等键被用于了不同的上传内容", { retryable: false });
  }
  if (begin.state === "in_progress") {
    throw new HttpError(409, "OPERATION_IN_PROGRESS", "相同上传正在处理中，请稍后重试。", {
      retryable: true,
      requestId: key,
    });
  }
  if (begin.state === "completed") {
    return jsonResponse(JSON.parse(begin.resultJson) as UploadResult);
  }
  owned = begin.state === "new" || begin.state === "retry";

  try {
    const bytes = base64ToBytes(upload.dataBase64);
    const image = await validateAndPrepareImage({
      fileName: upload.fileName,
      mimeType: upload.mimeType,
      bytes,
      originalBytes: upload.originalBytes,
    });
    const destination = imageUploadPath(image);

    if (begin.state === "retry") {
      const recovered = await findRecoverableOperation(auth.github, key);
      if (recovered) {
        const pendingReview = await pendingForBranch(auth.github, recovered.branch);
        const result: UploadResult = {
          url: destination.url,
          repositoryPath: destination.repositoryPath,
          format: image.format,
          originalBytes: image.originalBytes,
          storedBytes: image.storedBytes,
          savedBytes: image.originalBytes - image.storedBytes,
          sha256: image.sha256,
          commitSha: recovered.commitSha,
          newHead: recovered.newHead,
          message: recovered.message,
          auditQueued: true,
          operationId: key,
          ...(pendingReview ? { pendingReview } : {}),
        };
        await state.finishOperation(key, "succeeded", JSON.stringify(result), null, Date.now());
        owned = false;
        await recordAudit(
          env,
          auth.github,
          state,
          createAuditEvent({
            actorGitHubId: auth.userId,
            actorLogin: auth.login,
            action: "asset.upload",
            objectType: "image",
            objectId: result.url,
            result: "success",
            commitSha: recovered.commitSha,
            requestId: key,
          }),
        );
        return jsonResponse(result);
      }
    }

    const review = await getActiveReview(auth.github);
    const target = review
      ? { branch: review.branch, createBranch: false }
      : { branch: PENDING_BRANCH, createBranch: true };
    const latestHead = review?.head ?? (await auth.github.getBranchHead());
    let effectiveBaseHead = upload.baseHead;
    if (latestHead !== upload.baseHead) {
      let canAdvance = false;
      try {
        canAdvance =
          (await auth.github.isAncestor(upload.baseHead, latestHead)) &&
          (await auth.github.pathsUnchangedBetween(upload.baseHead, latestHead, [
            destination.repositoryPath,
          ]));
      } catch {
        canAdvance = false;
      }
      if (!canAdvance) {
        throw new HttpError(409, "CONFLICT", "工作区已更新，请重新加载后再上传图片。", {
          retryable: false,
          details: [`remoteHead=${latestHead}`, `baseHead=${upload.baseHead}`],
        });
      }
      effectiveBaseHead = latestHead;
    }

    const message = `asset: upload ${JSON.stringify(upload.fileName.replace(/\s+/g, " ").trim())}`;
    const commitSha = await commitPreparedChanges(
      auth.github,
      effectiveBaseHead,
      [{ path: destination.repositoryPath, content: image.bytes }],
      message,
      key,
      target,
    );
    const pendingReview = await reviewAfterCommit(auth.github, target.branch, message);
    const result: UploadResult = {
      url: destination.url,
      repositoryPath: destination.repositoryPath,
      format: image.format,
      originalBytes: image.originalBytes,
      storedBytes: image.storedBytes,
      savedBytes: image.originalBytes - image.storedBytes,
      sha256: image.sha256,
      commitSha,
      newHead: commitSha,
      message,
      auditQueued: true,
      operationId: key,
      pendingReview,
    };
    await state.finishOperation(key, "succeeded", JSON.stringify(result), null, Date.now());
    owned = false;
    await recordAudit(
      env,
      auth.github,
      state,
      createAuditEvent({
        actorGitHubId: auth.userId,
        actorLogin: auth.login,
        action: "asset.upload",
        objectType: "image",
        objectId: result.url,
        result: "success",
        commitSha,
        requestId: key,
      }),
    );
    return jsonResponse(result);
  } catch (rawError) {
    const httpError = toHttpError(rawError);
    if (owned) {
      await state.finishOperation(
        key,
        "failed",
        null,
        JSON.stringify({ code: httpError.code, message: httpError.message }),
        Date.now(),
      );
    }
    if (httpError.code !== "IDEMPOTENCY_KEY_REUSED" && httpError.code !== "OPERATION_IN_PROGRESS") {
      await recordAudit(
        env,
        auth.github,
        state,
        createAuditEvent({
          actorGitHubId: auth.userId,
          actorLogin: auth.login,
          action: "asset.upload",
          objectType: "image",
          objectId: upload.fileName,
          result: "failure",
          requestId: key,
          errorCode: httpError.code,
        }),
      ).catch(() => false);
    }
    throw httpError;
  }
}

// ---- Read helpers ----

async function getBuildStatus(github: GitHubClient, commitSha: string): Promise<BuildStatusResult> {
  if (!COMMIT_SHA.test(commitSha)) {
    throw new HttpError(400, "INVALID_COMMIT_SHA", "commitSha 无效");
  }
  const checkedAt = new Date().toISOString();
  const runs = await github.getWorkflowRunsForHead(commitSha);
  if (runs.length === 0) {
    return {
      state: "no-workflow",
      label: "尚未发现关联的 GitHub Actions 运行（可能仍在排队或尚未配置部署工作流）",
      commitSha,
      checkedAt,
    };
  }
  const run = [...runs].sort((a, b) => b.id - a.id)[0]!;
  let state: BuildStatusResult["state"];
  let label: string;

  if (run.status === "completed") {
    const conclusion = run.conclusion ?? "unknown";
    if (conclusion === "success") {
      state = "success";
      label = "GitHub Pages 部署工作流已完成";
    } else if (conclusion === "cancelled") {
      state = "cancelled";
      label = "部署工作流已取消";
    } else if (["failure", "timed_out", "startup_failure", "action_required"].includes(conclusion)) {
      state = "failure";
      label = "部署工作流失败，请打开运行详情查看日志";
    } else {
      state = "unknown";
      label = `工作流结束，结论：${conclusion}`;
    }
  } else if (run.status === "in_progress") {
    state = "in_progress";
    label = "GitHub Actions 正在构建与部署";
  } else if (["queued", "waiting", "requested", "pending"].includes(run.status)) {
    state = "queued";
    label = "已进入 GitHub Actions 队列";
  } else {
    state = "unknown";
    label = `工作流状态：${run.status}`;
  }

  return {
    state,
    label,
    commitSha,
    runId: run.id,
    url: run.html_url,
    conclusion: run.conclusion,
    checkedAt,
  };
}

function mediaContentType(extension: string): string | null {
  switch (extension.toLowerCase()) {
    case "svg":
      return "image/svg+xml";
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "avif":
      return "image/avif";
    default:
      return null;
  }
}

async function getMedia(github: GitHubClient, mediaPath: string): Promise<Response> {
  const allowed = /^\/(?:images|uploads)\/[A-Za-z0-9._/-]+$/.test(mediaPath);
  if (!allowed || mediaPath.includes("..") || mediaPath.includes("//") || mediaPath.endsWith("/")) {
    throw new HttpError(422, "INVALID_MEDIA_PATH", "图片路径不在允许的媒体目录中");
  }
  const extension = mediaPath.split(".").pop() ?? "";
  const contentType = mediaContentType(extension);
  if (!contentType) {
    throw new HttpError(415, "UNSUPPORTED_MEDIA", "不支持预览该文件类型");
  }

  const review = await getActiveReview(github);
  const head = review?.head ?? (await github.getBranchHead());
  const commit = await github.getCommit(head);
  const tree = await github.getTree(commit.tree.sha);
  const entry = tree.tree.find((candidate) => candidate.path === `public${mediaPath}`);
  if (!entry) {
    throw new HttpError(404, "NOT_FOUND", "仓库中找不到这个媒体文件");
  }
  const bytes = await github.getBlobBytes(entry.sha);
  const headers = new Headers({
    "content-type": contentType,
    "cache-control": "private, max-age=30",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  });
  return new Response(bytes, { status: 200, headers });
}
