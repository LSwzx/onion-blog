# 阶段九：部署与线上验收报告（进行中）

- 日期：2026-12-25
- 状态：**进行中——公开站、Worker、Pages workflow 与 Giscus 已上线；Worker 管理员登录所需的 GitHub App OAuth 尚待所有者创建/提供凭据。**
- 范围：真实 GitHub Pages、Cloudflare Worker、GitHub Actions、Giscus 线上启用、线上安全检查
- 本阶段尚未完成，不能把整站标为“全部上线验收通过”。

## 1. 当前结果总览

| 项目 | 当前状态 | 证据/地址 |
| --- | --- | --- |
| GitHub Pages 公开站 | 已启用并成功部署 | <https://lswzx.github.io/onion-blog/>；Actions run [51780982510](https://github.com/LSwzx/onion-blog/actions/runs/51780982510) 成功 |
| 部署 workflow | 已创建，push 到 `main` 自动构建部署 | `.github/workflows/deploy-pages.yml` |
| Cloudflare Worker | 已部署，静态后台可访问 | <https://onion-blog-admin.simonwang2009.workers.dev/admin/> |
| Worker 基础安全 | 未登录 API 返回 401；CSP/安全头生效 | 见第 4 节 |
| Worker 会话加密 | 已生成并上传 `SESSION_ENCRYPTION_KEY` secret | `wrangler secret list` 只有名称，无值 |
| 管理员 allowlist | 已写入数字 GitHub ID（来自 `gh api user`） | `backend/wrangler.jsonc` |
| Worker 登录用 GitHub App OAuth | **未完成**；`/api/health` 返回 `oauthConfigured:false` | 等待 GitHub App Client ID/Secret |
| Giscus GitHub App | 已由所有者安装，giscus API 不再返回未安装 | 评论区可用 |
| 评论配置 | `config/comments.json` `enabled:true`，repoId/categoryId 已填 | 本地与线上评论区均已加载 |
| 评论登录/实际发表 | **未验证**；只验证了匿名访客看到“使用 GitHub 登录” | 需要登录 GitHub 账号 |
| Cloudflare agent setup prompt | 已阅读 | 它是 Wrangler/MCP/skills 的安装说明；本环境已有 Wrangler OAuth，部署无需额外安装，未执行全局 skills/MCP 安装 |

## 2. GitHub Pages

### 2.1 Workflow

新增 `.github/workflows/deploy-pages.yml`：

