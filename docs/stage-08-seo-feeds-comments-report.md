# 阶段八：SEO、RSS/Sitemap 与评论准备报告

- 交付日期：2026-12-25
- 范围：第八阶段——RSS、Sitemap、robots、完整页面 SEO、Giscus 评论组件与隐私披露
- 结果：**本机实现与自动化验收通过；评论代码与启用路径已验证，但 Giscus GitHub App 未安装，因此真实评论区保持禁用；尚未部署到 GitHub Pages / Cloudflare。**
- 本阶段完成后停止；没有开始第九阶段（Pages/Worker 真实部署与线上验收）。

## 1. 结论

第八阶段补齐了公开站的分发与发现层：

- 构建生成 `/onion-blog/rss.xml`、`/onion-blog/sitemap.xml`、`/onion-blog/robots.txt`。
- 首页、文章页、项目详情页及其他公开页面具备 canonical、OG/Twitter 图片、文章元数据、RSS/Sitemap 发现链接与 JSON-LD；搜索页和 404 明确 `noindex`。
- 新增 1200×630 默认社交卡片 PNG 与生成脚本；新增 `/privacy/` 隐私说明，真实披露静态托管、搜索、RSS、公开仓库与 Giscus/GitHub 第三方边界。
- 文章详情与项目详情页可在配置完整且启用后显示 Giscus 评论区；访客**必须点击“加载评论”**才会创建 `https://giscus.app/client.js` 脚本并连接第三方，加载前没有 Giscus 请求。
- GitHub Discussions 已通过 `gh api` 开启（`has_discussions=true`），并读取了仓库 ID 与默认分类 ID；但探查 `https://giscus.app/api/discussions` 返回 `403 {"error":"giscus is not installed on this repository"}`，确认 Giscus GitHub App 尚未安装。
- 因 Giscus App 缺失，`config/comments.json` 的 `enabled` 保持 `false`；评论组件、启用路径和隐私文案已在临时启用配置下用浏览器与脚本请求拦截验证，然后恢复禁用配置并重建最终产物。

## 2. 交付物

### 2.1 RSS

文件：`src/pages/rss.xml.ts`

- 使用官方 `@astrojs/rss@4.0.20`，不手写 RSS XML 转义/日期模板。
- 只调用 `getPublishedPosts()`；草稿在数据查询阶段排除，不在 UI 隐藏。
- 每条：标题、摘要、发布日期（优先 `updated`，否则 `date`）、绝对项目子路径链接、`guid isPermaLink="true"`、分类、标签与作者。
- 频道：站点名、SEO 描述、`language=zh-CN`、`lastBuildDate`、版权；频道 `<link>` 为 `${site.url}${site.base}`，修复了 `@astrojs/rss` 默认只使用 site 根地址导致省略项目子路径的问题。
- `BaseLayout` 在所有公开页面输出 `<link rel="alternate" type="application/rss+xml" ...>`；页脚增加 RSS 链接。
- 本机构建有 3 条已发布文章，草稿标题/Slug/哨兵均未出现。

当前不输出全文 `content:encoded`、媒体 enclosure 或封面附件；RSS 提供标准元数据、摘要与链接。这满足“订阅与摘要阅读”，但不是全文 RSS。

### 2.2 Sitemap

文件：`src/pages/sitemap.xml.ts`、`src/lib/sitemap.ts`

- 自定义单文件 Sitemap 端点，输出 `/onion-blog/sitemap.xml`（没有使用 `@astrojs/sitemap` 的 index 分片默认形态）。
- 本次构建 11 个 URL：首页、关于、文章列表、项目列表、友链、导航、隐私说明；3 篇已发布文章；有详情页的 `onion-blog` 项目。
- 明确排除：`/search/`、`/404.html`、`/admin/`、草稿、回收站、`sample-project` 无详情项目、RSS 自身。
- 所有 `<loc>` 使用 `config/site.json` 的最终 origin + base 与末尾斜杠；文章 URL 带 `lastmod`（`updated ?? date`），首页/文章列表带最近文章日期。
- `src/lib/sitemap.ts` 负责 XML 转义与输出，已做单元测试。

### 2.3 robots

文件：`src/pages/robots.txt.ts`

- 输出 `User-agent: *`、`Allow: /` 与 Sitemap 绝对地址。
- Sitemap 地址按 config 生成，不写死本地端口；当前为 `https://lswzx.github.io/onion-blog/sitemap.xml`。

### 2.4 完整页面 SEO

文件：`src/layouts/BaseLayout.astro`、`src/lib/seo.ts`

新增/完善：

