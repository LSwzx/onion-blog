import { useEffect, useMemo, useState } from "react";
import {
  CONFIG_LABELS,
  CONFIG_NAMES,
  type ConfigName,
  type JsonValue,
  type OperationPreview,
  type OperationRequest,
} from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader } from "../components/UI";
import { errorMessage } from "../lib/errors";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

function pretty(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

interface ConfigAttempt {
  key: string;
  operation: OperationRequest;
  message: string;
  summary: string;
  changes: string[];
  submitting: boolean;
  error: { message: string; retryable: boolean } | null;
}

const CONFIG_HINTS: Record<ConfigName, string> = {
  site: "站点名、字标、URL、base 子路径、起始年份与仓库地址。修改 base 会影响所有站内链接。",
  profile: "首页名片使用的昵称、头像、简介、方向与技能。未确认的资料请保持明确占位。",
  homepage: "首页主标题、简介、行动按钮与三张原则卡片。",
  theme: "默认主题模式与装饰动效默认开关；访客仍可在浏览器中覆盖。",
  social: "页脚/首页使用的社交入口数组。",
  footer: "页脚标语。",
  seo: "默认标题模板、描述与 Twitter Card 类型。",
  comments: "Giscus 评论配置。后端与前端评论组件已实现；真实评论仍需安装 Giscus GitHub App 后才能启用。",
};

export function ConfigView({ snapshot, onCommitted }: ViewProps) {
  const [selected, setSelected] = useState<ConfigName>("site");
  const config = snapshot.configs.find((file) => file.name === selected);
  const baseline = useMemo(() => (config ? pretty(config.data) : ""), [config]);
  const [text, setText] = useState(baseline);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [attempt, setAttempt] = useState<ConfigAttempt | null>(null);
  const [validating, setValidating] = useState(false);

  useEffect(() => {
    setText(baseline);
    setNotice(null);
    setAttempt(null);
  }, [baseline, selected]);

  const dirty = text !== baseline;
  const selectedLabel = CONFIG_LABELS[selected];

  function selectConfig(name: ConfigName): void {
    if (name === selected) return;
    if (dirty && !window.confirm("当前配置有未保存修改，切换后会丢失。继续切换吗？")) {
      return;
    }
    setSelected(name);
  }

  async function openConfirm(): Promise<void> {
    if (validating || !dirty) return;
    let data: unknown;
    try {
      data = JSON.parse(text) as unknown;
    } catch {
      setNotice({ tone: "error", text: "当前文本不是有效的 JSON，请修正语法后再保存。" });
      return;
    }
    const operation: OperationRequest = {
      kind: "config.save",
      name: selected,
      data: data as JsonValue,
      baseHead: snapshot.head,
    };
    const key = newOperationId();
    setValidating(true);
    setNotice(null);
    try {
      const preview: OperationPreview = await validateOperation(operation, key);
      setAttempt({
        key,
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
      setAttempt(null);
      setNotice({ tone: "success", text: `已保存待审核 ${result.commitSha.slice(0, 7)}：${result.message}` });
      await onCommitted(result);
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
        kicker="SYSTEM / 配置中心"
        title="站点配置"
        description="逐个文件管理 config/*.json。保存前先进行 JSON 语法检查与服务端 Zod Schema 校验；保存只会生成待审核改动，由你在 GitHub 手动合并后才进入 main。"
      />

      {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
      {!dirty && !notice && <p className="form-hint">当前选中：{selectedLabel}。还没有未保存的修改。</p>}

      <div className="config-layout">
        <nav className="config-tabs" aria-label="配置文件列表">
          {CONFIG_NAMES.map((name) => {
            const file = snapshot.configs.find((entry) => entry.name === name);
            return (
              <button
                key={name}
                type="button"
                className={`config-tab ${name === selected ? "is-active" : ""}`}
                aria-current={name === selected ? "true" : undefined}
                onClick={() => selectConfig(name)}
              >
                <span>
                  <strong>{CONFIG_LABELS[name]}</strong>
                  <small>config/{name}.json</small>
                </span>
                {!file && <span className="mini-badge mini-badge--muted">缺失</span>}
              </button>
            );
          })}
        </nav>

        <section className="panel config-panel">
          <div className="panel__head">
            <div>
              <p className="panel__kicker">config / {selected}.json</p>
              <h2>{selectedLabel}</h2>
              <p className="panel__note">{CONFIG_HINTS[selected]}</p>
            </div>
            <button className="button button--primary" type="button" disabled={!dirty || validating} onClick={() => void openConfirm()}>
              <Glyph name="save" size={15} />
              {validating ? "正在校验…" : dirty ? "校验并保存" : "没有未保存的修改"}
            </button>
          </div>
          <label className="field">
            <span className="sr-only">config/{selected}.json</span>
            <textarea
              className="config-editor"
              value={text}
              spellCheck={false}
              onChange={(event) => {
                setText(event.target.value);
                setNotice(null);
              }}
              aria-label={`${selectedLabel} JSON 配置`}
            />
          </label>
          <p className="form-hint">
             保存会先把配置改动写入待审核分支和 PR，不会立即修改 GitHub main 或触发线上部署。由你在 GitHub 手动合并后才会生效。若 Schema 不接受某项值，此处会显示字段路径与原因，不会提交。
          </p>
        </section>
      </div>

      {attempt && (
        <Modal
          title={`确认保存“${selectedLabel}”配置？`}
          description="配置已通过服务端校验。提交会写入待审核分支并更新 PR；你手动合并后才会更新 main 和线上站点。请确认提交信息。"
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