- 触发：`push` 到 `main`、`workflow_dispatch`。
- 权限：`contents: read`、`pages: write`、`id-token: write`。
- `concurrency`：`group: pages`，不取消进行中的部署。
- build job：`actions/checkout@v4`、`pnpm/action-setup@v4`（pnpm 11.24.0）、`actions/setup-node@v4`（Node 24 + pnpm cache）、`pnpm install --frozen-lockfile`、`pnpm check`、`pnpm test`、`pnpm build`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`。
- deploy job：environment `github-pages`、`actions/deploy-pages@v4`。

GitHub Pages 通过 `gh api -X POST repos/LSwzx/onion-blog/pages -f build_type=workflow` 启用；起始 commit `ad87560` 的 push 触发 run 51780982510，build 与 deploy 两个 job 均 success。没有用 Pages 的旧 `gh-pages` 分支方案。

### 2.2 线上验证

线上 URL 均返回 200（Node fetch 检查）：

- `/onion-blog/`：HTML 39268 B
- `/onion-blog/rss.xml`：`application/xml`，2185 B
- `/onion-blog/sitemap.xml`：`application/xml`，1176 B
- `/onion-blog/robots.txt`：`text/plain; charset=utf-8`，80 B
- `/onion-blog/privacy/`：HTML 39543 B；正文含“Giscus 评论区已启用”
- `/onion-blog/images/og-default.png`：`image/png`，160966 B
- `/onion-blog/search/`：HTML，noindex

线上文章页 `posts/building-onion-blog/` 已包含 `data-comments` 与 `data-giscus-config`，说明部署的是带评论区的构建。

### 2.3 尚未验证的部署行为

- 没有通过真实失败提交证明“构建失败时旧 Pages 版本保留”；这是阶段九原定验收之一，尚未测试。
- 没有自定义域名；使用项目子路径。
- 没有跑跨浏览器（只本机 Chrome 自动化 + Node HTTP 检查）。

## 3. Cloudflare Worker

### 3.1 部署信息

- Cloudflare OAuth 登录已完成（Wrangler 账号为 `simonwang2009@outlook.com` 的 Account；不记录任何令牌）。
- 使用 `pnpm --dir backend exec wrangler deploy` 真实上传；最新版本约 1329.55 KiB（gzip 242.78 KiB），Worker Startup Time 约 44 ms（Wrangler 输出）。
- 地址：<https://onion-blog-admin.simonwang2009.workers.dev>
- 静态后台：<https://onion-blog-admin.simonwang2009.workers.dev/admin/>
- Durable Object migration `v1`（`new_sqlite_classes: ["AdminState"]`）由 Wrangler deploy 应用。
- allowlist 变量 `ADMIN_GITHUB_IDS` 为 `134127287`（GitHub 登录名 `LSwzx` 的数字 ID）。
- 已设置 secret：`SESSION_ENCRYPTION_KEY`（base64 32 字节随机值；只显示名称，不显示值）。**尚未设置** `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`。
- 当前版本 ID：`5f262329-bba6-49c9-9acd-fc959e02fe06`。

### 3.2 线上基础安全检查

无 Cookie 的线上请求结果（Node fetch）：

| 请求 | 状态 | 说明 |
| --- | --- | --- |
| `GET /api/me` | 401 `AUTH_REQUIRED` | 需登录 |
| `GET /api/bootstrap` | 401 | 需登录 |
| `GET /api/audit` | 401 | 需登录 |
| `GET /api/media?path=...` | 401 | 需登录 |
| `POST /api/operations` | 401 | 需登录；没有绕过 CSRF/登录 |
| `POST /api/uploads` | 401 | 需登录 |
| `POST /api/validate` | 401 | 需登录 |
| `POST /auth/logout` | 401 | 需登录 |
| `GET /auth/login` | 503 `OAUTH_NOT_CONFIGURED` | 尚未设置 GitHub App 客户端凭据 |
| `GET /api/health` | 200 | `oauthConfigured:false` |
| `GET /admin/` | 200 | 管理后台静态页 |
| `GET /` | 302 | 重定向到 `/admin/` |

`/admin/` 线上响应头验证：

- `content-security-policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
- `x-frame-options: DENY`
- `x-content-type-options: nosniff`
- `referrer-policy: no-referrer`
- `permissions-policy: camera=(), microphone=(), geolocation=()`
- `cache-control: no-store`

**线上检查发现并修复的缺陷：** 之前 Worker 的错误响应没有显式设置 `content-type`，Cloudflare 返回 `text/plain;charset=UTF-8`，虽然前端能解析 JSON，但 API 合同应为 JSON。已在 `backend/src/http.ts` 的 `errorResponse` 增加 `content-type: application/json; charset=utf-8`；`pnpm check:backend`、`pnpm test:backend` 通过，重新 deploy 后实测 `/api/me` 返回 `401 application/json; charset=utf-8 no-store`。

已经验证的线上正常入口只有：`/api/health`、`/admin/` 静态资源、`/` 重定向。**需要 OAuth 才能进入的 API 仍未做真实管理员路径验收。**

## 4. Giscus 与评论

- 所有者已安装 Giscus GitHub App；用 `https://giscus.app/api/discussions?...repo=LSwzx%2Fonion-blog...` 探查，结果从之前的 403 `giscus is not installed on this repository` 变为 404 `Discussion not found`（表示 App 已可访问该仓库，只是还没有对应 Discussion），随后线上实测也加载出了 Giscus 评论区。
- `config/comments.json` 已设为：
  - `enabled: true`
  - `repo: LSwzx/onion-blog`
  - `repoId: R_kgDOWdWfBQ`
  - `category: Announcements`
  - `categoryId: DIC_kwDOWdWfBc4DOVgz`
- 公开站已重新构建并部署，线上文章页包含评论区。文章正文阅读时仍**不会自动请求第三方**；点击“加载评论”后才加载 `https://giscus.app/client.js` 与 iframe。
- 线上真实浏览器检查（Playwright Chrome，`https://lswzx.github.io/onion-blog/posts/building-onion-blog/`）：
  - 点击前 giscus API 响应 0 个；
  - 点击后创建 Giscus iframe，Giscus API 返回 404（尚无 Discussion），iframe 文字为 `0 个表情 0 条评论 输入预览 使用 GitHub 登录`；
  - 页面状态为 `loaded`；
  - 点击前不存在第三方评论请求；没有尝试真实登录 GitHub 或发表评论。