- canonical、`meta description`、robots noindex 控制。
- `og:type`（详情页 `article`，其余 `website`）、`og:title`、`og:description`、`og:url`、`og:site_name`、`og:locale`。
- 绝对 `og:image` / `og:image:alt`；默认图带 1200×630 与 PNG 类型，Twitter 图同步。
- `twitter:card` 改为 `summary_large_image`（`config/seo.json`），并输出 `twitter:title/description/image/image:alt`。
- 文章：`article:published_time`、`article:modified_time`、`article:section`、`article:tag`。
- RSS/Sitemap 发现链接。
- 结构化数据：
  - 公开页面 `WebSite`（名称、URL、描述、语言、站内搜索 `SearchAction`）。
  - 文章 `BlogPosting`（实际标题/可见摘要、日期、修改日期、分类、标签、作者、发布者、主 URL、默认图）。
  - 项目详情 `CreativeWork`（名称、摘要、技术栈、GitHub/演示 `sameAs`、所属站点）。
  - 文章/项目 `BreadcrumbList`。
- JSON-LD 输出前把 `<`、U+2028、U+2029 转义，防止内容关闭内联 script；已做单测。
- 默认社交卡片：`public/images/og-default.png`，1200×630 PNG；`scripts/generate-og-image.mjs` 可用 `pnpm generate:og` 重新生成，脚本从 `config/site.json` 读取展示地址，不包含本地端口。
- 当前示例文章封面均为 SVG，不适合作为社交平台预览图，因此文章/项目 OG 图回退到默认 PNG；若封面是 JPG/PNG/WebP/GIF/AVIF，`socialImageFor` 使用该绝对地址与提供的 alt。
- 搜索页增加 `noindex`，且 noindex 页面不输出 WebSite JSON-LD；404 已 noindex 且不进 Sitemap。

### 2.5 隐私说明与关于页

文件：`src/pages/privacy.astro`、`src/pages/about.astro`、`src/components/Footer.astro`

- 新增 `/privacy/` 页面，说明：
  - 没有访问统计、广告、追踪像素、本站账号、newsletter 或站内数据库；搜索本地计算；主题偏好存 localStorage。
  - GitHub Pages/网络服务商可能按自身规则处理常规请求日志。
  - Giscus/GitHub：默认不自动加载；点击后才请求 giscus.app、可能连接 GitHub；可能设置 Cookie/localStorage、处理 IP/浏览器信息与登录账户；评论公开保存在 GitHub Discussions；不要写敏感信息。
  - RSS 不包含追踪脚本，删除/改草稿仅影响下次构建；旧阅读器条目可能保留。
  - 仓库 public、草稿/回收站/审计仍可能被读取、Git 历史保留旧版本；管理后台在独立 Worker 源，不接收访客资料。
  - 页面根据 `comments.enabled` 显示当前评论状态（禁用时明确说“当前未启用”）。
- 关于页更新当前阶段说明，加入隐私说明链接，版本标签更新为 `0.3.0 / feeds`；根 `package.json` 版本同步为 `0.3.0`。
- 页脚增加“隐私说明”和“RSS”入口。
- 没有在隐私页宣称“完全没有第三方请求”；GitHub 评论、平台日志与外部链接的边界都已说明。

### 2.6 Giscus 评论组件

文件：`src/components/GiscusComments.astro`、`src/scripts/comments.ts`、`src/lib/comments.ts`、`src/lib/schemas.ts`

- 配置：`config/comments.json` 填入 `repoId=R_kgDOWdWfBQ`、`category=Announcements`、`categoryId=DIC_kwDOWdWfBc4DOVgz`；`enabled` 保持 `false`。
- `commentsSchema` 增加条件校验：`enabled=true` 时 `repo` 必须是 `owner/name`，且 `repoId`、`category`、`categoryId` 不能为空。禁用时允许空占位配置。
- 组件只在 `enabled=true` 且全部必要 ID 完整时显示；否则输出空（文章/项目页面没有评论区 DOM）。
- 挂载位置：文章详情页与项目详情页。启用的分组是 Giscus 官方推荐的 `Announcements`（维护者可创建讨论）；映射为 `pathname`、语言 `zh-CN`、输入框在顶部、reaction 开、metadata 关、主题 `preferred_color_scheme`。
- 加载前只有本站按钮和隐私说明，不创建 iframe、不插入 giscus.app 脚本，也不发起 giscus.app/GitHub 请求。
- 点击后设置按钮 loading 状态，动态创建 `https://giscus.app/client.js`（async、crossorigin=anonymous），写入全部 `data-*` 属性（含 `data-loading=lazy`），挂载后由 Giscus 创建 iframe。
- 脚本加载失败时恢复按钮、显示失败提示并允许重试；加载成功后隐藏门禁与状态。
- 客户端用 `giscusScriptAttributes` 同一映射生成属性，避免模板与脚本字段漂移。
- 隐私说明随配置显示启用/禁用措辞，不写死“不加载评论”。

