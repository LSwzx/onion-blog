import type { AdminState } from "./admin-state";

export interface Env {
  ADMIN_STATE: DurableObjectNamespace<AdminState>;
  ASSETS: Fetcher;
  GITHUB_REPOSITORY: string;
  GITHUB_BRANCH: string;
  AUDIT_BRANCH: string;
  GITHUB_OAUTH_BASE: string;
  GITHUB_API_BASE: string;
  ADMIN_GITHUB_IDS: string;
  SESSION_TTL_SECONDS: string;
  COOKIE_SECURE: string;
  GITHUB_APP_CLIENT_ID: string;
  GITHUB_APP_CLIENT_SECRET: string;
  SESSION_ENCRYPTION_KEY: string;
}

export const SESSION_COOKIE = "onion_admin_session";
export const OAUTH_COOKIE = "onion_admin_oauth";