- 本机检查截图：`docs/assets/phase-09/production-comments.png`（线上页面）；`docs/assets/phase-09/giscus-live.png`（本机构建实测，已提交）。
- 阶段八的 `pnpm test:phase8` 已改为：先临时把原配置设为禁用完成 SEO/RSS 正常检查，再启用验证 Giscus 懒加载，最后恢复原始配置（当前为 `enabled:true`）并重建。原有 `enabled:false` 仓库也能运行；最新一次运行 **21/21 通过**。

未验证：GitHub 登录后创建 Discussion、发表/删除评论、Giscus 的主题切换/反应/回覆等真实交互；需要已登录的 GitHub 会话。

## 5. 当前唯一等待所有者的步骤：Worker 登录用 GitHub App

尚无 Worker 登录用 GitHub App 的 Client ID/Secret，`/auth/login` 因此返回 503。所需设置：

1. 打开 <https://github.com/settings/apps/new>。
2. GitHub App name：例如 `onion-blog-admin-lswzx`（全局唯一即可）；Homepage URL：`https://lswzx.github.io/onion-blog/`；Callback URL：`https://onion-blog-admin.simonwang2009.workers.dev/auth/callback`；取消 Webhook Active。
3. Repository permissions：Contents = Read and write；Actions = Read-only；Metadata = Read-only（自动）。安装范围：Only on this account。
4. Create GitHub App；复制 Client ID；生成并复制 Client Secret。
5. Install App → 只安装到 `LSwzx/onion-blog`。
6. 把两个值填入本机已被 git 忽略的 `backend/.dev.vars`（已建立模板，当前两个键为空）；不要粘贴到聊天或提交。

填好后由维护者上传为 Worker Secrets（`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`），再完成：

- 真实 `/auth/login` 跳转 GitHub、回调建立 HttpOnly Secure 会话、管理员 allowlist 检查；
- 线上 `/api/me`、`/api/bootstrap`、真实内容写入/发布、审计分支/构建状态；
- 线上 CSRF/Origin/会话吊销/上传等安全验收；
- 把本报告更新为“完成”，补充最终线上结果并提交推送。

## 6. 验证命令（本阶段当前已执行）

| 命令/检查 | 结果 |
| --- | --- |
| `pnpm --dir backend exec wrangler whoami` | OAuth 已登录；Account ID 可见 |
| `pnpm --dir backend exec wrangler deploy --dry-run` | 通过（部署前） |
| `pnpm build:admin` + `wrangler deploy` | 通过；Worker 上线 |
| `pnpm --dir backend exec wrangler secret put SESSION_ENCRYPTION_KEY` | 成功；secret 值未输出 |
| `pnpm check:backend`、`pnpm test:backend` | 通过（12 项单测）；错误 content-type 修复后重新 deploy |
| `pnpm build`（含 enabled comments） | 通过：13 页 + RSS/Sitemap/robots |
| `pnpm test:phase8`（原配置 enabled） | 21/21 通过 |
| GitHub Actions run 51780982510 | build + deploy 成功 |
| 线上 Worker 基础请求与安全头 | 见第 3 节；401/503 路径符合预期；CSP 等头存在 |
| 线上 Giscus 匿名加载 | 通过；未登录、未发表评论 |

尚未完成：真实 GitHub App OAuth、线上管理员功能验收、Pages 失败回退实测、真实 Worker 写入/上传验收、最终文档/提交。

## 7. 相关文件

- `.github/workflows/deploy-pages.yml`
- `backend/src/http.ts`（错误响应 content-type 修复）
- `backend/wrangler.jsonc`（ADMIN_GITHUB_IDS 已填；OAuth/secrets 未完成）
- `config/comments.json`（enabled=true，repoId/categoryId 已填）
- `tests/phase8-acceptance.mjs`（兼容原始 enabled/disabled，当前 21 检查）
- `README.md`（已更新已上线地址与剩余 OAuth 状态）
- `docs/assets/phase-09/production-comments.png`、`docs/assets/phase-09/giscus-live.png`
