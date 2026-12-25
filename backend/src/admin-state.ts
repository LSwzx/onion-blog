import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export interface OAuthStateRecord {
  verifier: string;
  redirectUri: string;
  expiresAt: number;
}

export interface SessionRecord {
  idHash: string;
  userId: number;
  login: string;
  avatarUrl: string;
  encryptedToken: string;
  csrfToken: string;
  createdAt: number;
  expiresAt: number;
}

export type BeginOperationResult =
  | { state: "new" }
  | { state: "in_progress" }
  | { state: "mismatch" }
  | { state: "completed"; resultJson: string }
  | { state: "retry" };

export interface AuditOutboxRow {
  id: string;
  eventJson: string;
  createdAt: number;
  attempts: number;
}

interface OAuthRow extends Record<string, SqlStorageValue> {
  nonce_hash: string;
  verifier: string;
  redirect_uri: string;
  expires_at: number;
}

interface SessionRow extends Record<string, SqlStorageValue> {
  id_hash: string;
  user_id: number;
  login: string;
  avatar_url: string;
  encrypted_token: string;
  csrf_token: string;
  created_at: number;
  expires_at: number;
}

interface OperationRow extends Record<string, SqlStorageValue> {
  idempotency_key: string;
  payload_hash: string;
  status: string;
  result_json: string | null;
  updated_at: number;
}

/**
 * One strongly consistent object for the single administrator.
 * It holds short-lived security state only; content and audit live in Git.
 */
