# 阶段六/七：管理后台与安全后端开发报告

> 后续变更（阶段十）：本文中的“每次写入以一次 Git Data API 提交写入 `main`”是阶段六/七及阶段九当时的设计。阶段十起管理后台改为写入 `admin-pending` 审核分支并创建/复用 Pull Request，只有所有者在 GitHub 手动合并后才更新 `main`；详见[阶段十报告](stage-10-admin-review-gate-report.md)。

- 交付日期：2026-12-25
- 范围：第六阶段（管理后台）+ 第七阶段（安全与后端服务）
- 结果：**本机实现和本机自动化验收通过；尚未部署到 Cloudflare 或 GitHub Pages，真实 GitHub App/OAuth 未实机验证。**
- 本阶段完成后停止；没有开始第八阶段（Giscus 评论等）。

## 1. 结论

阶段六/七交付了一个同源管理后台与 Cloudflare Worker 后端。公开博客仍由 Astro 输出静态文件到未来的 GitHub Pages；管理后台静态 UI、`/api/*` 和 `/auth/*` 由同一个 Worker 源提供，避免跨站 Cookie 问题。

内容、配置、图片和审计的权威副本仍在 GitHub。Cloudflare Durable Object（SQLite 后端）只保存短生命周期安全状态：OAuth state/PKCE、会话、加密 Token、限流桶、幂等操作记录和审计待写 outbox。管理员的每一次写入都经过服务端 Schema/路径/权限/冲突校验，以一次 Git Data API 提交写入 `main`，不强制推送。

本机验收等价于“功能完整、可继续部署”；**不等于已经上线或已经用真实 Cloudflare/GitHub 凭据验证**。未验证项见第 8 节。

## 2. 交付物

### 2.1 管理后台 `admin/`

- React 19 + Vite 8 单页应用，`base: /admin/`，`admin/index.html` 与 `admin/src/*`。
- 路由（Hash 路由，不依赖服务端 fallback）：概览、文章、项目、友链、导航、站点配置、回收站、操作审计。
- 统一设计令牌来自 `src/styles/tokens.css`；`admin/src/styles.css` 提供后台布局、表单、表格、弹窗、响应式与深/浅色适配。
- 后台构建输出 `admin/dist/admin/`（已忽略），由 Worker Static Assets 提供。
- 自带 SVG favicon。

主要页面：

| 页面 | 能力 |
| --- | --- |
| 概览 | 文章/项目/友链/导航统计、当前 HEAD、快捷入口、示例内容提醒 |
| 文章列表 | 包含草稿与发布状态；状态、分类、标签、日期；新建/编辑/删除 |
| 文章编辑器 | 标题、Slug、日期、分类、标签、摘要、封面、SEO 覆盖、示例标记；Markdown 编辑与实时预览；本机自动保存/恢复；图片上传并插入正文；工具栏；保存草稿/发布/保存修改/转为草稿；确认前可改提交信息 |
| 项目 | 卡片列表；JSON 字段、技术栈、排序、精选/示例标记；可选 Markdown 详情页与预览；封面上传；删除到回收站 |
| 友链/导航 | 分组与条目编辑、排序、分组引用、Logo/Favicon/图标、导航关键词；添加分组/条目；从数组移除的条目随保存进入回收站；JSON 校验失败会显示字段错误 |
| 站点配置 | 8 个 `config/*.json`（site、profile、homepage、theme、social、footer、seo、comments）；原始 JSON 编辑；先 `POST /api/validate` 做 Schema 校验，再确认提交 |
| 回收站 | 列表、恢复、永久删除；永久删除必须勾选“不是历史抹除”的确认框 |
| 操作审计 | 读取 `system-audit` 分支最近事件；显示时间、操作者、动作、对象、结果、commit/错误码；分支不存在时给出说明 |
| 登录 | GitHub App OAuth 入口；allowlist 拒绝/state 失效等错误信息；未配置提示；不展示 Token |

文章编辑器用 `localStorage` 保存本地草稿（按新文章/文章 id 区分）。用户确认提交前不会创建 Git 提交；成功后清理对应本地草稿。恢复旧本地草稿时会保留它原来的 `baseHead`，因此后续保存遇到远端变化会返回冲突而不是覆盖。冲突不会清空表单。

