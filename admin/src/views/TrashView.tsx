import { useState } from "react";
import type {
  OperationPreview,
  OperationRequest,
  TrashRecord,
} from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader, formatDateTime } from "../components/UI";
import { errorMessage } from "../lib/errors";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

const KIND_LABELS: Record<TrashRecord["kind"], string> = {
  post: "文章",
  project: "项目",
  "friend-group": "友链分组",
  "friend-item": "友链条目",
  "navigation-group": "导航分类",
  "navigation-item": "导航站点",
};

interface TrashAttempt {
  key: string;
  mode: "restore" | "purge";
  record: TrashRecord;
  operation: OperationRequest;
  message: string;
  summary: string;
  changes: string[];
  submitting: boolean;
  error: { message: string; retryable: boolean } | null;
}

export function TrashView({ snapshot, refresh, onCommitted, navigate }: ViewProps) {
  const [attempt, setAttempt] = useState<TrashAttempt | null>(null);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [understood, setUnderstood] = useState(false);

  async function openAction(record: TrashRecord, mode: "restore" | "purge"): Promise<void> {
    if (validatingId) return;
    const operation: OperationRequest = {
      kind: mode === "restore" ? "trash.restore" : "trash.purge",
      trashId: record.id,
      baseHead: snapshot.head,
    };
    const key = newOperationId();
    setValidatingId(record.id);
    setNotice(null);
    setUnderstood(false);
    try {
      const preview: OperationPreview = await validateOperation(operation, key);
      setAttempt({
        key,
        mode,
        record,
        operation,
        message: preview.commitMessage,
        summary: preview.summary,
        changes: preview.changes,
        submitting: false,
        error: null,
      });
    } catch (caught) {
      setNotice({ tone: "error", text: errorMessage(caught) });
    } finally {
      setValidatingId(null);
    }
  }

  async function submitAttempt(): Promise<void> {
    if (!attempt || attempt.submitting || (attempt.mode === "purge" && !understood)) return;
    if (attempt.error && !attempt.error.retryable) return;
    setAttempt({ ...attempt, submitting: true, error: null });
    try {
      const result = await executeOperation(attempt.operation, attempt.message, attempt.key);
      const wasPurge = attempt.mode === "purge";
      setAttempt(null);
      setNotice({
        tone: "success",
        text: wasPurge
          ? `已永久删除回收站记录（${result.commitSha.slice(0, 7)}）。Git 历史仍保留旧对象。`
          : `已恢复到仓库（${result.commitSha.slice(0, 7)}）。`,
      });
      await onCommitted(result);
      await refresh();
    } catch (caught) {
      const retryable = (caught as { retryable?: boolean }).retryable ?? false;
      setAttempt((current) =>
        current ? { ...current, submitting: false, error: { message: errorMessage(caught), retryable } } : current,
      );
    }
  }

  return (
    <>
      <PageHeader
        kicker="SYSTEM / 回收站"
        title="回收站"
        description="从公开构建移除的内容会暂存在 content/.trash。恢复会还原到原来的路径；永久删除仅移除当前分支的回收站记录。"
        actions={<button className="button button--small button--ghost" type="button" onClick={() => navigate("posts")}>去文章列表</button>}
      />

      {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
      <Notice tone="info">
         这里的操作都会先保存到待审核 PR，由你在 GitHub 手动合并后才进入 main。即使“永久删除”，Git 历史、提交对象与旧版本中仍可能保留原内容；系统不承诺抹除历史。
      </Notice>

      {snapshot.trash.length === 0 ? (
        <div className="empty-state">
          <h2>回收站是空的</h2>
          <p>在文章或项目里点击删除，或在友链/导航的保存变更中移除条目，它们会出现在这里。</p>
        </div>
      ) : (
        <div className="trash-list">
          {snapshot.trash.map((record) => (
            <article className="trash-item" key={record.id}>
              <div className="trash-item__icon"><Glyph name="trash" size={19} /></div>
              <div className="trash-item__body">
                <div className="trash-item__head">
                  <h2>{record.title}</h2>
                  <span className="mini-badge">{KIND_LABELS[record.kind]}</span>
                </div>
                <p className="trash-item__meta">
                  原路径 <code>{record.originalPath}</code>
                </p>
                <p className="trash-item__meta">
                  删除于 {formatDateTime(record.deletedAt)} · 操作者 GitHub ID {record.deletedBy} · 记录 <code>{record.id.slice(0, 18)}…</code>
                </p>
              </div>
              <div className="trash-item__actions">
                <button className="button button--small button--primary" type="button" disabled={validatingId !== null} onClick={() => void openAction(record, "restore")}>
                  {validatingId === record.id ? "校验中…" : "恢复"}
                </button>
                <button className="button button--small button--ghost button--danger" type="button" disabled={validatingId !== null} onClick={() => void openAction(record, "purge")}>
                  永久删除
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {attempt && (
        <Modal
          title={attempt.mode === "restore" ? `恢复“${attempt.record.title}”？` : `永久删除“${attempt.record.title}”的回收站记录？`}
          description={
            attempt.mode === "restore"
              ? "会尽量还原到原路径并重新进入仓库；如果分组或目标条目已经存在，服务端会以冲突拒绝。"
              : "这条回收站记录会从当前分支移除。Git 历史中的旧对象仍可能存在，无法保证彻底抹除。"
          }
          width="38rem"
          onClose={() => !attempt.submitting && setAttempt(null)}
          footer={
            <>
              <button className="button button--ghost" type="button" disabled={attempt.submitting} onClick={() => setAttempt(null)}>
                {attempt.error && !attempt.error.retryable ? "关闭" : "取消"}
              </button>
              <button
                className={`button ${attempt.mode === "purge" ? "button--danger-solid" : "button--primary"}`}
                type="button"
                disabled={
                  attempt.submitting ||
                  Boolean(attempt.error && !attempt.error.retryable) ||
                  (attempt.mode === "purge" && !understood)
                }
                onClick={() => void submitAttempt()}
              >
                {attempt.submitting ? "正在提交…" : attempt.error ? "重试提交" : attempt.mode === "restore" ? "确认恢复" : "确认永久删除"}
              </button>
            </>
          }
        >
          {attempt.error && <Notice tone="error">{attempt.error.message}</Notice>}
          <div className="preview-block">
            <span className="preview-block__label">{attempt.summary}</span>
            <ul className="change-list">
              {attempt.changes.map((change) => <li key={change}><code>{change}</code></li>)}
            </ul>
          </div>
          {attempt.mode === "purge" && (
            <label className="check-field warn-check">
              <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
              <span>我理解这不是历史抹除，Git 旧提交与历史里仍可能保留内容。</span>
            </label>
          )}
          <label className="field">
            <span>提交信息（可修改）</span>
            <textarea
              rows={3}
              value={attempt.message}
              disabled={attempt.submitting || Boolean(attempt.error)}
              onChange={(event) => setAttempt({ ...attempt, message: event.target.value })}
            />
          </label>
        </Modal>
      )}
    </>
  );
}
