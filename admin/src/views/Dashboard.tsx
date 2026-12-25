import type { ViewProps } from "../types";
import { Glyph, PageHeader, formatDateTime, shortSha, type GlyphName } from "../components/UI";

export function Dashboard({ snapshot, navigate }: ViewProps) {
  const published = snapshot.posts.filter((post) => post.data.status === "published").length;
  const drafts = snapshot.posts.length - published;
  const samplePosts = snapshot.posts.filter((post) => post.data.sample).length;
  const friendCount = snapshot.friends.items.length;
  const navCount = snapshot.navigation.items.length;

  const stats: Array<{
    label: string;
    value: string | number;
    note: string;
    href: string;
    icon: GlyphName;
  }> = [
    { label: "文章", value: snapshot.posts.length, note: `${published} 已发布 · ${drafts} 草稿`, href: "posts", icon: "article" },
    { label: "项目", value: snapshot.projects.length, note: `${snapshot.projects.filter((p) => p.data.featured).length} 个精选`, href: "projects", icon: "project" },
    { label: "友链", value: friendCount, note: `${snapshot.friends.groups.length} 个分组`, href: "friends", icon: "friends" },
    { label: "导航", value: navCount, note: `${snapshot.navigation.groups.length} 个分类`, href: "navigation", icon: "navigation" },
  ];

  return (
    <>
      <PageHeader
        kicker="OVERVIEW / 概览"
        title="后台概览"
        description="管理文章、项目、友链、导航与站点配置。每次写入都经过服务端校验，先保存为待审核 PR，由你在 GitHub 手动合并后才进入 main 并上线。"
      />

      <section className="stat-grid" aria-label="内容统计">
        {stats.map((stat) => (
          <button className="stat-card" key={stat.label} type="button" onClick={() => navigate(stat.href)}>
            <span className="stat-card__icon"><Glyph name={stat.icon} size={19} /></span>
            <span className="stat-card__value">{stat.value}</span>
            <span className="stat-card__label">{stat.label}</span>
            <span className="stat-card__note">{stat.note}</span>
          </button>
        ))}
      </section>

      <div className="dashboard-grid">
        <section className="panel">
          <div className="panel__head">
            <div>
              <p className="panel__kicker">REPOSITORY / 仓库</p>
              <h2>当前提交基线</h2>
            </div>
            <span className="status-chip status-chip--ok"><span className="status-chip__dot" />已连接</span>
          </div>
          <dl className="facts">
            <div><dt>仓库</dt><dd>{snapshot.repository}</dd></div>
            <div><dt>分支</dt><dd>{snapshot.branch}</dd></div>
            <div><dt>HEAD</dt><dd><code>{shortSha(snapshot.head)}</code></dd></div>
            <div><dt>读取时间</dt><dd>{formatDateTime(snapshot.loadedAt)}</dd></div>
          </dl>
          <p className="panel__note">
             编辑内容会在浏览器本地自动保存；确认提交只会写入待审核 PR，不会直接改动 main。合并后 GitHub Pages 才会部署新版本。
          </p>
        </section>

        <section className="panel">
          <div className="panel__head">
            <div>
              <p className="panel__kicker">QUICK START / 快捷入口</p>
              <h2>接下来做什么？</h2>
            </div>
          </div>
          <div className="quick-actions">
            <button type="button" className="quick-action" onClick={() => navigate("posts/new")}>
              <Glyph name="plus" size={16} />
              <span><strong>新建文章</strong><small>从 Markdown 草稿开始</small></span>
            </button>
            <button type="button" className="quick-action" onClick={() => navigate("projects/new")}>
              <Glyph name="plus" size={16} />
              <span><strong>新建项目</strong><small>可选详情页与封面</small></span>
            </button>
            <button type="button" className="quick-action" onClick={() => navigate("trash")}>
              <Glyph name="trash" size={16} />
              <span><strong>查看回收站</strong><small>{snapshot.trash.length} 个条目待处理</small></span>
            </button>
            <button type="button" className="quick-action" onClick={() => navigate("audit")}>
              <Glyph name="audit" size={16} />
              <span><strong>操作审计</strong><small>登录、提交与失败记录</small></span>
            </button>
          </div>
        </section>
      </div>

      {(samplePosts > 0 || snapshot.projects.some((project) => project.data.sample) || snapshot.friends.demo) && (
        <div className="notice notice--info dashboard-note" role="note">
          <span className="notice__icon"><Glyph name="alert" size={16} /></span>
          <div className="notice__content">
            <strong>仓库中仍有示例内容。</strong>
            当前 {samplePosts} 篇文章、{snapshot.projects.filter((p) => p.data.sample).length} 个项目和友链模块含示例标记；发布真实内容前请替换或删除它们。
          </div>
        </div>
      )}
    </>
  );
}
