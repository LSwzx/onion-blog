# Onion Blog

个人技术博客与开发者作品集网站。当前已完成阶段一至九上线部署与阶段十人工审核闸门：公开站已部署到 <https://lswzx.github.io/onion-blog/>，管理 Worker 已部署到 <https://onion-blog-admin.simonwang2009.workers.dev>，Giscus 评论已启用；管理后台的 GitHub App OAuth 已完成真实登录验收。后台保存只写入 `admin-pending` 待审核分支并打开 PR；必须由所有者在 GitHub 手动合并后，内容才会进入 `main` 和线上。

## 当前已有内容

- Astro 7 + TypeScript 静态站点，支持 GitHub Pages 项目子路径 `/onion-blog/`。
- 首页、关于页、自定义 404；统一页头/页脚、跳过导航链接和基础可访问性样式。
- 深色、浅色、跟随系统三种主题；手动选择与装饰动效偏好在浏览器本地记忆，系统偏好实时响应。
- `prefers-reduced-motion` 支持，以及可关闭的装饰动效。
- 无第三方请求的系统字体栈与独立设计的深/浅色令牌。
- 静态模块注册表：新增模块只需接入注册表，导航、搜索筛选和后台资源元数据随之汇总；页面由统一动态 `[...path]` 入口静态生成。
- **文章**：Markdown 内容集合、列表、分类/标签交叉筛选（URL 状态）、详情、目录、标题锚点、阅读时间、阅读进度、Shiki 代码高亮、复制按钮、图片灯箱、上/下一篇、可选封面与加载失败占位。
- **项目**：图片卡片、精选标记、技术栈、GitHub/演示链接、可选 Markdown 详情页。
- **友链**：分组与排序、自定义 Logo/Favicon/首字母占位、图片加载失败回退。
- **导航**：分类卡片、站点排序、自定义图标/首字母回退、真实外链。
- **全站搜索**：静态 `/search-index.json` + MiniSearch；文章、项目、友链、导航统一索引；中文单字/二元组分词、标题/摘要/正文/标签/关键词检索、AND 优先 OR 回退、高亮、类型筛选、`Ctrl/⌘+K`、URL 状态、无结果提示、草稿不索引。
- `config/*.json` 配置、`content/*` 内容均有 Zod 校验；个人资料目前是**明确标注的占位内容**。
- 主题、配置、内容、搜索分词与摘要处理的单元测试；Chrome 真实浏览器验收。

### SEO、RSS/Sitemap 与评论（阶段八）

- **RSS**：`/onion-blog/rss.xml`，由官方 `@astrojs/rss` 在构建时生成，只包含已发布文章，标题/摘要/日期/分类/标签与完整项目子路径 URL；支持内容更新日期与 RSS 自动发现。
- **Sitemap**：`/onion-blog/sitemap.xml`，仅包含公开核心页面、已发布文章与有详情页的项目；排除搜索合成页、草稿、回收站、后台、404 与无详情项目。`robots.txt` 指向该 Sitemap。
- **完整页面 SEO**：每页 canonical、描述、Twitter Card、绝对地址 OG 图片与 alt、文章发布时间/修改时间/分类/标签、RSS/Sitemap 发现链接；默认 1200×630 PNG 社交卡片（`public/images/og-default.png`）。
- **结构化数据**：首页/公开页 `WebSite`、文章 `BlogPosting`、项目详情 `CreativeWork`、文章/项目面包屑 `BreadcrumbList`；JSON-LD 对 `<` 与行分隔符做安全序列化。
- **隐私**：新增 `/privacy/` 隐私说明，页脚与关于页链接到它；搜索页与 404 明确 noindex。
- **Giscus 评论组件**：文章详情与项目详情页可渲染评论区；必须由访客点击“加载评论”后才创建 `https://giscus.app/client.js` 脚本并连接 GitHub，加载前没有任何 Giscus 请求。配置已填好仓库 ID 与 Announcements 分类 ID。
- **当前评论状态**：GitHub Discussions 与 Giscus GitHub App 已启用，`config/comments.json` 的 `enabled` 已为 `true`；本地与线上文章页均已验证点击“加载评论”后出现 Giscus 评论区与“使用 GitHub 登录”入口。尚未实际登录并发布一条测试评论。

### 管理后台与 Worker（阶段六/七）

