import { useRef, useState } from "react";
import type { UploadResult } from "../../../shared/admin-contract";
import { apiRequest, newOperationId } from "../api";
import { Glyph } from "./UI";
import { errorMessage } from "../lib/errors";
import {
  bytesToBase64,
  formatBytes,
  optimizeImage,
  type OptimizedImage,
} from "../lib/images";

const ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,.svg,image/jpeg,image/png,image/webp,image/gif,image/svg+xml";

interface PendingUpload {
  optimized: OptimizedImage;
  idempotencyKey: string;
}

export function ImageUploadButton({
  baseHead,
  onUploaded,
  label = "上传图片",
}: {
  baseHead: string;
  onUploaded: (result: UploadResult, note: string) => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingUpload | null>(null);
  const [lastResult, setLastResult] = useState<{ result: UploadResult; note: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function upload(optimized: OptimizedImage, idempotencyKey: string, note: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest<UploadResult>("/api/uploads", {
        method: "POST",
        idempotencyKey,
        body: {
          fileName: optimized.fileName,
          mimeType: optimized.mimeType,
          dataBase64: bytesToBase64(optimized.bytes),
          originalBytes: optimized.originalBytes,
          baseHead,
        },
      });
      setPending(null);
      setLastResult({ result, note });
      onUploaded(result, note);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File): Promise<void> {
    setError(null);
    setLastResult(null);
    let optimized: OptimizedImage;
    try {
      optimized = await optimizeImage(file);
    } catch (caught) {
      setPending(null);
      setError(errorMessage(caught));
      return;
    }
    const idempotencyKey = newOperationId();
    setPending({ optimized, idempotencyKey });
    await upload(optimized, idempotencyKey, optimized.note);
  }

  return (
    <div className="upload-control">
      <input
        ref={inputRef}
        className="sr-only"
        type="file"
        accept={ACCEPT}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) {
            void handleFile(file);
          }
        }}
      />
      <button
        className="button button--small button--ghost"
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
      >
        <Glyph name="upload" size={15} />
        {busy ? "正在处理图片…" : label}
      </button>
      {error && (
        <span className="upload-control__error" role="alert">
          {error}
          {pending && (
            <button
              className="link-button"
              type="button"
              disabled={busy}
              onClick={() => void upload(pending.optimized, pending.idempotencyKey, pending.optimized.note)}
            >
              重试上传
            </button>
          )}
        </span>
      )}
      {lastResult && (
        <span className="upload-control__result" role="status">
          原图 {formatBytes(lastResult.result.originalBytes)} → 存储 {formatBytes(lastResult.result.storedBytes)}
          {lastResult.result.savedBytes > 0 ? `（减少 ${formatBytes(lastResult.result.savedBytes)}）` : ""}
          “{lastResult.result.url}”
        </span>
      )}
      {pending && !error && !lastResult && (
        <span className="upload-control__hint">{pending.optimized.note}</span>
      )}
      <span className="upload-control__hint">JPG / PNG / WebP / GIF / SVG，单张不超过 5 MB。</span>
    </div>
  );
}