### 2.2 共享契约 `shared/admin-contract.ts`

纯类型与常量，不依赖运行时：配置名称、文章/项目/友链/导航/回收站记录、`AdminSnapshot`、会话与用户信息、操作请求联合类型、上传结果、构建状态、审计事件、统一 `ApiResult`。

### 2.3 Worker 后端 `backend/`

| 文件 | 职责 |
| --- | --- |
| `src/index.ts` | Worker  fetch 入口与路由：静态资源、OAuth、会话、`/api/*`、安全响应头、后台 HTML CSP |
| `src/admin-state.ts` | `AdminState` Durable Object（SQLite）；一次性 OAuth state、会话、固定窗口限流、幂等操作日志、审计 outbox |
| `src/auth.ts` | PKCE/state/nonce 随机值、SHA-256 状态哈希、AES-256-GCM Token 加解密、CSRF 比较 |
| `src/github.ts` | GitHub REST/Git Data API 客户端：树/提交/blob、提交与 ref 更新、Actions 运行查询、有限重试、operation trailer |
| `src/repository.ts` | 读取当前 `main` 全量快照；解析 YAML Front Matter/JSON；复用根目录 Zod Schema；回收站记录校验 |
| `src/operations.ts` | 9 类 operation 的联合校验、提交信息生成、软删除/恢复/永久删除、差异与回收站记录、路径白名单、32 路径上限 |
| `src/commits.ts` | `blobs → tree → commit → ref` 原子提交；过期 base、fast-forward 冲突处理；根据提交 trailer 恢复幂等结果 |
| `src/images.ts` | 图片格式检测、大小/基础结构校验、SVG 允许列表清理、内容哈希上传路径 |
| `src/audit.ts` | 审计事件构造、`system-audit` 分支首次创建、JSONL 追加、outbox 确认、去重读取 |
| `src/http.ts` / `src/env.ts` | JSON/错误响应、Cookie 序列化、Base64/哈希、环境绑定与 Cookie 名 |

根目录 `pnpm-workspace.yaml` 接入 `admin` 与 `backend` 两个工作区；新增依赖/锁文件变更均提交。

### 2.4 配置与 Schema 补充

- 新增 `config/comments.json` 与 `commentsSchema`，并把 `comments` 加入根配置加载和共享 `CONFIG_NAMES`/后台配置中心。
- 当前 `comments.enabled=false`，没有任何 Giscus 脚本/页面接入；它只是第八阶段的配置基础，不是“评论已实现”。
- `siteSchema.startYear` 的上限改为在每次 parse 时计算（不再只在模块加载时计算）。原因：Worker 模块在运行时时钟就绪前求值时，`new Date().getFullYear()` 可能仍为 1970，导致合法配置被拒绝；本机 Worker 验证发现并修复了这个问题。

## 3. 安全实现

### 3.1 登录、会话与授权

- GitHub App OAuth 2.0 Web Flow；授权 URL 带 `state`、`code_challenge`、`code_challenge_method=S256`。
- 生成 256-bit 随机 `state`、独立浏览器 nonce（写入 `onion_admin_oauth` Cookie，`Path=/auth`）和 48 字节 PKCE verifier；DO 只存 state/nonce 的哈希、verifier 与 redirect_uri，约 10 分钟过期。
- 回调同时校验 state hash 与浏览器 nonce；state 在成功/失败后都会被消费，旧 state 不能重放。
- 用授权码 + client secret + PKCE verifier 在服务端换 Token；随后读取 GitHub `/user`，使用**不可变数字用户 ID** 与服务端 `ADMIN_GITHUB_IDS` allowlist 比对。非 allowlist 用户不会创建会话。
- 不持久化 refresh token；会话到期时间取 `SESSION_TTL_SECONDS` 与 `expires_in` 的较小值，到期需重新登录。
- Cookie：`onion_admin_session`，随机不透明会话 ID，`HttpOnly`、`SameSite=Lax`、`Path=/`；生产默认 `Secure`（`COOKIE_SECURE` 默认不为 false），本机 HTTP 验收显式设为 false。服务端只保存 `session:` 前缀的 SHA-256 哈希。
- Access Token 使用 `SESSION_ENCRYPTION_KEY`（base64 编码 32 字节）以 AES-256-GCM 加密存于 DO；`/api/me` 只返回用户、CSRF token、到期时间、仓库和分支，**不返回 GitHub Token**。页面、Cookie、localStorage、Git 仓库和日志中都没有 Token。
- 认证请求每次重验 allowlist；写操作再由 GitHub API 用该短期令牌实际校验仓库权限。没有额外的 GitHub 用户权限查询/缓存。
- 退出登录 POST：先删 DO 中当前会话，再清 Cookie；重放旧 Cookie 会被 `/api/me` 拒绝。**不调用 GitHub 上游撤销接口**，GitHub 授权/令牌仍可能有效到期。

