import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type {
  OperationPreview,
  OperationRequest,
  PostData,
  PostRecord,
  UploadResult,
} from "../../../shared/admin-contract";
import { ApiError, newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader, formatDateTime } from "../components/UI";
import { ImageUploadButton } from "../components/ImageUploadButton";
import { errorMessage } from "../lib/errors";
import { renderMarkdownPreview } from "../lib/markdown";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

interface EditorForm {
  id: string;
  title: string;
  date: string;
  updated: string;
  description: string;
  category: string;
  tags: string;
  status: "draft" | "published";
  cover: string;
  seoTitle: string;
  seoDescription: string;
  sample: boolean;
  body: string;
}

interface StoredDraft {
  savedAt: string;
  baseHead: string;
  form: EditorForm;
}

interface PendingAttempt {
  idempotencyKey: string;
  operation: OperationRequest;
  targetStatus: "draft" | "published";
  message: string;
  summary: string;
  changes: string[];
  submitting: boolean;
  error: { message: string; retryable: boolean } | null;
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function initialForm(post: PostRecord | null): EditorForm {
  if (!post) {
    return {
      id: "",
      title: "",
      date: today(),
      updated: "",
      description: "",
      category: "",
      tags: "",
      status: "draft",
      cover: "",
      seoTitle: "",
      seoDescription: "",
      sample: false,
      body: "",
    };
  }
  return {
    id: post.id,
    title: post.data.title,
    date: post.data.date,
    updated: post.data.updated ?? "",
    description: post.data.description,
    category: post.data.category,
    tags: post.data.tags.join(", "),
    status: post.data.status,
    cover: post.data.cover,
    seoTitle: post.data.seoTitle ?? "",
    seoDescription: post.data.seoDescription ?? "",
    sample: post.data.sample,
    body: post.body,
  };
}

function parseTags(value: string): string[] {
  return [...new Set(value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))];
}

function toData(form: EditorForm, status: "draft" | "published"): PostData {
  return {
    title: form.title.trim(),
    date: form.date,
    ...(form.updated ? { updated: form.updated } : {}),
    description: form.description.trim(),
    category: form.category.trim(),
    tags: parseTags(form.tags),
    status,
    cover: form.cover.trim(),
    ...(form.seoTitle.trim() ? { seoTitle: form.seoTitle.trim() } : {}),
    ...(form.seoDescription.trim() ? { seoDescription: form.seoDescription.trim() } : {}),
    sample: form.sample,
  };
}

