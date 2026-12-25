import { useLayoutEffect, useMemo, useState } from "react";
import type {
  FriendsData,
  FriendGroup,
  FriendItem,
  NavigationData,
  NavigationGroup,
  NavigationItem,
  OperationPreview,
  OperationRequest,
} from "../../../shared/admin-contract";
import { newOperationId } from "../api";
import { Glyph, Modal, Notice, PageHeader } from "../components/UI";
import { errorMessage } from "../lib/errors";
import { executeOperation, validateOperation } from "../lib/operations";
import type { ViewProps } from "../types";

type CollectionKind = "friends" | "navigation";
type CollectionData = FriendsData | NavigationData;
type Group = FriendGroup | NavigationGroup;
type Item = FriendItem | NavigationItem;

interface CollectionAttempt {
  key: string;
  operation: OperationRequest;
  message: string;
  summary: string;
  changes: string[];
  submitting: boolean;
  error: { message: string; retryable: boolean } | null;
}

function uniqueId(prefix: string, used: Iterable<string>): string {
  const taken = new Set(used);
  let index = 1;
  let candidate = `${prefix}-${Date.now().toString(36)}`;
  while (taken.has(candidate)) {
    index += 1;
    candidate = `${prefix}-${Date.now().toString(36)}-${index}`;
  }
  return candidate;
}

function nextOrder(items: Array<{ order: number }>): number {
  return items.reduce((maximum, item) => Math.max(maximum, item.order), 0) + 10;
}