### 3.2 CSRF、Origin、限流

- 所有非 GET 的 `/api/*`（validate、operations、uploads）及 `/auth/logout` 要求同源 `Origin` 精确等于当前请求 origin，并校验 `X-CSRF-Token`；token 来自登录后 `/api/me`，与 DO 会话中随机值比较。
- 没有开放 CORS 通配符或跨域写入口；不依赖 `SameSite` 作为唯一防线。
- DO 固定窗口限流桶：登录（按 IP 哈希）、回调（IP 哈希）、validate/operations/uploads（按管理员 GitHub ID）分别限制；超限返回 429 + `Retry-After`、`retryable: true`。
- 未完成专门的压力/边界阈值验收；限流阈值和错误响应路径已实现但未逐一用负载触发。

### 3.3 写入、幂等与冲突

- 所有内容/配置/项目/回收站写入经过 `POST /api/operations`（`Idempotency-Key` 为 UUID）。请求体先过 Zod 联合校验，然后读取当前 main、核对 `baseHead`、按业务规则准备变化；`POST /api/validate` 复用同一准备逻辑，只返回摘要与提交信息，不写仓库。
- 每个变化文件生成 blob，新 tree 基于当前 base tree（删除用 `sha:null`），创建一个 commit，父提交为观测到的 baseHead，然后 `PATCH ref` 且 `force:false`。
- **严格冲突策略**：`baseHead` 不等于当前 main head 时立即返回 409 `CONFLICT`；ref 更新被 GitHub 以 non-fast-forward 拒绝也返回 409。不自动 rebase、不自动合并、不强制覆盖；本地表单和草稿保留。这与阶段三最初设想的“不重叠自动重建后重试”不同，已在架构文档更新。
- 幂等：DO 记录 key 的 payload 哈希与状态。成功重放同一 key + 同内容直接返回原结果；同 key + 不同内容返回 409 `IDEMPOTENCY_KEY_REUSED`；同 key 失败后允许重试。提交信息末尾附加 `Onion-Operation: <uuid>` trailer；90 秒无更新的 pending/failed 操作在重试前先查最近 main 提交的 trailer，找到则复用原提交，避免网络超时后重复提交。
- GitHub 客户端对读取和安全的对象创建 POST 最多 3 次尝试（网络错误、429/部分 5xx；仅当短时间可等待时遵守 `Retry-After`/rate-reset），对 ref 更新 PATCH 不自动重试。GitHub 错误只暴露状态/安全消息，不包含 Token。
- 单次操作最多 32 个变化路径；超过会拒绝并要求分批，避免超出 Worker 子请求预算。单篇正文上限 2,000,000 字符、项目详情上限 1,000,000 字符，作为请求校验的一部分。

### 3.4 回收站与“永久删除”

- 文章/项目删除：从当前分支移除活动文件，同时在同一提交写入 `content/.trash/<id>.json`；项目详情文件也一并移除。记录包含 kind、module、标题、原路径、删除时间、操作者 GitHub ID 和可恢复 payload。
- 友链/导航保存时，与原状态相比被删除的分组/条目会生成回收站记录并随同一个提交写入；仍被引用的分组校验由现有 Zod Schema 强制。
- 恢复：恢复文章/项目、分组/条目到原路径或集合，并删除回收站记录；目标已存在、分组已不存在等会返回 409，不会覆盖现有内容。
- 永久删除：只删除当前分支的回收站记录，要求前端勾选理解确认；不承诺抹除 Git 历史/旧对象。README、后台提示和架构文档 D6 一致。

