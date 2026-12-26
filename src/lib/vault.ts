export interface SealedRecord {
  v: number;
  kdf: {
    name: "PBKDF2";
    hash: "SHA-256";
    iterations: number;
    salt: string;
  };
  cipher: {
    name: "AES-GCM";
    iv: string;
    tagBits: number;
  };
  data: string;
}

export interface LogEntry {
  id: string;
  text: string;
}

export interface LogBundle {
  v: number;
  entries: LogEntry[];
  challenge: {
    id: string;
    ciphertext: string;
    note?: string;
  };
}

export interface StageMeta {
  originalAuthor: string;
  translationSource: string;
  sourceLabel?: string;
  licenseLabel?: string;
  source: string;
  revision?: string;
  license: string;
  licenseUrl: string;
}

export interface StagePair {
  en: string;
  zh: string;
  speaker: number;
}

export interface StageBundle {
  v: number;
  pairs: StagePair[];
  meta: StageMeta;
}

export interface FieldBundle {
  v: number;
  pieces: string[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const GATE_SESSION_KEY = "onion:gate:v1";

export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * Decrypts a local record. A wrong passphrase is indistinguishable from an
 * authentication error here and simply returns null, so callers can gate UI
 * without storing a plaintext answer or a derived verifier.
 */
export async function decryptRecordWithKey<T>(
  record: SealedRecord,
  secret: string,
): Promise<{ value: T; key: CryptoKey } | null> {
  if (!secret || !record || record.v !== 1 || record.cipher?.name !== "AES-GCM" || record.kdf?.name !== "PBKDF2") {
    return null;
  }
  try {
    const salt = decodeBase64(record.kdf.salt);
    const iv = decodeBase64(record.cipher.iv);
    const password = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations: record.kdf.iterations,
        hash: record.kdf.hash,
      },
      password,
      { name: "AES-GCM", length: 256 },
      true,
      ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, tagLength: record.cipher.tagBits ?? 128 },
      key,
      decodeBase64(record.data),
    );
    return { value: JSON.parse(decoder.decode(plain)) as T, key };
  } catch {
    return null;
  }
}

export async function decryptRecord<T>(record: SealedRecord, secret: string): Promise<T | null> {
  const result = await decryptRecordWithKey<T>(record, secret);
  return result?.value ?? null;
}

export async function exportKeyBase64(key: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  let binary = "";
  for (const byte of raw) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function decryptRecordWithRawKey<T>(record: SealedRecord, rawKeyBase64: string): Promise<T | null> {
  if (!rawKeyBase64 || !record || record.v !== 1 || record.cipher?.name !== "AES-GCM") {
    return null;
  }
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      decodeBase64(rawKeyBase64),
      { name: "AES-GCM" },
      false,
      ["decrypt"],
    );
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64(record.cipher.iv), tagLength: record.cipher.tagBits ?? 128 },
      key,
      decodeBase64(record.data),
    );
    return JSON.parse(decoder.decode(plain)) as T;
  } catch {
    return null;
  }
}