export class AdminState extends DurableObject<Env> {
  private readonly sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS oauth_states (
        state_hash TEXT PRIMARY KEY,
        nonce_hash TEXT NOT NULL,
        verifier TEXT NOT NULL,
        redirect_uri TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        login TEXT NOT NULL,
        avatar_url TEXT NOT NULL,
        encrypted_token TEXT NOT NULL,
        csrf_token TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS rate_limits (
        bucket TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS operations (
        idempotency_key TEXT PRIMARY KEY,
        payload_hash TEXT NOT NULL,
        status TEXT NOT NULL,
        result_json TEXT,
        error_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS audit_outbox (
        id TEXT PRIMARY KEY,
        event_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0
      )
    `);
  }

  private one<T extends Record<string, SqlStorageValue>>(query: string, ...params: unknown[]): T | undefined {
    return this.sql.exec<T>(query, ...params).toArray()[0];
  }

  private cleanup(now: number): void {
    this.sql.exec("DELETE FROM oauth_states WHERE expires_at <= ?", now);
    this.sql.exec("DELETE FROM sessions WHERE expires_at <= ?", now);
    this.sql.exec("DELETE FROM rate_limits WHERE reset_at <= ?", now);
    this.sql.exec(
      "DELETE FROM operations WHERE updated_at < ? AND status IN ('succeeded', 'failed')",
      now - 24 * 60 * 60 * 1000,
    );
  }

  // ---- OAuth state (short TTL, single use, browser nonce bound) ----

  createOAuthState(
    stateHash: string,
    nonceHash: string,
    verifier: string,
    redirectUri: string,
    expiresAt: number,
    now: number,
  ): void {
    this.cleanup(now);
    this.sql.exec(
      "INSERT OR REPLACE INTO oauth_states (state_hash, nonce_hash, verifier, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)",
      stateHash,
      nonceHash,
      verifier,
      redirectUri,
      expiresAt,
    );
  }

  consumeOAuthState(stateHash: string, nonceHash: string, now: number): OAuthStateRecord | null {
    const row = this.one<OAuthRow>(
      "SELECT nonce_hash, verifier, redirect_uri, expires_at FROM oauth_states WHERE state_hash = ?",
      stateHash,
    );

    if (!row) {
      return null;
    }

    // Consume even when expired or the binding does not match, so a state can
    // never be replayed after a failed attempt.
    this.sql.exec("DELETE FROM oauth_states WHERE state_hash = ?", stateHash);

    if (row.expires_at <= now || row.nonce_hash !== nonceHash) {
      return null;
    }

    return {
      verifier: row.verifier,
      redirectUri: row.redirect_uri,
      expiresAt: row.expires_at,
    };
  }

  // ---- Sessions ----

  createSession(session: SessionRecord, now: number): void {
    this.cleanup(now);
    this.sql.exec(
      `INSERT INTO sessions
        (id_hash, user_id, login, avatar_url, encrypted_token, csrf_token, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      session.idHash,
      session.userId,
      session.login,
      session.avatarUrl,
      session.encryptedToken,
      session.csrfToken,
      session.createdAt,
      session.expiresAt,
    );
  }

  getSession(idHash: string, now: number): SessionRecord | null {
    const row = this.one<SessionRow>(
      `SELECT id_hash, user_id, login, avatar_url, encrypted_token, csrf_token, created_at, expires_at
       FROM sessions WHERE id_hash = ?`,
      idHash,
    );

    if (!row) {
      return null;
    }

    if (row.expires_at <= now) {
      this.sql.exec("DELETE FROM sessions WHERE id_hash = ?", idHash);
      return null;
    }

    return {
      idHash: row.id_hash,
      userId: row.user_id,
      login: row.login,
      avatarUrl: row.avatar_url,
      encryptedToken: row.encrypted_token,
      csrfToken: row.csrf_token,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  deleteSession(idHash: string): boolean {
    const existed = Boolean(this.one<{ id_hash: string }>("SELECT id_hash FROM sessions WHERE id_hash = ?", idHash));
    this.sql.exec("DELETE FROM sessions WHERE id_hash = ?", idHash);
    return existed;
  }

  // ---- Small fixed-window rate limiter ----

  checkRateLimit(
    bucket: string,
    limit: number,
    windowMs: number,
    now: number,
  ): { allowed: boolean; remaining: number; resetAt: number } {
    const row = this.one<{ count: number; reset_at: number }>(
      "SELECT count, reset_at FROM rate_limits WHERE bucket = ?",
      bucket,
    );

    if (!row || row.reset_at <= now) {
      const resetAt = now + windowMs;
      this.sql.exec(
        "INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET count = 1, reset_at = excluded.reset_at",
        bucket,
        resetAt,
      );
      return { allowed: true, remaining: Math.max(0, limit - 1), resetAt };
    }

    if (row.count >= limit) {
      return { allowed: false, remaining: 0, resetAt: row.reset_at };
    }

    this.sql.exec("UPDATE rate_limits SET count = count + 1 WHERE bucket = ?", bucket);
    return { allowed: true, remaining: Math.max(0, limit - row.count - 1), resetAt: row.reset_at };
  }

  // ---- Idempotent operation journal ----

  beginOperation(key: string, payloadHash: string, now: number, staleMs = 90_000): BeginOperationResult {
    this.cleanup(now);
    const existing = this.one<OperationRow>(
      "SELECT idempotency_key, payload_hash, status, result_json, updated_at FROM operations WHERE idempotency_key = ?",
      key,
    );

    if (!existing) {
      this.sql.exec(
        "INSERT INTO operations (idempotency_key, payload_hash, status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)",
        key,
        payloadHash,
        now,
        now,
      );
      return { state: "new" };
    }

    if (existing.payload_hash !== payloadHash) {
      return { state: "mismatch" };
    }

    if (existing.status === "succeeded" && existing.result_json) {
      return { state: "completed", resultJson: existing.result_json };
    }

    if (existing.status === "pending" && now - existing.updated_at < staleMs) {
      return { state: "in_progress" };
    }

    if (existing.status === "failed") {
      this.sql.exec(
        "UPDATE operations SET status = 'pending', error_json = NULL, updated_at = ? WHERE idempotency_key = ?",
        now,
        key,
      );
      // The caller checks the remote commit trailer before doing more work:
      // a failed result can still follow an uncertain network timeout after
      // GitHub accepted the ref update.
      return { state: "retry" };
    }

    // A stale pending operation may have reached GitHub just before the
    // Worker disappeared. The caller must check the commit trailer before it
    // reuses the key; this row stays single-owner until then.
    this.sql.exec(
      "UPDATE operations SET updated_at = ? WHERE idempotency_key = ?",
      now,
      key,
    );
    return { state: "retry" };
  }

  finishOperation(
    key: string,
    status: "succeeded" | "failed",
    resultJson: string | null,
    errorJson: string | null,
    now: number,
  ): void {
    this.sql.exec(
      "UPDATE operations SET status = ?, result_json = ?, error_json = ?, updated_at = ? WHERE idempotency_key = ?",
      status,
      resultJson,
      errorJson,
      now,
      key,
    );
  }

  // ---- Audit outbox: pending events are retried until GitHub accepts them ----

  enqueueAudit(id: string, eventJson: string, now: number): void {
    this.sql.exec(
      "INSERT OR IGNORE INTO audit_outbox (id, event_json, created_at) VALUES (?, ?, ?)",
      id,
      eventJson,
      now,
    );
  }

  getPendingAudit(limit = 40): AuditOutboxRow[] {
    return this.sql
      .exec<{ id: string; event_json: string; created_at: number; attempts: number }>(
        "SELECT id, event_json, created_at, attempts FROM audit_outbox ORDER BY created_at ASC LIMIT ?",
        limit,
      )
      .toArray()
      .map((row) => ({
        id: row.id,
        eventJson: row.event_json,
        createdAt: row.created_at,
        attempts: row.attempts,
      }));
  }

  acknowledgeAudit(ids: string[]): void {
    for (const id of ids) {
      this.sql.exec("DELETE FROM audit_outbox WHERE id = ?", id);
    }
  }

  markAuditAttempts(ids: string[]): void {
    for (const id of ids) {
      this.sql.exec("UPDATE audit_outbox SET attempts = attempts + 1 WHERE id = ?", id);
    }
  }
}
