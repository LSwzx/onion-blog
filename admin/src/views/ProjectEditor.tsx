import { useMemo, useState } from "react";
import type {
  OperationPreview,
  OperationRequest,
  ProjectData,
  ProjectRecord,
} from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader } from "../components/UI";
import { ImageUploadButton } from "../components/ImageUploadButton";
import { errorMessage } from "../lib/errors";
import { renderMarkdownPreview } from "../lib/markdown";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

interface ProjectForm {
  id: string;
  name: string;
  description: string;
  cover: string;
  techStack: string;
  github: string;
  demo: string;
  featured: boolean;
  hasDetailPage: boolean;
  sortOrder: string;
  sample: boolean;
  detail: string;
}

interface ProjectAttempt {
  key: string;
  operation: OperationRequest;
  message: string;
  summary: string;
  changes: string[];
  submitting: boolean;
  error: { message: string; retryable: boolean } | null;
}

function projectInitial(project: ProjectRecord | null): ProjectForm {
  if (!project) {
    return {
      id: "",
      name: "",
      description: "",
      cover: "",
      techStack: "",
      github: "",
      demo: "",
      featured: false,
      hasDetailPage: false,
      sortOrder: "0",
      sample: false,
      detail: "",
    };
  }
  return {
    id: project.id,
    name: project.data.name,
    description: project.data.description,
    cover: project.data.cover,
    techStack: project.data.techStack.join(", "),
    github: project.data.github,
    demo: project.data.demo,
    featured: project.data.featured,
    hasDetailPage: project.data.hasDetailPage,
    sortOrder: String(project.data.sortOrder),
    sample: project.data.sample,
    detail: project.detail,
  };
}

function listOf(value: string): string[] {
  return [...new Set(value.split(/[,，]/).map((item) => item.trim()).filter(Boolean))];
}

