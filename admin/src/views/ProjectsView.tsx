import { useState } from "react";
import type { OperationPreview, OperationRequest, OperationSuccess, ProjectRecord } from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader } from "../components/UI";
import { errorMessage } from "../lib/errors";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

export function ProjectsView({ snapshot, navigate, onCommitted }: ViewProps) {
  const [target, setTarget] = useState<ProjectRecord | null>(null);
  const [operationKey, setOperationKey] = useState("");
  const [operation, setOperation] = useState<OperationRequest | null>(null);
  const [preview, setPreview] = useState<OperationPreview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openDelete(project: ProjectRecord): Promise<void> {
    const key = newOperationId();
    const nextOperation: OperationRequest = { kind: "project.delete", id: project.id, baseHead: snapshot.head };
    setTarget(project);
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
    if (!operation) return;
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
        kicker="CONTENT / 项目"
        title="项目"
        description="每个项目使用独立 JSON；启用详情页时同时维护 content/projects/details/<id>.md。"
        actions={
          <button className="button button--primary" type="button" onClick={() => navigate("projects/new")}>
            <Glyph name="plus" size={16} />
            新建项目
          </button>
        }
      />

      {snapshot.projects.length === 0 ? (
        <div className="empty-state">
          <h2>还没有项目</h2>
          <p>创建第一个项目，可选是否提供 Markdown 详情页。</p>
        </div>
      ) : (
        <div className="project-admin-grid">
          {snapshot.projects.map((project) => (
            <article className="project-admin-card" key={project.id}>
              <div className="project-admin-card__cover">
                {project.data.cover ? (
                  <img
                    src={`/api/media?path=${encodeURIComponent(project.data.cover)}`}
                    alt={`${project.data.name} 封面`}
                    loading="lazy"
                  />
                ) : (
                  <span>{project.data.name.slice(0, 2)}</span>
                )}
              </div>
              <div className="project-admin-card__body">
                <div className="project-admin-card__title">
                  <h2>{project.data.name}</h2>
                  <div className="tag-row">
                    {project.data.featured && <span className="mini-badge">精选</span>}
                    {project.data.sample && <span className="mini-badge">示例</span>}
                    {project.data.hasDetailPage ? <span className="mini-badge">详情页</span> : <span className="mini-badge mini-badge--muted">无详情</span>}
                  </div>
                </div>
                <p>{project.data.description}</p>
                <div className="tag-row">
                  {project.data.techStack.map((tech) => <span className="tag" key={tech}>{tech}</span>)}
                </div>
                <div className="card-actions">
                  <button className="button button--small button--primary" type="button" onClick={() => navigate(`projects/${project.id}`)}>
                    编辑
                  </button>
                  <button className="button button--small button--ghost button--danger" type="button" onClick={() => void openDelete(project)}>
                    删除
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {target && (
        <Modal
          title={`把项目“${target.data.name}”移入回收站？`}
          description="项目 JSON 与可选详情 Markdown 会一起移除，并写入回收站记录。"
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
            </>
          )}
        </Modal>
      )}
    </>
  );
}