export function PostEditor({
  snapshot,
  publicBase,
  navigate,
  refresh,
  onCommitted,
  isNew,
  existingPost,
}: ViewProps & { isNew: boolean; existingPost: PostRecord | null }) {
  const initial = useMemo(() => initialForm(existingPost), [existingPost]);
  const [form, setForm] = useState<EditorForm>(initial);
  const [baseHead, setBaseHead] = useState(snapshot.head);
  const [dirty, setDirty] = useState(false);
  const [autosavedAt, setAutosavedAt] = useState<string | null>(null);
  const [localDraft, setLocalDraft] = useState<StoredDraft | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [mobileView, setMobileView] = useState<"edit" | "preview">("edit");
  const [attempt, setAttempt] = useState<PendingAttempt | null>(null);
  const [validating, setValidating] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const draftKey = `onion-admin:draft:post:${isNew ? "new" : existingPost?.id ?? "unknown"}`;
  const draftChecked = useRef(false);

  useLayoutEffect(() => {
    if (!dirty) setBaseHead(snapshot.head);
  }, [dirty, snapshot.head]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        const savedAt = new Date().toISOString();
        const payload: StoredDraft = { savedAt, baseHead, form };
        window.localStorage.setItem(draftKey, JSON.stringify(payload));
        setAutosavedAt(savedAt);
        setLocalError(null);
      } catch {
        setLocalError("浏览器无法写入本地草稿（可能禁用了本地存储）。仓库内容尚未丢失。");
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [baseHead, dirty, draftKey, form]);

  function update<K extends keyof EditorForm>(key: K, value: EditorForm[K]): void {
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice(null);
    setLocalDraft(null);
  }

  const previewHtml = useMemo(
    () => renderMarkdownPreview(form.body, publicBase),
    [form.body, publicBase],
  );

  function readLocalDraft(): void {
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredDraft;
      if (!parsed?.form) throw new Error("缺少表单");
      const restored = { ...initial, ...parsed.form };
      setForm(restored);
      setBaseHead(parsed.baseHead || snapshot.head);
      setLocalDraft(null);
      setDirty(true);
      setNotice({ tone: "info", text: "已恢复本机保存的草稿；保存时会使用这条草稿原来的仓库基线。" });
    } catch {
      setLocalError("浏览器里的本地草稿已损坏，无法恢复。");
    }
  }

  useEffect(() => {
    if (draftChecked.current) {
      return;
    }
    draftChecked.current = true;
    try {
      const raw = window.localStorage.getItem(draftKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredDraft;
      if (!parsed?.form || typeof parsed.baseHead !== "string") return;
      const merged = { ...initial, ...parsed.form };
      if (JSON.stringify(merged) === JSON.stringify(initial)) {
        window.localStorage.removeItem(draftKey);
        return;
      }
      setLocalDraft({ ...parsed, form: merged });
    } catch {
      setLocalDraft(null);
    }
  }, [draftKey, initial, snapshot]);

  function clearDraft(): void {
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      // Local storage may be unavailable; nothing else to clear.
    }
    setLocalDraft(null);
    setDirty(false);
    setAutosavedAt(null);
  }

  function insertAtCursor(before: string, after: string, placeholder: string): void {
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? form.body.length;
    const end = textarea?.selectionEnd ?? start;
    const selected = form.body.slice(start, end) || placeholder;
    const next = `${form.body.slice(0, start)}${before}${selected}${after}${form.body.slice(end)}`;
    update("body", next);
    window.requestAnimationFrame(() => {
      if (!textarea) return;
      const cursor = start + before.length + selected.length + after.length;
      textarea.focus();
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  function insertUploadedImage(result: UploadResult): void {
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? form.body.length;
    const end = textarea?.selectionEnd ?? start;
    const snippet = `\n\n![图片说明](${result.url})\n\n`;
    const next = `${form.body.slice(0, start)}${snippet}${form.body.slice(end)}`;
    update("body", next);
    setBaseHead(result.newHead);
    void onCommitted(result);
    window.requestAnimationFrame(() => {
      if (!textarea) return;
      const cursor = start + snippet.length;
      textarea.focus();
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  async function openConfirm(targetStatus: "draft" | "published"): Promise<void> {
    if (validating) return;
    const id = form.id.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
      setNotice({ tone: "error", text: "文章 slug 只能包含小写字母、数字和单个连字符，例如 my-first-post。" });
      return;
    }
    if (!form.title.trim()) {
      setNotice({ tone: "error", text: "请先填写文章标题。" });
      return;
    }
    if (isNew && existingPost) {
      setNotice({ tone: "error", text: "当前不是新建状态，请刷新页面后重试。" });
      return;
    }
    const operation: OperationRequest = {
      kind: "post.save",
      id,
      data: toData(form, targetStatus),
      body: form.body,
      baseHead,
    };
    const idempotencyKey = newOperationId();
    setValidating(true);
    setNotice(null);
    try {
      const preview: OperationPreview = await validateOperation(operation, idempotencyKey);
      setAttempt({
        idempotencyKey,
        operation,
        targetStatus,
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
    if (!attempt || attempt.submitting) return;
    if (attempt.error && !attempt.error.retryable) return;
    setAttempt({ ...attempt, submitting: true, error: null });
    try {
      const result = await executeOperation(attempt.operation, attempt.message, attempt.idempotencyKey);
      const savedId = form.id.trim();
      setForm((current) => ({ ...current, id: savedId, status: attempt.targetStatus }));
      setBaseHead(result.newHead);
      clearDraft();
      setAttempt(null);
      setNotice({ tone: "success", text: `已保存待审核 ${result.commitSha.slice(0, 7)}：${result.message}` });
      await onCommitted(result);
      if (isNew) {
        navigate(`posts/${savedId}`);
      }
    } catch (caught) {
      const apiError = caught instanceof ApiError ? caught : null;
      setAttempt((current) =>
        current
          ? {
              ...current,
              submitting: false,
              error: {
                message: errorMessage(caught),
                retryable: apiError?.retryable ?? false,
              },
            }
          : current,
      );
    }
  }

  const published = form.status === "published";
  const actionHint = isNew
    ? "新建文章默认保存为草稿；发布改动会先进入待审核 PR，由你在 GitHub 合并后才会进入公开构建。"
    : published
      ? "这是一篇已发布文章；保存修改只会更新待审核 PR，不会直接改动线上。"
      : "这是一篇草稿，发布前不会进入公开页面、搜索、RSS 或 Sitemap。";

  return (
    <>
      <PageHeader
        kicker={isNew ? "CONTENT / 新建文章" : "CONTENT / 编辑文章"}
        title={isNew ? "写一篇新文章" : form.title || "编辑文章"}
        description={actionHint}
        actions={
          <div className="page-head__buttons">
            <a className="button button--small button--ghost" href="#/posts">返回列表</a>
            {published ? (
              <>
                <button className="button button--primary" type="button" disabled={validating} onClick={() => void openConfirm("published")}>
                  <Glyph name="save" size={15} />保存修改
                </button>
                <button className="button button--ghost" type="button" disabled={validating} onClick={() => void openConfirm("draft")}>
                  转为草稿
                </button>
              </>
            ) : (
              <>
                <button className="button button--ghost" type="button" disabled={validating} onClick={() => void openConfirm("draft")}>
                  <Glyph name="save" size={15} />保存草稿
                </button>
                <button className="button button--primary" type="button" disabled={validating} onClick={() => void openConfirm("published")}>
                  发布文章
                  <Glyph name="arrow" size={15} />
                </button>
              </>
            )}
          </div>
        }
      />

      {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
      {localError && <Notice tone="error" onClose={() => setLocalError(null)}>{localError}</Notice>}
      {localDraft && (
        <div className="draft-banner" role="status">
          <div>
            <strong>发现保存在本机的旧草稿</strong>
            <span>保存于 {formatDateTime(localDraft.savedAt)}，尚未提交到 GitHub。</span>
          </div>
          <div className="draft-banner__actions">
            <button className="button button--small button--primary" type="button" onClick={readLocalDraft}>恢复本地草稿</button>
            <button className="button button--small button--ghost" type="button" onClick={clearDraft}>丢弃</button>
          </div>
        </div>
      )}
      {snapshot.head !== baseHead && (
        <Notice tone="error">
            工作区已更新，当前编辑基于旧基线。你的内容仍保存在编辑器与本机草稿中；直接保存会被服务端以冲突拒绝。
        </Notice>
      )}

      <div className="editor-status-row">
        <span className={`status-chip ${published ? "status-chip--ok" : "status-chip--draft"}`}>
          <span className="status-chip__dot" />
          {published ? "已发布" : "草稿"}
        </span>
        <span className={`autosave-state ${autosavedAt ? "is-saved" : ""}`}>
          {dirty
            ? autosavedAt
              ? `本机自动保存于 ${new Date(autosavedAt).toLocaleTimeString("zh-CN", { hour12: false })}`
              : "编辑后自动保存到本机…"
            : "尚未修改"}
        </span>
        <span className="editor-status-row__hint">写入仓库前会再次经过 Schema 校验</span>
      </div>

      <div className="editor-layout">
        <section className="panel editor-meta">
          <div className="form-grid">
            <label className="field field--wide">
              <span>标题 <em>*</em></span>
              <input value={form.title} onChange={(event) => update("title", event.target.value)} maxLength={120} placeholder="文章标题" />
            </label>
            <label className="field">
              <span>Slug / 文件名 <em>*</em></span>
              <input
                value={form.id}
                onChange={(event) => update("id", event.target.value.toLowerCase())}
                readOnly={!isNew}
                placeholder="my-first-post"
                aria-describedby="slug-hint"
              />
              <small id="slug-hint">{isNew ? "写入 content/posts/<slug>.md，只能使用小写字母、数字、连字符。" : "已保存文章不能直接改 slug；如需迁移请新建并删除旧文章。"}</small>
            </label>
            <label className="field">
              <span>发布日期 <em>*</em></span>
              <input type="date" value={form.date} onChange={(event) => update("date", event.target.value)} />
            </label>
            <label className="field">
              <span>分类 <em>*</em></span>
              <input value={form.category} onChange={(event) => update("category", event.target.value)} maxLength={40} placeholder="例如 工程实践" />
            </label>
            <label className="field field--wide">
              <span>标签</span>
              <input value={form.tags} onChange={(event) => update("tags", event.target.value)} placeholder="用逗号分隔，例如 Astro, 搜索" />
              <small>最多 20 个；保存时自动去重。</small>
            </label>
            <label className="field field--wide">
              <span>摘要 <em>*</em></span>
              <textarea rows={2} value={form.description} onChange={(event) => update("description", event.target.value)} maxLength={500} placeholder="列表与搜索结果中显示的摘要" />
            </label>
          </div>

          <div className="cover-row">
            <div className="cover-row__preview">
              {form.cover ? (
                <img src={`/api/media?path=${encodeURIComponent(form.cover)}`} alt="封面预览" />
              ) : (
                <span>可选封面<br /><small>不强制每篇文章配图</small></span>
              )}
            </div>
            <div className="cover-row__fields">
              <label className="field">
                <span>封面路径（可选）</span>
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

          <details className="advanced-fields">
            <summary>SEO 覆盖与示例标记（可选）</summary>
            <div className="form-grid">
              <label className="field field--wide">
                <span>SEO 标题</span>
                <input value={form.seoTitle} onChange={(event) => update("seoTitle", event.target.value)} maxLength={120} placeholder="留空则使用文章标题" />
              </label>
              <label className="field field--wide">
                <span>SEO 描述</span>
                <textarea rows={2} value={form.seoDescription} onChange={(event) => update("seoDescription", event.target.value)} maxLength={300} placeholder="留空则使用文章摘要" />
              </label>
              <label className="check-field field--wide">
                <input type="checkbox" checked={form.sample} onChange={(event) => update("sample", event.target.checked)} />
                <span>标记为示例内容（公开页面会显示“示例文章”提示）</span>
              </label>
            </div>
          </details>
        </section>

        <div className="editor-tabs" role="tablist" aria-label="编辑与预览视图">
          <button type="button" role="tab" aria-selected={mobileView === "edit"} className={mobileView === "edit" ? "is-active" : ""} onClick={() => setMobileView("edit")}>编辑</button>
          <button type="button" role="tab" aria-selected={mobileView === "preview"} className={mobileView === "preview" ? "is-active" : ""} onClick={() => setMobileView("preview")}>预览</button>
        </div>

        <div className="editor-split" data-mobile-view={mobileView}>
          <section className="editor-pane editor-pane--edit" aria-label="Markdown 编辑">
            <div className="editor-pane__head">
              <span>Markdown</span>
              <div className="editor-toolbar" aria-label="Markdown 快捷操作">
                <button type="button" title="二级标题" onClick={() => insertAtCursor("## ", "", "小节标题")}>H2</button>
                <button type="button" title="加粗" onClick={() => insertAtCursor("**", "**", "重点文字")}>B</button>
                <button type="button" title="链接" onClick={() => insertAtCursor("[", "](https://)", "链接文字")}>链接</button>
                <button type="button" title="代码块" onClick={() => insertAtCursor("```\n", "\n```", "code")}>代码</button>
              </div>
            </div>
            <textarea
              ref={bodyRef}
              className="markdown-editor"
              value={form.body}
              onChange={(event) => update("body", event.target.value)}
              spellCheck={false}
              aria-label="文章 Markdown 正文"
              placeholder="从这里开始写正文… 支持 Markdown、标题、代码块、图片和链接。"
            />
            <div className="editor-pane__foot">
              <ImageUploadButton
                baseHead={baseHead}
                label="上传并插入图片"
                onUploaded={(result) => insertUploadedImage(result)}
              />
            </div>
          </section>

          <section className="editor-pane editor-pane--preview" aria-label="Markdown 实时预览">
            <div className="editor-pane__head">
              <span>实时预览</span>
              <small>内容已按 HTML 安全清理；图片经鉴权代理读取</small>
            </div>
            <article className="preview-article">
              {form.title && <h1>{form.title}</h1>}
              {form.description && <p className="preview-article__lead">{form.description}</p>}
              {form.body.trim() ? (
                <div className="prose" dangerouslySetInnerHTML={{ __html: previewHtml }} />
              ) : (
                <p className="preview-empty">左边开始写，这里会实时显示渲染结果。</p>
              )}
            </article>
          </section>
        </div>
      </div>

      {attempt && (
        <Modal
          title={
            attempt.targetStatus === "published"
              ? published
                ? "确认保存对已发布文章的修改？"
                : "确认发布这篇文章？"
              : "确认保存文章草稿？"
          }
          description={
            attempt.targetStatus === "published"
              ? "确认后会把发布改动写入待审核分支和 PR；由你在 GitHub 手动合并后才会更新 main 并触发部署。发布前请检查预览与提交信息。"
              : "草稿会写入待审核分支和 PR；公开站点只有在你手动合并后才会变化，已发布内容不受影响。"
          }
          width="38rem"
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
                {attempt.submitting
                  ? "正在提交…"
                  : attempt.error
                    ? "重试提交"
                    : attempt.targetStatus === "published"
                      ? "确认发布 / 保存"
                      : "确认保存草稿"}
              </button>
            </>
          }
        >
          {attempt.error && (
            <Notice tone="error">
              {attempt.error.message}
              {attempt.error.retryable ? "（同一操作可安全重试）" : ""}
            </Notice>
          )}
          <div className="preview-block">
            <span className="preview-block__label">{attempt.summary}</span>
            <ul className="change-list">
              {attempt.changes.map((change) => <li key={change}><code>{change}</code></li>)}
            </ul>
          </div>
          <label className="field">
            <span>规范提交信息（可在提交前修改）</span>
            <textarea
              rows={3}
              value={attempt.message}
              disabled={attempt.submitting || Boolean(attempt.error)}
              onChange={(event) => setAttempt({ ...attempt, message: event.target.value })}
            />
          </label>
          <p className="form-hint">
            提交信息由操作类型自动生成；服务端还会附加一行操作标识用于幂等恢复。不会强制推送或覆盖远端新提交。
          </p>
          {attempt.changes.length > 0 && (
            <p className="form-hint">将变更 {attempt.changes.length} 个仓库路径；原图不会额外保存。</p>
          )}
        </Modal>
      )}
    </>
  );
}