### 3.5 审计

- 事件在 DO outbox 中先入队，再尝试作为 JSONL 追加到 `system-audit/audit/YYYY/MM/YYYY-MM-DD.jsonl`；第一次写入时从 main 创建该分支。该分支不合并进 main，不触发 Pages 构建。
- 事件最小字段：`id`、`time`、`actorGitHubId`、`actorLogin`、`action`、`objectType`、`objectId`、`result`、可选 `commitSha`/`requestId`/`errorCode`。不包含 Token、Cookie、Client Secret、完整请求体或 IP。
- 已有事件 ID 会去重，支持“Git 已写入但 outbox 未确认”的恢复；失败时保留待写队列，下次成功登录/操作/读取审计时再尝试。登录被拒绝/失败等事件在成功管理员登录后会一并补写。
- outbox 没有独立的定时重试器/死信上限；如果 `system-audit` 长期不可写，队列会保留并尝试增长。本轮没有模拟审计分支长期故障。
- 审计分支与 main 都是公开可读的；这也意味着管理员/被拒用户的 GitHub 登录名与操作记录可被公开读取（D1 已接受）。

### 3.6 管理后台响应头与预览安全

- Worker 为所有后台 HTML 响应设置 CSP：`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`。
- 同时设置 `X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`X-Frame-Options: DENY`、`Permissions-Policy`。
- 后台 Markdown 预览使用 `marked` 后经 DOMPurify 清理，并禁止原始 style/iframe/form 等；即使预览只用于管理员，也不把未清理 HTML 注入 DOM。
- 后台预览图片使用鉴权 `GET /api/media?path=...` 代理，仅允许 `/images/*` 与 `/uploads/*`、图片扩展名，拒绝 `..`/反斜杠/空段；响应带 `default-src 'none'; sandbox` CSP 和 nosniff。
- 所有 `/api/*` JSON 响应 `Cache-Control: no-store`；后台 HTML 也 `no-store`。

### 3.7 上传与图片

- `POST /api/uploads` 使用 JSON Base64 请求体（非 multipart）：`fileName`、`mimeType`、`dataBase64`、`originalBytes`、可选 `alt`、`baseHead`，需会话、CSRF、Origin、幂等键和限流。
- 服务端解码后强制：原图声明 ≤ 5 MB、实际解码 ≤ 5 MB；只允许 JPG/PNG/WebP/GIF/SVG；根据文件头识别实际格式并要求与声明 MIME 一致；对栅格图做基本结构检查（如 JPEG 结束标记、PNG IHDR/IEND、GIF trailer、WebP RIFF）。
- **浏览器优化**：Canvas 把 JPG/PNG/静态 WebP 缩放（最长边 ≤ 2400px）并以质量 0.82 尝试转 WebP；只有比原文件更小时才采用。GIF、动画 WebP 保留原字节以保留动画；SVG 不在浏览器做有损转换。优化失败/未变小时退回上传原图并注明。
- **服务端 SVG 清理**：用 `@xmldom/xmldom` 解析，拒绝 DOCTYPE/实体；根元素必须是 `svg`；按允许列表保留标签与属性，移除 `script`、`foreignObject`、`style`、事件属性、`javascript:`/`data:` 等值、外部或非本地 `url(...)` 引用；`href` 只允许 `#local`；节点上限 20,000；清理后重新序列化。原上传字节不会持久化到仓库。
- 上传成功后以独立原子提交写入 `public/uploads/yyyy/mm/<sha256前16位>.<ext>`；返回路径、格式、原始/存储字节数、sha256、commitSha。编辑器把 Markdown 图片路径插入正文；封面只更新封面路径。
- **重要未验证**：Cloudflare Workers Free 的 CPU/内存/子请求限制未在云端测量；Base64 JSON 对 5 MB 文件会更大，SVG 最坏情况清理也可能超过 10ms CPU。`D3` 的备选路线仍是 GitHub Actions 异步优化；没有启用付费服务。

## 4. 本机验证结果

验证环境：Windows、Node v24.20.0、pnpm 11.24.0、wrangler 4.177.0、本机 Chrome（Playwright channel chrome）。日期 2026-12-25。

| 命令/范围 | 结果 |
| --- | --- |
| `pnpm test:backend` | 12 通过 / 0 失败：图片检测/校验/SVG 清理、操作联合校验、post draft/publish/update 消息、过期 base 409、回收站软删/恢复/永久删除、项目详情启停、友链删除进入回收站与无效引用拒绝、配置 Schema、路径穿越拒绝、32 路径上限拒绝 |
| `pnpm check:backend` | 通过，0 errors |
| `pnpm check:admin` | 通过，0 errors |
| `pnpm build:admin` | 通过：Vite 38 modules；JS 约 397.6 KB（gzip 126.8 KB）、CSS 约 35.7 KB（gzip 7.5 KB） |
| `pnpm check` | 通过，Astro/TypeScript 0 errors / 0 warnings / 0 hints（最终已移除 mock helper 中未使用的函数） |
| `pnpm test` | 根单测 23 通过 |
| `pnpm build` | 通过：12 个静态页面 + 搜索索引 |
| `pnpm test:e2e`（阶段四，需本地 `pnpm preview --port 4321`） | 通过：主题、导航、可访问性、320–1440 无溢出、无控制台错误 |
| `pnpm test:phase5`（阶段五，同上） | 通过：模块注册、文章/项目/友链/导航、搜索、草稿排除、窄屏 |
| `pnpm test:phase6-7`（最终） | **27 个检查点全部通过**；最终无意外 console error、无 5xx 页面请求；脚本退出码 0 |

`pnpm test:phase6-7` 是自包含的：自动构建后台、启动 Node 内存模拟 GitHub/OAuth 与 `wrangler dev --local` + 临时持久化目录，使用 Chrome 真实浏览器；不改真实仓库、不需要云端凭据。模拟服务只在本进程临时存在，测试结束删除临时状态。

### 4.1 27 个集成检查点

1. 非 allowlist GitHub 用户被拒绝，且不创建会话。
2. 缺少/未知 state 的回调被拒绝并返回 OAuth 错误。
3. allowlist 管理员完成登录；会话 Cookie `HttpOnly`、`SameSite=Lax`。
4. `/api/me` 只返回用户/CSRF/仓库元数据，不包含 Token。
5. `/api/bootstrap` 返回包含草稿与 `comments` 配置的类型化快照。
6. 登录后未知 OAuth state 被拒绝，且不影响当前会话。
7. 文章编辑器的标题/元数据/Markdown 自动保存到浏览器 localStorage。
8. 刷新后本地草稿可恢复全部字段（真实页面 reload，无服务端草稿）。
9. 保存草稿生成一条 Git 提交（规范化 Markdown、trailer），成功后清理自动保存。
10. 浏览器优化：1,706,701 B PNG → 27,644 B WebP；服务端存储优化后的 WebP。
11. 发布确认中可修改提交信息；发布后写入 `published`；UI 轮询 mock Actions 两次后到 `success`。
12. 新建项目同时写 JSON 与 Markdown 详情，一条提交。
13. 删除项目移除 JSON/详情并写回收站记录。
14. 从回收站恢复项目 JSON 与详情 Markdown。
15. 永久删除需勾选确认；删除后仅移除回收站记录，历史文章内容仍在。
16. 友链表单添加分组并保存 `friends.json`。
17. 导航表单添加分组并保存 `navigation.json`。
18. 配置中心中无效 `defaultMode` 触发服务端 Schema 错误，不打开确认弹窗。
19. 合法主题配置提交，后台重新加载新基线。
20. 审计 UI 显示登录、拒绝登录、发布、上传、配置事件；审计文件只存在于 `system-audit` 分支。
21. 缺少/错误 `X-CSRF-Token` 被 403 拒绝。
22. 缺失 `Origin` 与跨源 `Origin` 即便携带有效会话与 CSRF 也被 403 拒绝。
23. 过期 `baseHead` 返回 409 `CONFLICT`，在准备提交前被拒绝。
24. 同一 `Idempotency-Key`/同内容重放返回同一提交；同 key/不同内容返回 409 `IDEMPOTENCY_KEY_REUSED`；只增加一个提交。
25. 没有关联 Actions run 的 commit，`/api/build-status` 如实返回 `no-workflow`。
26. 390px 视口概览与文章编辑器无横向溢出；移动端编辑/预览 tab 切换生效。
27. 退出登录清除 Cookie、服务端吊销旧会话（旧 Cookie 再访问 `/api/me` 返回 401），审计记录 `auth.logout`。

### 4.2 证据截图

截图均由验收脚本写入 `docs/assets/phase-06-07/`：

- [概览（桌面）](assets/phase-06-07/dashboard.png)
- [文章草稿确认](assets/phase-06-07/post-draft-confirm.png)
- [发布确认（可改提交信息）](assets/phase-06-07/post-publish-confirm.png)
- [发布后的编辑器与构建完成状态](assets/phase-06-07/post-published-editor.png)
- [项目编辑器](assets/phase-06-07/project-editor.png)
- [回收站永久删除确认](assets/phase-06-07/trash-purge-confirm.png)
- [操作审计](assets/phase-06-07/audit.png)
- [移动端概览（390px）](assets/phase-06-07/mobile-dashboard.png)
- [移动端编辑预览 tab（390px）](assets/phase-06-07/mobile-editor-preview.png)

## 5. 已更新的架构文档与决策差异

`docs/stage-03-system-architecture.md` 已同步：

- 搜索仍是阶段五的 MiniSearch 实现；没有回退到 Pagefind。
- D2 实际落地：SQLite DO 存会话、OAuth 状态、限流、幂等、审计 outbox；没有内容数据库。
- **不保存 refresh token**；会话 TTL 取配置与 access token expiry 的较小值。
- OAuth session Cookie 的实际名称、属性，以及退出仅本地吊销、不撤销上游 GitHub 授权的事实。
- 严格 baseHead 冲突策略：不自动 rebase；`Idempotency-Key`+trailer 恢复；ref 更新不重试；32 路径上限。
- 实际 API 路由表、Static Assets/CSP、上传 JSON Base64 实际格式。
- D3 原型结果和尚未在 Cloudflare Free 上测量的限制。
- Giscus/comments 只完成配置/Schema，仍属第八阶段；无真实 Pages/Worker/GitHub App 部署。

## 6. 未验证 / 已知限制

这些限制不应被解读为已解决：

1. **没有真实云部署**：没有 Cloudflare API Token/Account ID，没有部署 Worker；没有启用 GitHub Pages 或创建 Actions 部署 workflow；没有真实 GitHub App、OAuth Client ID/Secret 或 allowlist 配置。所有 Worker/OAuth 验收使用本机 `wrangler dev --local` 与内存 mock。
2. **真实 GitHub API 行为未实机验证**：mock 实现了 Worker 调用的 Git refs/commits/trees/blobs、commits list、Actions runs、OAuth endpoints；真实 GitHub 的速率限制、错误正文、Git 对象大小/50 子请求、Do 持久化行为可能不同，需部署后确认。
3. **真实 Workers Free 计算预算未测量**：5 MB 照片 Base64 请求、SVG 最坏清理、大仓库快照读取的 CPU/内存/子请求可能超出 Free 限制；本机测试只证明逻辑正确与一张约 1.7 MB PNG 的浏览器优化。没有启用付费或 Actions 备选实现。
4. **图片并非所有格式都压缩**：GIF/动画 WebP 保留原字节；SVG 仅服务端清理，不做压缩；浏览器无法优化时会退回原图；服务端不重新编码栅格图。没有做图像元数据剥离（EXIF）或“上传后服务端压缩”。
5. **刷新/撤销**：不保存 refresh token；退出不调用 GitHub 撤销；真实 token 过期/撤销行为未测。多个浏览器会话在到期前可并存（除了同浏览器旧会话 Cookie 在重新登录时被删）。
6. **限流、重试、审计失败路径未做专门故障注入**：代码存在并有单元/集成断言的部分已在 4.1 列出；未逐一触发 429、上游 5xx、审计分支不可写、outbox 长期重试和 dead-letter。审计失败登录事件要等下一次管理员成功认证才能写入 Git。
7. **GitHub Actions 状态**：mock 的 `success` 与 `no-workflow` 已覆盖；真实 workflow 的 `queued/in_progress/failure/cancelled`、Pages 部署结果和超时退避尚未真实触发。当前真实仓库没有部署 workflow，因此在真实环境会如实显示为 `no-workflow`。
8. **评论未实现**：`config/comments.json` 与 comments schema 只是第八阶段前置配置；没有 Giscus 脚本、讨论映射、隐私说明更新。当前 `enabled=false`。
9. **内容和配置的语义审阅**：Schema 能校验类型/路径/URL/引用，但无法保证改动 `site.base`、主题或 `seo` 后线上页面一定符合预期；后台也只是原始 JSON 编辑器，不是可视化配置预览。
10. **无障碍/浏览器范围**：自动化使用 Chrome 桌面/390px 模拟；没有真实移动设备、Safari/Firefox 或完整屏幕阅读器回归。
11. **安全**：没有做第三方渗透测试/依赖 CVE 全量审计；CSP 仅对 Worker 后台 HTML 声明；公开站点仍是静态 Astro，不存在运行时后端会话。Git 历史中旧版本/已删除内容仍保留在 GitHub，回收站“永久删除”不是历史抹除。

## 7. 部署准备清单（尚未执行）

这些步骤需要所有者提供真实环境或明确授权，本轮没有执行：

1. 创建 GitHub App（user authorization），只安装到 `LSwzx/onion-blog`；建议权限：Contents 读写（main + system-audit 分支）、Actions 只读、Metadata 只读。注册 OAuth callback：`https://<worker-host>/auth/callback`。
2. 在 Cloudflare 创建 Worker 并绑定 `ADMIN_STATE` Durable Object（`wrangler.jsonc` 的 SQLite migration v1）、Assets；用 `wrangler secret put` 设置 `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`SESSION_ENCRYPTION_KEY`，设置 `ADMIN_GITHUB_IDS` 为管理员数字 ID；保持 `GITHUB_REPOSITORY=LSwzx/onion-blog`、`GITHUB_BRANCH=main`、`AUDIT_BRANCH=system-audit`、`COOKIE_SECURE=true`。
3. 先 `pnpm build:admin`，再部署 Worker；在真实 HTTPS origin 上重新验收 OAuth（PKCE、state/nonce、allowlist、回调域名）、Cookie Secure、CSP、上传 5 MB/动图/SVG 与真实 CPU/子请求限制。
4. 后续阶段（第八/九）再实现 Giscus 配置启用与隐私说明、RSS/Sitemap、Pages 部署 workflow、Worker 部署自动化与线上安全验收；本阶段不声称已做。

## 8. 相关文件索引

- `admin/src/App.tsx`：登录、布局、Hash 路由、构建状态条
- `admin/src/views/PostEditor.tsx` / `ProjectEditor.tsx`：编辑与确认流程
- `admin/src/views/CollectionsView.tsx` / `ConfigView.tsx` / `TrashView.tsx` / `AuditView.tsx`
- `admin/src/components/ImageUploadButton.tsx` / `lib/images.ts`：浏览器优化与上传状态
- `backend/src/index.ts`：全部路由、会话与安全守卫
- `backend/src/operations.ts`、`commits.ts`、`audit.ts`、`images.ts`
- `backend/src/admin-state.ts`：DO 持久化与幂等/限流
- `backend/wrangler.jsonc`、`backend/.dev.vars.example`
- `tests/phase6-7-e2e.mjs`、`tests/helpers/mock-github.mjs`
- `shared/admin-contract.ts`
- `docs/stage-03-system-architecture.md`（已同步实现差异）
- `README.md`（状态、命令、限制、部署边界）
