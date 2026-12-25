import { useCallback, useEffect, useState } from "react";
import type { AdminSnapshot, SessionInfo } from "../../shared/admin-contract";
import {
  ApiError,
  UnauthorizedError,
  apiRequest,
  setCsrfToken,
  setUnauthorizedHandler,
} from "./api";
import { BuildStatusBanner } from "./components/BuildStatusBanner";
import { PendingReviewBanner } from "./components/PendingReviewBanner";
import { EmptyState, Glyph, Notice, PageHeader, shortSha, type GlyphName } from "./components/UI";
import { AuditView } from "./views/AuditView";
import { CollectionsView } from "./views/CollectionsView";
import { ConfigView } from "./views/ConfigView";
import { Dashboard } from "./views/Dashboard";
import { PostEditor } from "./views/PostEditor";
import { PostsView } from "./views/PostsView";
import { ProjectEditor } from "./views/ProjectEditor";
import { ProjectsView } from "./views/ProjectsView";
import { TrashView } from "./views/TrashView";
import { publicSiteBase, type CommitEvent } from "./types";

interface NavItem {
  href: string;
  label: string;
  icon: GlyphName;
  section?: "system";
}

const navItems: NavItem[] = [
  { href: "", label: "概览", icon: "dashboard" },
  { href: "posts", label: "文章", icon: "article" },
  { href: "projects", label: "项目", icon: "project" },
  { href: "friends", label: "友链", icon: "friends" },
  { href: "navigation", label: "导航", icon: "navigation" },
  { href: "config", label: "站点配置", icon: "settings", section: "system" },
  { href: "trash", label: "回收站", icon: "trash", section: "system" },
  { href: "audit", label: "操作审计", icon: "audit", section: "system" },
];

const authErrorMessages: Record<string, string> = {
  invalid_state: "登录状态无效或已过期，请重新发起 GitHub 登录。",
  not_allowed: "当前 GitHub 账号不在管理员 allowlist 中，未获授权。",
  oauth_cancelled: "你取消了 GitHub 授权，或授权请求不完整。",
  token_exchange_failed: "与 GitHub 交换授权码失败，请稍后重试。",
  user_lookup_failed: "无法读取 GitHub 用户身份，请稍后重试。",
  oauth_not_configured: "Worker 还没有配置 GitHub App OAuth。",
};

