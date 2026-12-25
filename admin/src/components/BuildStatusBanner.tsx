import { useEffect, useState } from "react";
import type { BuildStatusResult } from "../../../shared/admin-contract";
import { apiRequest, ApiError } from "../api";
import type { CommitEvent } from "../types";
import { Glyph, shortSha } from "./UI";

// A commit can take a few seconds to create its workflow run. An empty
// /actions/runs result right after the commit is therefore not final; keep
// polling until a run appears or the bounded attempt budget is exhausted.
const TERMINAL = new Set(["success", "failure", "cancelled"]);

export function BuildStatusBanner({ event, onClose }: { event: CommitEvent; onClose: () => void }) {
  const [status, setStatus] = useState<BuildStatusResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    setStatus(null);
    setError(null);

    async function check(): Promise<void> {
      try {
        const result = await apiRequest<BuildStatusResult>(
          `/api/build-status?commitSha=${encodeURIComponent(event.commitSha)}`,
        );
        if (cancelled) {
          return;
        }
        setStatus(result);
        setError(null);
        attempts += 1;
        if (!TERMINAL.has(result.state) && attempts < 40) {
          timer = window.setTimeout(check, 3000);
        }
      } catch (caught) {
        if (cancelled) {
          return;
        }
        setError(caught instanceof ApiError ? caught.message : "无法查询构建状态");
      }
    }

    void check();
    return () => {
      cancelled = true;
      if (timer) {
        window.clearTimeout(timer);
      }
    };
  }, [event.commitSha]);

  const tone = status?.state === "success"
    ? "success"
    : status?.state === "failure" || error
      ? "error"
      : "info";

  return (
    <section className={`build-banner build-banner--${tone}`} aria-live="polite">
      <span className="build-banner__dot" aria-hidden="true" />
      <div className="build-banner__body">
        <strong>提交 {shortSha(event.commitSha)} 已保存</strong>
        <span>{event.message}</span>
        <span className="build-banner__status">
          {error ?? (status ? status.label : "正在查询 GitHub Actions 构建状态…")}
        </span>
      </div>
      {status?.url && (
        <a className="button button--small button--ghost" href={status.url} target="_blank" rel="noreferrer">
          运行详情
          <Glyph name="external" size={13} />
        </a>
      )}
      <button type="button" className="icon-button" aria-label="关闭构建状态" onClick={onClose}>
        <Glyph name="close" size={16} />
      </button>
    </section>
  );
}