- **后台**：`admin/` 是 React + Vite 单页应用，由 Worker Static Assets 在 `/admin/` 同源提供。包含登录、概览、文章、项目、友链、导航、站点配置、回收站、操作审计。
- **文章编辑器**：Markdown 与实时预览分栏、本机自动保存与恢复、草稿/发布确认、可修改提交信息、图片上传并插入正文、封面路径与预览。
- **其他管理**：项目 JSON + 可选详情 Markdown；友链/导航分组与排序编辑；`config/*.json` 原始 JSON 编辑与服务端 Schema 校验；软删除、恢复、需明确确认的永久删除。
- **Cloudflare Worker**：`backend/` 实现 GitHub App 用户 OAuth（PKCE S256 + state + 浏览器 nonce）、AES-256-GCM 加密 Access Token、DO 会话与一次性 state、GitHub 数字 ID allowlist、Origin/CSRF 校验、限流、幂等键、Git Data API 原子提交（`force:false`）、审计 outbox、图片签名/结构校验与 SVG 服务端白名单清理。**后台内容写入只更新 `admin-pending` 待审核分支并创建/复用 PR，不再直接更新 `main`。**
- **内容事实源**：文章、配置、图片与审计都在 GitHub；Durable Object（SQLite）只保存短生命周期安全状态。回收站记录位于 `content/.trash/`；审计位于独立的 `system-audit` 分支（所有者已通过 PR #1 手工合并过一次审计历史快照进 `main`，后续审计仍只写入该分支）。
- **图片**：浏览器先把 JPG/PNG/静态 WebP 用 Canvas 转为体积更小的 WebP（最长边 2400px、质量 0.82）；GIF 与动画 WebP 保留原字节；SVG 由服务端清理后保存。单张原图上限 5 MB，服务端独立校验文件头/结构。
- **状态**：GitHub Pages workflow、Pages、Worker、Giscus、Worker 登录用 GitHub App（创建/安装/Secrets）均已上线；真实管理员 GitHub OAuth 登录、`/api/bootstrap` 读取、审计分支写入与两次线上配置保存（profile、homepage）已验证。**阶段十已部署审核闸门；真实线上测试 PR #2 验证了“保存只创建 `admin-pending` PR、`main` 不变”，测试 PR 随后关闭未合并；需要所有者手动合并才会上线。** 尚未进行真实线上文章/项目/图片上传或 Pages 构建失败回退实测。

## 当前内容是示例

当前三篇已发布文章、四个友链与一个项目卡片都明确标注为示例，只用于验证模块与交互，不代表站点所有者的真实经历或项目。导航中的外链是实际可访问的官方文档。

替换真实内容时，可以直接编辑仓库文件，也可以使用后台（本机 Worker 联调或部署后）：

- 文章：`content/posts/*.md`，草稿使用 `status: "draft"`。
- 项目：`content/projects/*.json`；需要详情页时，同时提供 `content/projects/details/<id>.md`。
- 友链：`content/friends.json`。
- 导航：`content/navigation.json`。

## 重要说明与已知限制

- 仓库当前是 **public**：未发布草稿不会进入公开构建、搜索、RSS 与 Sitemap，但草稿、回收站、审计和 Git 历史都能被能读取仓库的人看到。不要把真正敏感的草稿写入仓库。
- 昵称 `Onion`、简介、技术方向与技能标签均为占位，不代表真实经历、能力或项目。
- 已有真实 GitHub Pages、Cloudflare Worker、GitHub Actions 部署、Worker GitHub App OAuth 登录、Giscus 评论组件、`system-audit` 首条真实登录审计、线上配置保存与审核 PR 闸门；仍**没有访问统计、真实线上文章/项目/图片合并后上线验收、Pages 构建失败保留旧版本实测或 Workers Free 资源限制实测**。更多本机后台验收仍使用模拟 GitHub/OAuth 与 Wrangler local。
- RSS、Sitemap、robots、canonical、OG/Twitter、JSON-LD 与隐私页面均由构建生成并通过本机验收；RSS/Sitemap 中的 URL 使用 `config/site.json` 的项目子路径。当前示例文章封面是 SVG，不能可靠作为社交卡片，因此文章 OG 图回退到默认 PNG；以后上传的 JPG/PNG/WebP 封面会直接作为 OG 图。
- 评论区需要访客主动点击才加载 Giscus 与 GitHub，它是唯一的第三方评论路径；订阅 RSS 本身不包含统计追踪。隐私说明不能宣称“全站完全没有第三方请求”，真实全貌见 `/privacy/`。
- Workers Free 的 10ms CPU、内存和子请求预算没有在真实 Cloudflare 测量；5 MB 图片上传与最坏情况 SVG 仍可能超出限制。浏览器优化、SVG 清理的实际路径已通过本机验收；若真实限制不合格，预定备选是 GitHub Actions 服务端优化，而不是启用付费服务。
- GitHub App Access Token 不保存 refresh token；会话到期时间取 `SESSION_TTL_SECONDS` 与令牌 `expires_in` 的较小值，到期后需重新登录。退出登录会删除 Worker 会话并清 Cookie，但**不会调用 GitHub 撤销上游授权/令牌**。
- 冲突策略是严格的：只要工作区（审核分支或 `main`）的 head 已移动就返回 409 并保留编辑内容，不自动 rebase/合并；不会强制推送或覆盖远端。后台草稿保存在浏览器 `localStorage`，提交前仍可恢复。所有者在 GitHub 合并 PR 后需刷新后台页面，回到 `main` 新基线。
- GIF 与动画 WebP 不会做有损重编码以保留动画；若浏览器无法优化某张栅格图，会退回上传原始内容并由服务端校验。浏览器无法优化并不等于无损压缩保证。
- 审计失败登录事件先进入 DO outbox，需要下一次成功管理员登录/操作/读取审计时才有 GitHub 凭据写入 `system-audit`；审计写入失败不会宣称内容写入失败。审计分支是公开的，旧提交与“永久删除”的内容仍可能留在 Git 历史中。
- 本项目默认只使用免费方案，任何 Paid 服务或收费资源都需要事先明确批准。

