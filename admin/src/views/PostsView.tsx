import { useState } from "react";
import type { OperationPreview, OperationRequest, OperationSuccess, PostRecord } from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader, formatDateTime } from "../components/UI";
import { errorMessage } from "../lib/errors";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

export function PostsView({ snapshot, navigate, onCommitted }: ViewProps) {
  const [target, setTarget] = useState<PostRecord | null>(null);
  const [operationKey, setOperationKey] = useState("");
  const [operation, setOperation] = useState<OperationRequest | null>(null);
  const [preview, setPreview] = useState<OperationPreview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const published = snapshot.posts.filter((post) => post.data.status === "published").length;
  const drafts = snapshot.posts.length - published;

  async function openDelete(post: PostRecord): Promise<void> {
    const key = newOperationId();
    const nextOperation: OperationRequest = {
      kind: "post.delete",
      id: post.id,
      baseHead: snapshot.head,
    };
    setTarget(post);
    setOperationKey(key);
    setOperation(nextOperation);
    setPreview(null);
    setMessage("");
    setError(null);
    setBusy(true);
    try {
      const result = await validateOperation(nextOperation, key);
      setPreview(result);
      setMessage(result.commitMessage);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete(): Promise<void> {
    if (!operation) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result: OperationSuccess = await executeOperation(operation, message, operationKey);
      onCommitted(result);
      setTarget(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        kicker="CONTENT / 文章"
        title="文章"
        description={`${published} 篇已发布，${drafts} 篇草稿。列表包含草稿，访客只会在公开构建中看到已发布内容。`}
        actions={
          <button className="button button--primary" type="button" onClick={() => navigate("posts/new")}>
            <Glyph name="plus" size={16} />
            新建文章
          </button>
        }
      />

      {snapshot.posts.length === 0 ? (
        <div className="empty-state">
          <h2>还没有文章</h2>
          <p>创建第一篇文章，它默认会保存为草稿。</p>
          <button className="button button--primary" type="button" onClick={() => navigate("posts/new")}>
            新建文章
          </button>
        </div>
      ) : (
        <div className="table-card">
          <div className="table-scroll">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>标题</th>
                  <th>状态</th>
                  <th>分类 / 标签</th>
                  <th>日期</th>
                  <th><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody>
                {snapshot.posts.map((post) => (
                  <tr key={post.id}>
                    <td>
                      <a className="table-title" href={`#/posts/${post.id}`}>{post.data.title}</a>
                      <span className="table-subtitle">{post.id}</span>
                    </td>
                    <td>
                      <span className={`status-chip ${post.data.status === "published" ? "status-chip--ok" : "status-chip--draft"}`}>
                        <span className="status-chip__dot" />
                        {post.data.status === "published" ? "已发布" : "草稿"}
                      </span>
                      {post.data.sample && <span className="mini-badge">示例</span>}
                    </td>
                    <td>
                      <span className="table-category">{post.data.category}</span>
                      <span className="table-tags">{post.data.tags.slice(0, 3).join(" / ")}</span>
                    </td>
                    <td>
                      <span className="table-date">{post.data.date}</span>
                    </td>
                    <td>
                      <div className="table-actions">
                        <a className="button button--tiny button--ghost" href={`#/posts/${post.id}`}>
                          编辑
                        </a>
                        <button className="button button--tiny button--ghost button--danger" type="button" onClick={() => void openDelete(post)}>
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {target && (
        <Modal
          title={`把“${target.data.title}”移入回收站？`}
          description="文件会从当前分支移到 content/.trash，公开构建不再包含它；之后可以从回收站恢复，或永久删除。"
          onClose={() => !busy && setTarget(null)}
          footer={
            <>
              <button className="button button--ghost" type="button" disabled={busy} onClick={() => setTarget(null)}>取消</button>
              <button className="button button--danger-solid" type="button" disabled={busy || !operation || !preview} onClick={() => void confirmDelete()}>
                {busy ? "处理中…" : "确认移入回收站"}
              </button>
            </>
          }
        >
          {error && <Notice tone="error">{error}</Notice>}
          {!preview && !error && <p className="form-hint">正在校验并生成提交信息…</p>}
          {preview && (
            <>
              <div className="preview-block">
                <span className="preview-block__label">{preview.summary}</span>
                <ul className="change-list">
                  {preview.changes.map((change) => <li key={change}><code>{change}</code></li>)}
                </ul>
              </div>
              <label className="field">
                <span>提交信息（可修改）</span>
                <input value={message} onChange={(event) => setMessage(event.target.value)} maxLength={500} />
              </label>
              <p className="form-hint">删除只改变当前分支；Git 历史中的旧版本仍可能存在。</p>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