### 2.7 真实 GitHub/Giscus 配置

已实际执行：

- `gh api -X PATCH repos/LSwzx/onion-blog -F has_discussions=true` 已成功，仓库现在 `has_discussions=true`，默认分类包括 Announcements、General、Ideas、Polls、Q&A、Show and tell。
- 读取仓库 GraphQL ID、Announcements category ID 并写入 `config/comments.json`。
- 用 `curl https://giscus.app/api/discussions?...repo=LSwzx%2Fonion-blog...` 探查，返回 `HTTP 403 {"error":"giscus is not installed on this repository"}`；确认 Giscus GitHub App 未安装。
- 因此没有把 `enabled` 改为 true，也没有声称真实评论工作。安装 Giscus App 是 GitHub 网站上的账号/应用授权步骤，现有 GitHub API 凭据不能代替；本阶段不绕过。

## 3. 验证结果

环境：Windows、Node v24.20.0、pnpm 11.24.0、Chrome（Playwright channel chrome）、2026-12-25。

| 命令 | 结果 |
| --- | --- |
| `pnpm test` | **29 通过 / 0 失败**：原有 23 个 + 6 个 SEO/评论配置/Sitemap/JSON-LD 单测 |
| `pnpm check` | 通过（以最终输出为准；Astro/TypeScript 0 errors、0 warnings、0 hints） |
| `pnpm build` | 通过：13 个页面 + RSS/Sitemap/robots/search-index 等端点与默认社交卡片 |
| `pnpm test:phase8` | **21 个检查点全部通过**；自包含构建、临时静态服务器、浏览器验收；临时启用评论配置验证后恢复禁用配置并重建最终 dist |

`pnpm test:phase8` 是本阶段新增的自包含验收脚本（`tests/phase8-acceptance.mjs`）：

1. 构建产物不存在草稿哨兵或草稿路由。
2. `rss.xml` 有 3 条已发布文章，频道/条目链接带 `/onion-blog/`，无草稿、含语言/构建日期/分类等。
3. `sitemap.xml` 11 个唯一公开 URL，含隐私页、3 篇文章、项目详情；排除搜索/草稿/后台/404/无详情项目/RSS。
4. `robots.txt` 声明规则并指向项目子路径 Sitemap。
5. 默认社交卡片是 1200×630 PNG。
6. 搜索与 404 明确 noindex，搜索页不输出 WebSite JSON-LD。
7. 首页 canonical、OG/Twitter 图、feed 探测链接、WebSite JSON-LD 正确。
8. 页脚存在隐私与 RSS 链接。
9. 文章页有文章元数据、BlogPosting 与 BreadcrumbList；无评论区（禁用配置）。
10. 第二篇文章也有独立结构化数据且不加载评论。
11. 项目详情有 CreativeWork/BreadcrumbList，且不伪造 article:published_time。
12. 搜索页保持界面可用，但 noindex 且无结构化数据。
13. 隐私页披露静态托管、搜索、RSS、公开仓库与 Giscus 第三方边界。
14. 关于页反映第八阶段并链接隐私页。
15. 预览服务器通过浏览器 XML 解析器验证 RSS/Sitemap 均为良构 XML，数量分别为 3 / 11。
16. 社交卡片 URL 返回 image/png 与预期字节数。
17. 正常页面导航全部同源，无第三方主机请求，无控制台错误。
18. 隐私页与首页在 390px 视口无横向溢出。
19. 临时启用 Giscus：存在门禁按钮，点击前 0 个 giscus.app 请求，无脚本/iframe，挂载区隐藏。
20. 点击后只创建一个 `https://giscus.app/client.js` 脚本，带配置中的 repo/repoId/category/categoryId/mapping/strict/reactions/metadata/inputPosition/theme/lang/loading 属性（async、crossorigin），状态变为 loaded。
21. 临时启用配置下隐私页切换为“Giscus 评论区已启用”措辞。

验收脚本在 `finally` 中恢复原始 `config/comments.json` 文本并再次 `pnpm build`，最终工作区重建为 **评论禁用** 的产物；脚本用 Playwright route 拦截替换 giscus.app 脚本，不会向真实 Giscus 发送测试评论/请求。

### 3.1 证据

- [privacy-desktop.png](assets/phase-08/privacy-desktop.png)
- [privacy-mobile.png](assets/phase-08/privacy-mobile.png)

截图由验收脚本写入 `docs/assets/phase-08/`。