export function CollectionsView({
  snapshot,
  onCommitted,
  kind,
}: ViewProps & { kind: CollectionKind }) {
  const initial = (kind === "friends" ? snapshot.friends : snapshot.navigation) as CollectionData;
  const [data, setData] = useState<CollectionData>(() => JSON.parse(JSON.stringify(initial)) as CollectionData);
  const [baseHead, setBaseHead] = useState(snapshot.head);
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(initial));
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [attempt, setAttempt] = useState<CollectionAttempt | null>(null);
  const [validating, setValidating] = useState(false);

  const dirty = useMemo(() => JSON.stringify(data) !== savedJson, [data, savedJson]);
  useLayoutEffect(() => {
    if (!dirty) setBaseHead(snapshot.head);
  }, [dirty, snapshot.head]);
  const isFriends = kind === "friends";
  const title = isFriends ? "友链" : "导航";
  const description = isFriends
    ? "Logo 墙条目按分组与 order 升序展示。保存时从数组移除的条目会写入回收站，而不是直接消失。"
    : "导航站点按分类与 order 升序展示。关键词参与全站搜索；移除的条目会进入回收站。";

  function updateAll(mutator: (current: CollectionData) => CollectionData): void {
    setData((current) => mutator(current));
    setNotice(null);
  }

  function updateGroup(index: number, patch: Partial<Group>): void {
    updateAll((current) => ({
      ...current,
      groups: current.groups.map((group, groupIndex) => (groupIndex === index ? { ...group, ...patch } : group)),
    }) as CollectionData);
  }

  function updateItem(index: number, patch: Record<string, unknown>): void {
    updateAll((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    }) as CollectionData);
  }

  function addGroup(): void {
    updateAll((current) => {
      const group: Group = {
        id: uniqueId("group", current.groups.map((entry) => entry.id)),
        name: "新分组",
        description: "",
        order: nextOrder(current.groups),
      };
      return { ...current, groups: [...current.groups, group] } as CollectionData;
    });
  }

  function removeGroup(index: number): void {
    updateAll((current) => {
      const removed = current.groups[index];
      if (!removed) return current;
      return {
        ...current,
        groups: current.groups.filter((_, groupIndex) => groupIndex !== index),
        items: current.items.filter((item) => item.group !== removed.id),
      } as CollectionData;
    });
  }

  function addItem(): void {
    updateAll((current) => {
      const group = current.groups[0];
      if (!group) return current;
      const common = {
        id: uniqueId("item", current.items.map((entry) => entry.id)),
        name: isFriends ? "新友链" : "新站点",
        url: "https://example.com/",
        description: isFriends ? "请填写网站简介" : "请填写网站描述",
        group: group.id,
        order: nextOrder(current.items),
      };
      const item = isFriends
        ? { ...common, logo: "", favicon: "" }
        : { ...common, icon: "", keywords: [] };
      return { ...current, items: [...current.items, item] } as CollectionData;
    });
  }

  function removeItem(index: number): void {
    updateAll((current) => ({
      ...current,
      items: current.items.filter((_, itemIndex) => itemIndex !== index),
    }) as CollectionData);
  }

  async function openConfirm(): Promise<void> {
    if (validating || !dirty) return;
    if (data.groups.length === 0) {
      setNotice({ tone: "error", text: "至少需要保留一个分组。" });
      return;
    }
    const operation: OperationRequest = isFriends
      ? { kind: "friends.save", data: data as FriendsData, baseHead }
      : { kind: "navigation.save", data: data as NavigationData, baseHead };
    const key = newOperationId();
    setValidating(true);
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
      // Keep the confirmation modal open until the refreshed snapshot is in
      // props, otherwise an immediate route change could mount the next view
      // with the previous head as its baseline.
      await onCommitted(result);
      setBaseHead(result.newHead);
      setSavedJson(JSON.stringify(data));
      setAttempt(null);
      setNotice({ tone: "success", text: `已保存待审核 ${result.commitSha.slice(0, 7)}：${result.message}` });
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
        kicker={`CONTENT / ${title.toUpperCase()}`}
        title={title}
        description={description}
        actions={
          <div className="page-head__buttons">
            <button className="button button--primary" type="button" disabled={!dirty || validating} onClick={() => void openConfirm()}>
              <Glyph name="save" size={15} />
              {validating ? "正在校验…" : dirty ? "保存变更" : "没有未保存的修改"}
            </button>
          </div>
        }
      />

      {notice && <Notice tone={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Notice>}
      {snapshot.head !== baseHead && (
        <Notice tone="error">工作区已更新，当前编辑基于旧基线。保存时会被服务端以冲突拒绝；请保留本地字段后刷新页面。</Notice>
      )}
      {!isFriends && <Notice tone="info">导航链接只允许 http/https；关键词用逗号分隔，会在保存前自动去重。</Notice>}

      <div className="collection-toolbar">
        <span className={`status-chip ${dirty ? "status-chip--draft" : "status-chip--ok"}`}>
          <span className="status-chip__dot" />
          {dirty ? "有未保存的修改" : "与仓库一致"}
        </span>
        <span className="collection-toolbar__count">{data.groups.length} 个分组 · {data.items.length} 个条目</span>
        <label className="check-field">
          <input
            type="checkbox"
            checked={data.demo ?? false}
            onChange={(event) => updateAll((current) => ({ ...current, demo: event.target.checked }) as CollectionData)}
          />
          <span>示例数据提示</span>
        </label>
      </div>

      <section className="panel collection-panel">
        <div className="panel__head">
          <div>
            <p className="panel__kicker">GROUPS / 分组</p>
            <h2>分组与排序</h2>
          </div>
          <button className="button button--small button--ghost" type="button" onClick={addGroup}>
            <Glyph name="plus" size={14} />添加分组
          </button>
        </div>
        {data.groups.length === 0 && <p className="form-hint">还没有分组，请先添加一个。</p>}
        <div className="collection-groups">
          {data.groups.map((group, index) => (
            <div className="group-editor" key={group.id}>
              <div className="group-editor__id">
                <code>{group.id}</code>
                <button type="button" className="icon-button icon-button--danger" aria-label={`删除分组 ${group.name}`} onClick={() => removeGroup(index)}>
                  <Glyph name="trash" size={15} />
                </button>
              </div>
              <div className="group-editor__fields">
                <label className="field">
                  <span>名称</span>
                  <input value={group.name} onChange={(event) => updateGroup(index, { name: event.target.value })} maxLength={40} />
                </label>
                <label className="field">
                  <span>排序</span>
                  <input type="number" step="1" value={group.order} onChange={(event) => updateGroup(index, { order: Number(event.target.value) })} />
                </label>
                <label className="field group-editor__description">
                  <span>说明（可空）</span>
                  <input value={group.description} onChange={(event) => updateGroup(index, { description: event.target.value })} maxLength={240} />
                </label>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel collection-panel">
        <div className="panel__head">
          <div>
            <p className="panel__kicker">ITEMS / 条目</p>
            <h2>{isFriends ? "友链条目" : "导航站点"}</h2>
          </div>
          <button className="button button--small button--ghost" type="button" onClick={addItem} disabled={data.groups.length === 0}>
            <Glyph name="plus" size={14} />添加条目
          </button>
        </div>
        {data.items.length === 0 && <p className="form-hint">还没有条目。删除分组会同时移除其中的条目；保存后两者都会进入回收站。</p>}
        <div className="collection-items">
          {data.items.map((item, index) => {
            const friend = isFriends ? (item as FriendItem) : null;
            const nav = !isFriends ? (item as NavigationItem) : null;
            return (
              <article className="item-editor" key={item.id}>
                <div className="item-editor__top">
                  <code>{item.id}</code>
                  <div className="item-editor__top-right">
                    <label className="inline-field">
                      <span>分组</span>
                      <select value={item.group} onChange={(event) => updateItem(index, { group: event.target.value })}>
                        {data.groups.map((group) => (
                          <option key={group.id} value={group.id}>{group.name}（{group.id}）</option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-field">
                      <span>排序</span>
                      <input type="number" step="1" value={item.order} onChange={(event) => updateItem(index, { order: Number(event.target.value) })} />
                    </label>
                    <button type="button" className="icon-button icon-button--danger" aria-label={`删除条目 ${item.name}`} onClick={() => removeItem(index)}>
                      <Glyph name="trash" size={15} />
                    </button>
                  </div>
                </div>
                <div className="form-grid">
                  <label className="field">
                    <span>名称 <em>*</em></span>
                    <input value={item.name} onChange={(event) => updateItem(index, { name: event.target.value })} maxLength={40} />
                  </label>
                  <label className="field">
                    <span>链接 <em>*</em></span>
                    <input type="url" value={item.url} onChange={(event) => updateItem(index, { url: event.target.value })} placeholder="https://..." />
                  </label>
                  <label className="field field--wide">
                    <span>简介 <em>*</em></span>
                    <textarea rows={2} value={item.description} onChange={(event) => updateItem(index, { description: event.target.value })} maxLength={500} />
                  </label>
                  {friend && (
                    <>
                      <label className="field">
                        <span>Logo 路径（可空）</span>
                        <input value={friend.logo} onChange={(event) => updateItem(index, { logo: event.target.value })} placeholder="/images/friends/logo.svg 或 /uploads/..." />
                      </label>
                      <label className="field">
                        <span>Favicon 路径（可空）</span>
                        <input value={friend.favicon} onChange={(event) => updateItem(index, { favicon: event.target.value })} placeholder="没有 Logo 时的备选" />
                      </label>
                    </>
                  )}
                  {nav && (
                    <>
                      <label className="field">
                        <span>图标路径（可空）</span>
                        <input value={nav.icon} onChange={(event) => updateItem(index, { icon: event.target.value })} placeholder="/images/navigation/icon.svg 或 /uploads/..." />
                      </label>
                      <label className="field">
                        <span>搜索关键词</span>
                        <input
                          value={nav.keywords.join(", ")}
                          onChange={(event) =>
                            updateItem(index, {
                              keywords: [...new Set(event.target.value.split(/[,，]/).map((value) => value.trim()).filter(Boolean))],
                            })
                          }
                          placeholder="用逗号分隔，例如 Astro, 静态站点"
                        />
                      </label>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {attempt && (
        <Modal
          title={`确认保存${title}变更？`}
          description="确认后会把改动保存到待审核分支并更新 PR，由你在 GitHub 手动合并后才进入 main。被移除的条目会先进入回收站；提交前可修改提交信息。"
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
            {attempt.changes.some((change) => change.includes(".trash/")) && (
              <p className="form-hint">本次移除的条目会同时生成回收站记录，可以从回收站恢复。</p>
            )}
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
