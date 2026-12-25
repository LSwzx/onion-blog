import { useCallback, useEffect, useState } from "react";
import type { AuditEvent, AuditListResult } from "../../../shared/admin-contract";
import { apiRequest } from "../api";
import { Glyph, Notice, PageHeader, formatDateTime, shortSha } from "../components/UI";
import { errorMessage } from "../lib/errors";

const ACTION_LABELS: Record<string, string> = {
  "auth.login": "登录",
  "auth.logout": "退出登录",
  "post.publish": "发布文章",
  "post.update": "更新文章",
  "post.draft.save": "保存草稿",
  "post.delete": "删除文章",
  "post.save": "保存文章",
  "project.create": "创建项目",
  "project.update": "更新项目",
  "project.save": "保存项目",
  "project.delete": "删除项目",
  "friends.update": "更新友链",
  "navigation.update": "更新导航",
  "config.update": "更新配置",
  "asset.upload": "上传图片",
  "trash.restore": "恢复回收站条目",
  "trash.purge": "永久删除回收站条目",
};

export function AuditView() {
  const [data, setData] = useState<AuditListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await apiRequest<AuditListResult>("/api/audit?limit=120"));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <PageHeader
        kicker="SYSTEM / 操作审计"
        title="操作审计"
        description="成功与失败的登录、内容提交和权限拒绝记录会追加到独立的 system-audit 分支，不触发公开站点构建。"
        actions={
          <button className="button button--small button--ghost" type="button" disabled={loading} onClick={() => void load()}>
            <Glyph name="refresh" size={14} />
            {loading ? "读取中…" : "刷新审计"}
          </button>
        }
      />

      {error && <Notice tone="error" onClose={() => setError(null)}>{error}</Notice>}
      {data && !data.branchAvailable && (
        <Notice tone="info">审计分支尚未创建。管理员成功登录或提交内容后，系统会尝试创建并写入审计日志。</Notice>
      )}
      <p className="form-hint">
        审计事件不包含 Token、Cookie、密码或完整请求体。失败的登录尝试先进入 Worker 的持久化 outbox，下一次可用管理员凭据时会尝试追加到审计分支。
      </p>

      {!data && !error ? (
        <div className="content-loading"><span className="spinner" aria-hidden="true" /><p>正在读取审计事件…</p></div>
      ) : data && data.events.length === 0 ? (
        <div className="empty-state">
          <h2>还没有审计事件</h2>
          <p>成功登录、内容变更、失败尝试与权限拒绝会出现在这里。</p>
        </div>
      ) : data ? (
        <div className="table-card">
          <div className="table-scroll">
            <table className="admin-table audit-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>操作者</th>
                  <th>动作</th>
                  <th>对象</th>
                  <th>结果</th>
                  <th>提交 / 错误码</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((event: AuditEvent) => (
                  <tr key={event.id}>
                    <td><span className="table-date">{formatDateTime(event.time)}</span></td>
                    <td>
                      <span className="audit-actor">{event.actorLogin ?? "未认证"}</span>
                      {event.actorGitHubId !== null && <span className="table-subtitle">ID {event.actorGitHubId}</span>}
                    </td>
                    <td>{ACTION_LABELS[event.action] ?? event.action}</td>
                    <td>
                      <span className="audit-object">{event.objectType}</span>
                      <code className="audit-object-id">{event.objectId}</code>
                    </td>
                    <td>
                      <span className={`status-chip ${event.result === "success" ? "status-chip--ok" : event.result === "denied" ? "status-chip--draft" : "status-chip--error"}`}>
                        <span className="status-chip__dot" />
                        {event.result === "success" ? "成功" : event.result === "denied" ? "拒绝" : "失败"}
                      </span>
                    </td>
                    <td>
                      {event.commitSha && <code title={event.commitSha}>{shortSha(event.commitSha)}</code>}
                      {event.errorCode && <code>{event.errorCode}</code>}
                      {!event.commitSha && !event.errorCode && <span className="table-subtitle">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </>
  );
}
