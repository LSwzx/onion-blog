import type { ApiResult } from "../../shared/admin-contract";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details: string[];
  readonly requestId: string | null;

  constructor(
    message: string,
    status: number,
    code: string,
    retryable = false,
    details: string[] = [],
    requestId: string | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.details = details;
    this.requestId = requestId;
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "需要重新登录") {
    super(message, 401, "AUTH_REQUIRED", false);
    this.name = "UnauthorizedError";
  }
}

let csrfToken = "";
let unauthorizedHandler: (() => void) | null = null;

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export function getCsrfToken(): string {
  return csrfToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function newOperationId(): string {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  idempotencyKey?: string;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (method !== "GET") {
    headers["x-csrf-token"] = csrfToken;
  }
  if (options.idempotencyKey) {
    headers["idempotency-key"] = options.idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: "same-origin",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("无法连接管理服务，请检查网络或 Worker 是否运行。", 0, "NETWORK_ERROR", true);
  }

  let payload: ApiResult<T> | null = null;
  try {
    payload = (await response.json()) as ApiResult<T>;
  } catch {
    payload = null;
  }

  if (response.status === 401) {
    unauthorizedHandler?.();
    throw new UnauthorizedError(payload && !payload.ok ? payload.error.message : undefined);
  }
  if (!response.ok || !payload || !payload.ok) {
    const error = payload && !payload.ok ? payload.error : undefined;
    throw new ApiError(
      error?.message ?? `请求失败（HTTP ${response.status}）`,
      response.status,
      error?.code ?? "HTTP_ERROR",
      error?.retryable ?? response.status >= 500,
      error?.details ?? [],
      error?.requestId ?? null,
    );
  }

  return payload.data;
}