## 4. 尚未验证 / 已知限制

1. **Giscus 真实组件未实机验证**：Giscus GitHub App 未安装，`enabled=false`。本机仅验证了前端门禁、脚本创建、属性、状态和隐私文案；没有加载真实 Giscus iframe、GitHub 登录或发布/删除评论。需安装 Giscus App 后把 `config/comments.json` 的 `enabled` 设为 `true` 并重新构建/部署，再完成真实验收。
2. **尚无线上部署**：没有 GitHub Pages、真实 Cloudflare Worker、真实 GitHub App OAuth；本阶段用临时 Node 静态服务器与 Playwright 验证静态产物，不是线上域名验收。部署与真实 OAuth 属第九阶段。
3. **无 Search Console / 社交平台实测**：canonical/OG/Twitter/JSON-LD 通过 HTML 断言与浏览器解析验证，但未提交 Google Search Console、Facebook/Twitter 卡片调试器或真实搜索引擎抓取；社交平台仍可能因其缓存/政策不展示图片。
4. **OG 图回退**：当前示例文章封面是 SVG，社交平台兼容性差，因此文章/项目页都回退到默认 PNG；真正栅格封面的行为由单元测试覆盖但未在当前内容中端到端触发。
5. **RSS 不是全文 Feed**：只提供标题、摘要、日期、分类、标签与链接，不输出全文 HTML/content:encoded、媒体 enclosure 或封面附件。`pubDate` 使用 `updated ?? date`，修改日期会被当作条目日期输出；阅读器是否重新显示由阅读器决定。
6. **Sitemap 是手工核心页 + 内容数据组合**：新增核心静态页时需同步 `src/pages/sitemap.xml.ts` 的公开页列表；当前已覆盖所有公开页面并排除指定非公开/合成/后台页。没有 `lastmod` 的项目详情与其他静态页依赖构建策略，不伪造日期。
7. **评论分类内容**：使用默认 Announcements 分类；没有自行创建新的 Comments 分类或设置分类规则。评论讨论由 Giscus/GitHub 管理，删除文章不会自动删除 GitHub Discussions；隐私页与管理提示已说明。
8. **没有第三方脚本广告/统计**：没有接入访问统计，未引入分析服务；隐私说明只覆盖现有第三方路径（平台托管日志、Giscus/GitHub、外部链接）。
9. **未做性能/可访问性完整回归**：本阶段验证隐私页与首页 390px 无溢出、页面无控制台错误；完整键盘/屏幕阅读器与跨浏览器仍沿用前几阶段范围（Chrome 自动化）。

## 5. 启用真实评论的剩余步骤

需要仓库所有者完成 GitHub 网站上的应用安装（不是代码改动）：

1. 打开 Giscus GitHub App 安装页（`https://github.com/apps/giscus`），安装到 `LSwzx/onion-blog`，授予 Discussions 读取/写入所需权限。
2. 用 `curl https://giscus.app/api/discussions?...repo=LSwzx%2Fonion-blog...` 或实际打开一篇文章验证 App 已可访问仓库，不再返回 “giscus is not installed on this repository”。
3. 将 `config/comments.json` 的 `enabled` 设为 `true`（其他 repo/repoId/category/categoryId 已配置），重新 `pnpm build` 并部署公开站。
4. 在真实页面点击“加载评论”确认 Giscus iframe 出现、登录/评论可用，同时检查隐私说明文案与第三方请求；这一步完成前仍应保持 `enabled:false` 或明确标记“评论待验收”。

## 6. 相关文件索引

- SEO：`src/lib/seo.ts`、`src/layouts/BaseLayout.astro`、`src/modules/posts/pages/PostPage.astro`、`src/modules/projects/pages/ProjectPage.astro`
- Feed/索引：`src/pages/rss.xml.ts`、`src/pages/sitemap.xml.ts`、`src/pages/robots.txt.ts`、`src/lib/sitemap.ts`
- 评论：`src/lib/comments.ts`、`src/components/GiscusComments.astro`、`src/scripts/comments.ts`、`src/lib/schemas.ts`、`config/comments.json`
- 隐私/关于：`src/pages/privacy.astro`、`src/pages/about.astro`、`src/components/Footer.astro`
- 社交图：`public/images/og-default.png`、`scripts/generate-og-image.mjs`
- 测试：`tests/seo.test.ts`、`tests/phase8-acceptance.mjs`
- 配置：`config/seo.json` 的 Twitter Card 改为 `summary_large_image`；`config/site.json` 未改 URL/base
- 文档：`README.md`、`docs/stage-03-system-architecture.md`（阶段八实现修订与 D7 实际状态）