function readHashRoute(): string {
  return window.location.hash.replace(/^#\/?/, "").replace(/\/+$/, "");
}

export function App() {
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined);
  const [snapshot, setSnapshot] = useState<AdminSnapshot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [route, setRoute] = useState(readHashRoute);
  const [lastCommit, setLastCommit] = useState<CommitEvent | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [oauthConfigured, setOauthConfigured] = useState<boolean | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    const onHashChange = () => setRoute(readHashRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCsrfToken("");
      setSession(null);
      setSnapshot(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const info = await apiRequest<SessionInfo>("/api/me");
        if (!active) return;
        setCsrfToken(info.csrfToken);
        setSession(info);
      } catch (error) {
        if (!active) return;
        setSession(null);
        if (!(error instanceof UnauthorizedError)) {
          setBootError(error instanceof ApiError ? error.message : "无法确认管理员会话");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (session === null) {
      let active = true;
      apiRequest<{ oauthConfigured: boolean }>("/api/health")
        .then((health) => {
          if (active) {
            setOauthConfigured(health.oauthConfigured);
            setHealthError(null);
          }
        })
        .catch((error) => {
          if (active) {
            setOauthConfigured(null);
            setHealthError(error instanceof ApiError ? error.message : "无法连接 Worker 服务");
          }
        });
      return () => {
        active = false;
      };
    }
  }, [session]);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest<AdminSnapshot>("/api/bootstrap");
      setSnapshot(data);
      setBootError(null);
    } catch (error) {
      if (error instanceof ApiError) {
        setBootError(error.message);
      }
      throw error;
    }
  }, []);

  useEffect(() => {
    if (!session) {
      return;
    }
    setSnapshot(null);
    void refresh().catch(() => undefined);
  }, [session, refresh]);

  useEffect(() => {
    if (route) {
      window.scrollTo({ top: 0 });
    }
  }, [route]);

  useEffect(() => {
    const base = route ? route.split("/")[0] : "概览";
    const label = navItems.find((item) => item.href === base)?.label ?? "管理后台";
    document.title = `${label} · Onion Blog 管理后台`;
  }, [route]);

  const navigate = useCallback((hash: string) => {
    const clean = hash.replace(/^#?\/?/, "");
    if (readHashRoute() === clean) {
      return;
    }
    window.location.hash = clean ? `#/${clean}` : "#/";
  }, []);

  const onCommitted = useCallback(async (event: CommitEvent) => {
    setLastCommit(event.pendingReview ? null : event);
    await refresh().catch(() => undefined);
  }, [refresh]);

  async function handleRefresh(): Promise<void> {
    setRefreshing(true);
    try {
      await refresh();
    } catch {
      // bootError already contains the message
    } finally {
      setRefreshing(false);
    }
  }

  async function handleLogout(): Promise<void> {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch {
      // Even if GitHub/audit is unavailable the local session is cleared by the server.
    }
    setCsrfToken("");
    setSession(null);
    setSnapshot(null);
    setLastCommit(null);
  }

  if (session === undefined) {
    return (
      <div className="center-screen">
        <div className="brand-mark" aria-hidden="true"><Glyph name="settings" size={28} /></div>
        <p>正在确认管理员会话…</p>
      </div>
    );
  }

  if (session === null) {
    const authErrorCode = new URLSearchParams(window.location.search).get("auth_error");
    return (
      <LoginScreen
        configured={oauthConfigured}
        error={authErrorCode ? authErrorMessages[authErrorCode] ?? "登录失败，请重新尝试。" : bootError ?? healthError}
      />
    );
  }

  const publicBase = snapshot ? publicSiteBase(snapshot) : "/";
  const routeBase = route ? route.split("/")[0] : "";
  const sidebarSections: Array<"main" | "system"> = ["main", "system"];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="sidebar__brand" href="#/" aria-label="管理后台概览">
          <span className="sidebar__mark" aria-hidden="true">◉</span>
          <span>
            <strong>onion.blog</strong>
            <small>ADMIN CONSOLE</small>
          </span>
        </a>

        <nav className="sidebar__nav" aria-label="管理后台导航">
          {sidebarSections.map((section) => (
            <div className="sidebar__section" key={section}>
              <p className="sidebar__section-title">{section === "main" ? "内容" : "系统"}</p>
              {navItems
                .filter((item) => (item.section ?? "main") === section)
                .map((item) => {
                  const active = item.href === "" ? routeBase === "" : routeBase === item.href;
                  return (
                    <a
                      key={item.href || "dashboard"}
                      className={`sidebar__link ${active ? "is-active" : ""}`}
                      href={item.href ? `#/${item.href}` : "#/"}
                      aria-current={active ? "page" : undefined}
                    >
                      <Glyph name={item.icon} size={17} />
                      <span>{item.label}</span>
                    </a>
                  );
                })}
            </div>
          ))}
        </nav>

        <div className="sidebar__foot">
          <p className="sidebar__repo">{session.repository}</p>
          <p className="sidebar__branch">branch / {snapshot?.branch ?? session.branch}</p>
          <p className="sidebar__repo">worker origin / 同源 Cookie</p>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__repo">
            <span className="topbar__status-dot" aria-hidden="true" />
            <span>GitHub App</span>
            <span className="topbar__sep">/</span>
            <code>{snapshot ? shortSha(snapshot.head) : "—"}</code>
          </div>
          <div className="topbar__actions">
            <a className="button button--small button--ghost" href={publicBase} target="_blank" rel="noreferrer">
              打开博客
              <Glyph name="external" size={13} />
            </a>
            <button
              className="button button--small button--ghost"
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing || !snapshot}
            >
              <Glyph name="refresh" size={14} />
              {refreshing ? "刷新中…" : "刷新仓库"}
            </button>
            <span className="topbar__user" title={`GitHub ID ${session.user.id}`}>
              <span className="topbar__avatar" aria-hidden="true">
                {(session.user.login[0] ?? "A").toUpperCase()}
              </span>
              <span>{session.user.login}</span>
            </span>
            <button className="button button--small button--ghost" type="button" onClick={() => void handleLogout()}>
              <Glyph name="logout" size={14} />
              退出
            </button>
          </div>
        </header>

        <main className="content">
          {lastCommit && <BuildStatusBanner event={lastCommit} onClose={() => setLastCommit(null)} />}
          {snapshot?.pendingReview && <PendingReviewBanner snapshot={snapshot} />}
          {bootError && <Notice tone="error" onClose={() => setBootError(null)}>{bootError}</Notice>}

          {!snapshot ? (
            bootError ? (
              <EmptyState
                title="仓库内容暂时无法读取"
                description={bootError}
                action={
                  <button className="button button--primary" type="button" onClick={() => void handleRefresh()}>
                    重试
                  </button>
                }
              />
            ) : (
              <div className="content-loading">
                <span className="spinner" aria-hidden="true" />
                <p>正在读取仓库内容与配置…</p>
              </div>
            )
          ) : (
            <AdminView
              route={route}
              snapshot={snapshot}
              session={session}
              publicBase={publicBase}
              navigate={navigate}
              refresh={refresh}
              onCommitted={onCommitted}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function AdminView({
  route,
  snapshot,
  session,
  publicBase,
  navigate,
  refresh,
  onCommitted,
}: {
  route: string;
  snapshot: AdminSnapshot;
  session: SessionInfo;
  publicBase: string;
  navigate: (hash: string) => void;
  refresh: () => Promise<void>;
  onCommitted: (event: CommitEvent) => void;
}) {
  const [first, second, ...rest] = route.split("/").filter(Boolean);
  const viewProps = { snapshot, session, publicBase, navigate, refresh, onCommitted };

  if (!first) {
    return <Dashboard {...viewProps} />;
  }
  if (first === "posts") {
    if (!second) return <PostsView {...viewProps} />;
    const post = second === "new" ? null : snapshot.posts.find((entry) => entry.id === second) ?? null;
    if (second !== "new" && !post) {
      return (
        <EmptyState
          title="文章不存在"
          description="它可能被删除或改名了。"
          action={<button className="button button--ghost" onClick={() => navigate("posts")}>返回文章列表</button>}
        />
      );
    }
    return <PostEditor key={second} {...viewProps} isNew={second === "new"} existingPost={post} />;
  }
  if (first === "projects") {
    if (!second) return <ProjectsView {...viewProps} />;
    const project = second === "new" ? null : snapshot.projects.find((entry) => entry.id === second) ?? null;
    if (second !== "new" && !project) {
      return (
        <EmptyState
          title="项目不存在"
          description="它可能被删除或改名了。"
          action={<button className="button button--ghost" onClick={() => navigate("projects")}>返回项目列表</button>}
        />
      );
    }
    return <ProjectEditor key={second} {...viewProps} isNew={second === "new"} existingProject={project} />;
  }
  if (first === "friends") {
    return <CollectionsView key="friends" {...viewProps} kind="friends" />;
  }
  if (first === "navigation") {
    return <CollectionsView key="navigation" {...viewProps} kind="navigation" />;
  }
  if (first === "config") {
    return <ConfigView {...viewProps} />;
  }
  if (first === "trash") {
    return <TrashView {...viewProps} />;
  }
  if (first === "audit") {
    return <AuditView />;
  }

  return (
    <EmptyState
      title="找不到这个管理页面"
      description={rest.length > 0 ? "地址可能输入有误。" : "从左侧导航重新选择。"}
      action={<button className="button button--primary" onClick={() => navigate("")}>回到概览</button>}
    />
  );
}

function LoginScreen({
  configured,
  error,
}: {
  configured: boolean | null;
  error: string | null;
}) {
  let loginMessage = error;
  if (error === "OAUTH_NOT_CONFIGURED" || error === authErrorMessages.oauth_not_configured) {
    loginMessage = authErrorMessages.oauth_not_configured;
  }

  return (
    <div className="login-shell">
      <div className="login-card">
        <p className="login-kicker">ONION.BLOG / ADMIN</p>
        <h1>先证明你是管理员。</h1>
        <p className="login-lead">
          管理后台只允许配置在 Worker 服务端 allowlist 中的 GitHub 账号登录。浏览器不会接触 GitHub Token，所有写入在服务端重新校验权限。
        </p>

        {loginMessage && (
          <Notice tone="error">{loginMessage}</Notice>
        )}
        {configured === false && (
          <Notice tone="info">
            当前 Worker 尚未配置 OAuth：需要设置 GitHub App Client ID/Secret、管理员 allowlist 与会话加密密钥。部署检查清单见{" "}
            <code>docs/stage-06-07-admin-and-security-report.md</code>。
          </Notice>
        )}
        {configured === null && !loginMessage && <p className="login-note">正在检查 Worker 配置…</p>}

        {configured ? (
          <a className="button button--primary login-button" href="/auth/login">
            使用 GitHub 登录
            <Glyph name="arrow" size={17} />
          </a>
        ) : (
          <button className="button button--primary login-button" type="button" disabled>
            使用 GitHub 登录
            <Glyph name="arrow" size={17} />
          </button>
        )}

        <div className="login-notes">
          <p><strong>只有服务端允许的账号</strong> 经过 GitHub OAuth 登录后能进入后台。</p>
          <p><strong>不开放注册、邀请或多人管理。</strong> 会话采用 HttpOnly Cookie，退出即失效。</p>
          <p><strong>所有内容写入</strong> 都以短生命周期用户令牌在 Worker 中完成；保存只生成待审核 PR，必须由你在 GitHub 手动合并后才会进入 main 并上线。</p>
        </div>
      </div>
      <div className="login-art" aria-hidden="true">
        <div className="login-art__rings"><span /><span /><span /><span /></div>
        <p>STATIC FRONTEND<br />+<br />TRUSTED CONTROL PLANE</p>
        <small>NO TOKEN IN THE BROWSER / NO DATABASE / GIT AS SOURCE</small>
      </div>
    </div>
  );
}