## 本地开发

环境：Node.js `>=22.23.4`、pnpm `11.24.0`（当前在 Node 24.20.0 下验证）。

```powershell
pnpm install
pnpm dev                 # http://127.0.0.1:4321/onion-blog/
pnpm check               # Astro / TypeScript 检查
pnpm build               # 生成 dist/
pnpm preview --port 4321 # 预览生产构建
pnpm test                # 根单元测试（含 tsx）
```

阶段四/五的真实浏览器验收需要先在一个终端运行 `pnpm preview --port 4321`，再在另一个终端运行：

```powershell
pnpm test:e2e            # 第四阶段基础层的回归验收
pnpm test:phase5         # 第五阶段内容模块与搜索验收
pnpm test:phase8         # 第八阶段：自建静态服务器，构建并验收 RSS/Sitemap/SEO/Giscus 启用路径
```

`test:phase8` 会自行执行构建、启动临时静态服务器，并在测试中临时切换 `config/comments.json` 的 `enabled` 值（先禁用做正常 SEO 检查，再启用验证懒加载门禁），结束时恢复原始配置并重建。它用路由拦截替换 Giscus 脚本验证懒加载，不会真实连接 Giscus；另外有单独的线上实测记录。默认使用已安装的 Chrome channel；如使用 Edge 可先设置 `$env:PLAYWRIGHT_CHANNEL = "msedge"`。脚本不下载浏览器，只在本机启动 Chromium 系浏览器。验收截图写入 `docs/assets/phase-04/`、`docs/assets/phase-05/`、`docs/assets/phase-06-07/` 与 `docs/assets/phase-08/`。

### 管理后台 / Worker 本机开发

```powershell
pnpm build:admin         # 构建 admin/dist/admin 供 Worker Static Assets 使用
pnpm check:admin         # 后台 TypeScript
pnpm check:backend       # Worker TypeScript
pnpm test:backend        # 图片校验/清理、操作与回收站单测
```

本机运行 Worker 前，将 `backend/.dev.vars.example` 复制为 `backend/.dev.vars`，填入开发用 GitHub App `CLIENT_ID`/`CLIENT_SECRET`、AES 密钥（base64 编码的 32 字节）与管理员数字 ID allowlist；`.dev.vars` 已被忽略。GitHub App 需要 Pull requests 读写权限，后台才能创建审核 PR。然后运行 `pnpm --dir backend dev`（默认 8787）。此流程需要真实的 GitHub App 开发配置才能完成 OAuth；没有凭据时使用下面的自包含验收：

```powershell
pnpm test:phase6-7       # 自动启动模拟 GitHub/OAuth + wrangler dev --local + Chrome
```

该脚本会自行构建后台、启动本机模拟服务与 Wrangler local，并执行 **30 个检查点**；不需要云端凭据，也不修改真实 GitHub 仓库。它覆盖：allowlist/OAuth/Cookie、草稿恢复、**草稿/发布只写审核分支并创建 PR、main 不变、模拟人工合并后 main 前进与分支清理**、图片优化与上传（含审核分支媒体预览）、项目/回收站、友链/导航、配置校验与保存、审计、CSRF/Origin、冲突、幂等、`no-workflow`、390px 窄屏与退出登录。

## 文档

- [阶段一需求审计与阶段二技术选型报告](docs/stage-01-02-requirements-audit-and-tech-selection.md)
- [阶段三系统架构设计](docs/stage-03-system-architecture.md)
- [阶段四基础架构开发报告](docs/stage-04-foundation-report.md)
- [阶段五核心内容模块开发报告](docs/stage-05-content-modules-report.md)
- [阶段六/七管理后台与安全后端报告](docs/stage-06-07-admin-security-report.md)
- [阶段八 SEO、RSS/Sitemap 与评论准备报告](docs/stage-08-seo-feeds-comments-report.md)
- [阶段九部署与线上验收报告](docs/stage-09-deployment-and-live-acceptance-report.md)
- [阶段十管理后台人工审核闸门报告](docs/stage-10-admin-review-gate-report.md)

第九阶段已完成 Pages 与 Worker 实际部署、Giscus 应用启用、公开站与管理员 GitHub OAuth 线上验收，并验证了两次真实线上配置保存。阶段十已将后台写入改为待审核 PR；真实线上已验证创建 PR、`main` 不变，测试 PR 已关闭未合并。真实线上文章/项目/图片合并后上线、Pages 失败回退和 Workers Free 资源极限仍未实测。