export function ProjectEditor({
  snapshot,
  publicBase,
  navigate,
  onCommitted,
  isNew,
  existingProject,
}: ViewProps & { isNew: boolean; existingProject: ProjectRecord | null }) {
  const [form, setForm] = useState<ProjectForm>(() => projectInitial(existingProject));
  const [baseHead, setBaseHead] = useState(snapshot.head);
  const [notice, setNotice] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [attempt, setAttempt] = useState<ProjectAttempt | null>(null);
  const [validating, setValidating] = useState(false);

  function update<K extends keyof ProjectForm>(key: K, value: ProjectForm[K]): void {
    setForm((current) => ({ ...current, [key]: value }));
    setNotice(null);
  }

  const detailPreview = useMemo(
    () => renderMarkdownPreview(form.detail, publicBase),
    [form.detail, publicBase],
  );

  async function openConfirm(): Promise<void> {
    if (validating) return;
    const id = form.id.trim();
    const sortOrder = Number(form.sortOrder);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
      setNotice({ tone: "error", text: "项目 id 只能使用小写字母、数字和单个连字符。" });
      return;
    }
    if (!Number.isInteger(sortOrder)) {
      setNotice({ tone: "error", text: "排序值必须是整数。" });
      return;
    }
    if (form.hasDetailPage && !form.detail.trim()) {
      setNotice({ tone: "error", text: "启用独立详情页时必须填写 Markdown 详情。" });
      return;
    }
    const data: ProjectData = {
      id,
      name: form.name.trim(),
      description: form.description.trim(),
      cover: form.cover.trim(),
      techStack: listOf(form.techStack),
      github: form.github.trim(),
      demo: form.demo.trim(),
      featured: form.featured,
      hasDetailPage: form.hasDetailPage,
      sortOrder,
      sample: form.sample,
    };
    const operation: OperationRequest = {
      kind: "project.save",
      id,
      data,
      detail: form.hasDetailPage ? form.detail : "",
      baseHead,
    };
    const idempotencyKey = newOperationId();
    setValidating(true);
    try {
      const preview: OperationPreview = await validateOperation(operation, idempotencyKey);
      setAttempt({
        key: idempotencyKey,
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
      setValidating(false);
    }
  }

  async function submitAttempt(): Promise<void> {
    if (!attempt || attempt.submitting || (attempt.error && !attempt.error.retryable)) return;
    setAttempt({ ...attempt, submitting: true, error: null });
    try {
      const result = await executeOperation(attempt.operation, attempt.message, attempt.key);
      setBaseHead(result.newHead);
      setAttempt(null);
      setNotice({ tone: "success", text: `已保存待审核 ${result.commitSha.slice(0, 7)}：${result.message}` });
      await onCommitted(result);
      if (isNew) {
        navigate(`projects/${form.id.trim()}`);
      }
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
        kicker={isNew ? "CONTENT / 新建项目" : "CONTENT / 编辑项目"}
        title={isNew ? "添加一个新项目" : form.name || "编辑项目"}
        description="项目元数据存于独立 JSON；是否生成详情页由这里控制。GitHub 与演示链接可留空。"
        actions={
          <div className="page-head__buttons">
            <a className="button button--small button--ghost" href="#/projects">返回列表</a>
            <button className="button button--primary" type="button" disabled={validating} onClick={() => void openConfirm()}>
              <Glyph name="save" size={15} />
              {isNew ? "创建项目" : "保存修改"}
            </button>
          </div>
        }
      />

      {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
      {snapshot.head !== baseHead && (
        <Notice tone="error">工作区已更新，当前编辑基于旧基线。保存时会被服务端以冲突拒绝。</Notice>
      )}

      <div className="editor-layout editor-layout--single">
        <section className="panel editor-meta">
          <div className="form-grid">
            <label className="field">
              <span>项目名称 <em>*</em></span>
              <input value={form.name} onChange={(event) => update("name", event.target.value)} maxLength={80} />
            </label>
            <label className="field">
              <span>项目 id / 文件名 <em>*</em></span>
              <input
                value={form.id}
                readOnly={!isNew}
                onChange={(event) => update("id", event.target.value.toLowerCase())}
                placeholder="my-side-project"
              />
              <small>{isNew ? "写入 content/projects/<id>.json；只能使用小写字母、数字和连字符。" : "项目 id 不建议修改；这里已锁定。"}</small>
            </label>
            <label className="field field--wide">
              <span>项目简介 <em>*</em></span>
              <textarea rows={3} value={form.description} onChange={(event) => update("description", event.target.value)} maxLength={500} />
            </label>
            <label className="field field--wide">
              <span>技术栈</span>
              <input value={form.techStack} onChange={(event) => update("techStack", event.target.value)} placeholder="用逗号分隔，例如 Astro, TypeScript" />
            </label>
            <label className="field">
              <span>GitHub 地址（可空）</span>
              <input type="url" value={form.github} onChange={(event) => update("github", event.target.value)} placeholder="https://github.com/..." />
            </label>
            <label className="field">
              <span>演示地址（可空）</span>
              <input type="url" value={form.demo} onChange={(event) => update("demo", event.target.value)} placeholder="https://..." />
            </label>
            <label className="field">
              <span>排序值</span>
              <input type="number" step="1" value={form.sortOrder} onChange={(event) => update("sortOrder", event.target.value)} />
              <small>数值越小越靠前；并列时按名称排序。</small>
            </label>
            <div className="field">
              <span>选项</span>
              <div className="check-list">
                <label className="check-field"><input type="checkbox" checked={form.featured} onChange={(event) => update("featured", event.target.checked)} /><span>精选项目</span></label>
                <label className="check-field"><input type="checkbox" checked={form.hasDetailPage} onChange={(event) => update("hasDetailPage", event.target.checked)} /><span>启用独立详情页</span></label>
                <label className="check-field"><input type="checkbox" checked={form.sample} onChange={(event) => update("sample", event.target.checked)} /><span>示例占位标记</span></label>
              </div>
            </div>
          </div>

          <div className="cover-row">
            <div className="cover-row__preview">
              {form.cover ? (
                <img src={`/api/media?path=${encodeURIComponent(form.cover)}`} alt="项目封面预览" />
              ) : (
                <span>可选封面<br /><small>没有封面时使用名称首字占位</small></span>
              )}
            </div>
            <div className="cover-row__fields">
              <label className="field">
                <span>封面路径（可空）</span>
                <input value={form.cover} onChange={(event) => update("cover", event.target.value)} placeholder="/uploads/2026/12/xxxx.webp" />
              </label>
              <ImageUploadButton
                baseHead={baseHead}
                label="上传封面"
                onUploaded={(result) => {
                  update("cover", result.url);
                  setBaseHead(result.newHead);
                  void onCommitted(result);
                }}
              />
            </div>
          </div>

          <div className="field">
            <span>详情 Markdown {form.hasDetailPage && <em>*</em>}</span>
            {form.hasDetailPage ? (
              <>
                <textarea
                  className="markdown-editor markdown-editor--project"
                  value={form.detail}
                  onChange={(event) => update("detail", event.target.value)}
                  spellCheck={false}
                  placeholder="## 项目概览&#10;&#10;介绍这个项目的目标、做法和当前状态…"
                />
                <small>保存到 content/projects/details/{form.id || "&lt;id&gt;"}.md。关闭详情页会删除这个详情文件。</small>
              </>
            ) : (
              <p className="form-hint">当前项目没有独立详情页；勾选上方“启用独立详情页”后可以编辑 Markdown。</p>
            )}
          </div>

          {form.hasDetailPage && (
            <details className="project-preview" open>
              <summary>详情 Markdown 预览</summary>
              <div className="prose" dangerouslySetInnerHTML={{ __html: detailPreview }} />
            </details>
          )}
        </section>
      </div>

      {attempt && (
        <Modal
          title={isNew ? "确认创建这个项目？" : "确认保存项目修改？"}
          description="提交会写入待审核分支并更新 PR；由你在 GitHub 手动合并后才会更新 main 并触发部署。请检查提交信息与变更路径。"
          onClose={() => !attempt.submitting && setAttempt(null)}
          footer={
            <>
              <button className="button button--ghost" type="button" disabled={attempt.submitting} onClick={() => setAttempt(null)}>
                {attempt.error && !attempt.error.retryable ? "关闭并修改" : "取消"}
              </button>
              <button
                className="button button--primary"
                type="button"
                disabled={attempt.submitting || Boolean(attempt.error && !attempt.error.retryable)}
                onClick={() => void submitAttempt()}
              >
                {attempt.submitting ? "正在提交…" : attempt.error ? "重试提交" : "确认提交"}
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
