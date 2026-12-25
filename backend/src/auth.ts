import type { Env } from "./env";
import { base64UrlEncode, constantTimeEqual, randomBytes, randomToken, sha256Hex } from "./http";

const encoder = new TextEncoder();

export function parseAdminIds(value: string): Set<number> {
  return new Set(
    value
      .split(",")
      .map((part) => Number.parseInt(part.trim(), 10))
      .filter((id) => Number.isSafeInteger(id) && id > 0),
  );
}

function decodeKey(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  if (bytes.length !== 32) {
    throw new Error("SESSION_ENCRYPTION_KEY 必须是 base64 编码的 32 字节密钥");
  }
  return bytes;
}

function decodeBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function importAesKey(env: Env): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", decodeKey(env.SESSION_ENCRYPTION_KEY), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function encryptToken(token: string, env: Env): Promise<string> {
  const key = await importAesKey(env);
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(token));
  return `v1.${base64UrlEncode(iv)}.${base64UrlEncode(new Uint8Array(ciphertext))}`;
}

export async function decryptToken(payload: string, env: Env): Promise<string> {
  const parts = payload.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new Error("会话令牌密文格式无效");
  }
  const key = await importAesKey(env);
  const iv = decodeBase64Url(parts[1] ?? "");
  const ciphertext = decodeBase64Url(parts[2] ?? "");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(plaintext);
}

export function sessionIdHash(sessionId: string): Promise<string> {
  return sha256Hex(`session:${sessionId}`);
}

export function stateHash(state: string): Promise<string> {
  return sha256Hex(`state:${state}`);
}

export function nonceHash(nonce: string): Promise<string> {
  return sha256Hex(`nonce:${nonce}`);
}

export function newOpaqueToken(): string {
  return randomToken(32);
}

/**
 * OAuth state, browser nonce and PKCE verifier are separate values so that a
 * leaked state alone cannot be redeemed from a different browser.
 */
export async function createOAuthSecrets(): Promise<{
  state: string;
  nonce: string;
  verifier: string;
  challenge: string;
}> {
  const state = newOpaqueToken();
  const nonce = newOpaqueToken();
  const verifier = base64UrlEncode(randomBytes(48));
  const challengeBytes = await crypto.subtle.digest("SHA-256", encoder.encode(verifier));
  return {
    state,
    nonce,
    verifier,
    challenge: base64UrlEncode(new Uint8Array(challengeBytes)),
  };
}

export function verifyCsrf(request: Request, expected: string): boolean {
  const supplied = request.headers.get("x-csrf-token") ?? "";
  return supplied.length > 0 && constantTimeEqual(supplied, expected);
}
