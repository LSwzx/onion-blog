# 阶段九：部署与线上验收报告

- 日期：2026-12-25
- 状态：**核心上线完成**——GitHub Pages、Cloudflare Worker、Pages workflow、真实 GitHub App OAuth、Secrets、allowlist、Giscus 与线上管理员登录均已验证。
- 仍保留的验证缺口见第 6 节；这些不是未完成的部署阻断项。

> 后续变更（阶段十）：管理后台写入已改为 `admin-pending` 审核分支 + Pull Request，必须由所有者在 GitHub 手动合并后才进入 `main`。本报告中的历史“线上配置保存”是在阶段十之前直接提交到 `main` 的记录；当前写入合同见[阶段十报告](stage-10-admin-review-gate-report.md)。

## 1. 当前结果总览

| 项目 | 状态 | 证据/地址 |
| --- | --- | --- |
| GitHub Pages 公开站 | 已启用并成功部署 | <https://lswzx.github.io/onion-blog/> |
| 部署 workflow | 已创建，push 到 `main` 自动构建部署 | `.github/workflows/deploy-pages.yml`；run [51780982510](https://github.com/LSwzx/onion-blog/actions/runs/51780982510) 与 [51781767905](https://github.com/LSwzx/onion-blog/actions/runs/51781767905) 均 success |
| Cloudflare Worker | 已部署，静态后台与 OAuth API 可访问 | <https://onion-blog-admin.simonwang2009.workers.dev> |
| Worker 基础安全 | 未登录 API 返回 401；CSP/安全头生效 | 第 3 节 |
| Worker secrets | `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`SESSION_ENCRYPTION_KEY` 均已设置 | `wrangler secret list` 只显示名称，不显示值 |
| 管理员 allowlist | 数字 GitHub ID `134127287`（LSwzx） | `backend/wrangler.jsonc` |
| 登录用 GitHub App | 已创建并安装到 `LSwzx/onion-blog` | `onion-blog-admin-lswzx`；App ID 6391330；installation ID 197331024 |
| 真实管理员 OAuth | **成功**；已进入活后台并加载真实仓库数据 | Edge 现有 GitHub 会话；`/api/health` 返回 `oauthConfigured:true` |
| 真实 Worker 写入 | 已创建 `system-audit` 分支并写入 `auth.login success` 事件 | 第 3.3 节；audit branch head `006e2d0f22c42a6ac7c56c17b3763b732e830c5c` |
| Giscus | App 已安装；`enabled:true`；本机与线上匿名加载已验证 | 第 4 节；尚无登录后发表评论验证 |
| 真实线上配置保存 | **成功**：所有者通过线上后台保存 `profile` 与 `homepage` 配置 | 真实提交 `eaf7830`、`73ab93f`；对应 Pages workflow runs `51784957371`、`51785491576` 均成功 |
| 真实线上文章/项目/图片上传 | **未执行** | 仍由本机 mock GitHub E2E 覆盖；没有向真实 main 写入测试内容或测试图片 |

公开站与管理后台均已真实在线，并已完成真实线上配置保存；**不把未执行的 Pages 失败回退、真实线上文章/项目/图片上传与 Giscus 发表评论标为已验证**。

## 2. GitHub Pages

### 2.1 Workflow

`.github/workflows/deploy-pages.yml`：

- 触发：`push` 到 `main`、`workflow_dispatch`。
- 权限：`contents: read`、`pages: write`、`id-token: write`。
- `concurrency.group: pages`，不取消进行中的部署。
- build job：`actions/checkout@v4`、`pnpm/action-setup@v4`（pnpm 11.24.0）、`actions/setup-node@v4`（Node 24 + pnpm cache）、`pnpm install --frozen-lockfile`、`pnpm check`、`pnpm test`、`pnpm build`、`actions/configure-pages@v5`、`actions/upload-pages-artifact@v3`。
- deploy job：environment `github-pages`、`actions/deploy-pages@v4`。

GitHub Pages 通过 `gh api -X POST repos/LSwzx/onion-blog/pages -f build_type=workflow` 启用；没有使用旧 `gh-pages` 分支方案。首次 run 51780982510 的 build/deploy 均成功，后续文档提交触发的 run 51781767905 也成功。

### 2.2 线上验证

线上 URL 均返回 200（Node fetch）：

- `/onion-blog/`：HTML 39268 B
- `/onion-blog/rss.xml`：`application/xml`，2185 B
- `/onion-blog/sitemap.xml`：`application/xml`，1176 B
- `/onion-blog/robots.txt`：`text/plain; charset=utf-8`，80 B
- `/onion-blog/privacy/`：HTML 39543 B；正文含“Giscus 评论区已启用”
- `/onion-blog/images/og-default.png`：`image/png`，160966 B
- `/onion-blog/search/`：HTML，noindex

线上文章页 `posts/building-onion-blog/` 已包含 `data-comments` 与 `data-giscus-config`，部署的是带评论区的构建。

### 2.3 尚未验证的部署行为

- 没有通过真实失败提交证明“构建失败时旧 Pages 版本保留”；这是剩余验证项。
- 没有自定义域名；使用项目子路径。
- 没有跨浏览器验证（本机 Chrome 自动化 + Edge 管理员真实登录 + Node HTTP 检查）。

## 3. Cloudflare Worker 与真实管理员 OAuth

### 3.1 部署与配置

- Cloudflare OAuth 登录已完成（Wrangler 账号 `simonwang2009@outlook.com` 的 Account；不记录任何令牌）。
- 使用 `pnpm --dir backend exec wrangler deploy` 真实上传；Worker Startup Time 约 44 ms（Wrangler 输出）。
- 地址：<https://onion-blog-admin.simonwang2009.workers.dev>；静态后台：<https://onion-blog-admin.simonwang2009.workers.dev/admin/>。
- Durable Object migration `v1`（`new_sqlite_classes: ["AdminState"]`）由 Wrangler deploy 应用。
- allowlist 变量 `ADMIN_GITHUB_IDS=134127287`（GitHub 登录名 `LSwzx` 的数字 ID）。
- Worker secrets 当前为 `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`SESSION_ENCRYPTION_KEY`；三个 secret 均已上传，值没有写入报告或 Git。
- `SESSION_ENCRYPTION_KEY` 由 32 字节安全随机值 base64 编码，只通过管道交给 `wrangler secret put`；未写入仓库。
- GitHub App Client ID/Secret 也只写入被 `.gitignore` 忽略的 `backend/.dev.vars` 并上传为 Worker Secrets； `.dev.vars` 未提交。

### 3.2 登录用 GitHub App

- 名称：`onion-blog-admin-lswzx`；App ID：`6391330`；Client ID 公开值见 GitHub App 设置。
- 拥有者：`LSwzx`；安装范围仅 `LSwzx/onion-blog`；installation ID `197331024`。
- Callback URL：`https://onion-blog-admin.simonwang2009.workers.dev/auth/callback`；Homepage URL：`https://lswzx.github.io/onion-blog/`。
- Repository permissions：Contents = Read and write；Actions = Read-only；Metadata = Read-only（自动）。Webhook Active 关闭；“Only on this account”选择已选。未启用额外组织/用户权限。
- GitHub App 通过所有者已登录的 Edge 窗口创建、生成 Client Secret 并安装；Client Secret 仅通过工具保存到本机忽略文件与 Worker secret，未在回复/报告/Git 中输出。
- Worker `/api/health` 从 `oauthConfigured:false` 变为：
  ```json
  {"ok":true,"data":{"service":"onion-blog-admin","oauthConfigured":true}}
  ```

### 3.3 真实 OAuth 与管理后台验证

- 线上 `/auth/login`（真实 client ID）返回 302，Location 为 GitHub OAuth authorize URL，带 `client_id`、`%2Fonion-blog%2F` 项目回调、`state`、PKCE `code_challenge` 和 `code_challenge_method=S256`；同时 Set-Cookie 浏览器 nonce。
- 在 Edge 中通过 GitHub 的授权页（`Authorize onion-blog-admin-lswzx`）实际授权后，回调重定向回 `/admin/`，管理后台加载出：
  - `LSwzx` 用户；
  - 仓库 `LSwzx/onion-blog`、分支 `main`、HEAD `c6e5754`；
  - 4 篇文章（3 已发布 + 1 草稿）、2 个项目、4 个友链、5 个导航条目；
  - 仓库示例内容提示。
- 这证明真实 GitHub App 用户授权、PKCE/callback、会话建立、allowlist、GitHub `/user`、真实 `/api/bootstrap` 读取全部贯通。
- Worker 的审计 outbox 随第一次真实登录在 GitHub 写入 `system-audit` 分支（此前不存在），实际事件为：
  ```json
  {"id":"0f3601eb-30a2-4fee-86ce-a108dd5b4086","time":"2026-12-25T12:14:02.000Z","actorGitHubId":134127287,"actorLogin":"LSwzx","action":"auth.login","objectType":"session","objectId":"admin","result":"success"}
  ```
  该分支文件为 `audit/2026/12/2026-12-25.jsonl`，分支 head `006e2d0f22c42a6ac7c56c17b3763b732e830c5c`。这是真实 Worker→GitHub 写入路径的线上证据。
- 线上登录截图：`docs/assets/phase-09/admin-live-login.jpg`。

### 3.4 未登录基础安全检查（仍有效）

无 Cookie 的线上请求（Node fetch）：

| 请求 | 状态 | 说明 |
| --- | --- | --- |
| `GET /api/me` | 401 `AUTH_REQUIRED` | 需登录 |
| `GET /api/bootstrap` | 401 | 需登录 |
| `GET /api/audit` | 401 | 需登录 |
| `GET /api/media?path=...` | 401 | 需登录 |
| `POST /api/operations` | 401 | 需登录；没有绕过登录 |
| `POST /api/uploads` | 401 | 需登录 |
| `POST /api/validate` | 401 | 需登录 |
| `POST /auth/logout` | 401 | 需登录 |
| `GET /api/health` | 200 | 当前 `oauthConfigured:true` |
| `GET /admin/` | 200 | 管理后台静态页 |
| `GET /` | 302 | 重定向到 `/admin/` |

配置 GitHub App secrets 之前，`/auth/login` 曾返回 `503 OAUTH_NOT_CONFIGURED`；配置后为 302 GitHub 授权跳转。

`/admin/` 线上响应头验证：

- `content-security-policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
- `x-frame-options: DENY`
- `x-content-type-options: nosniff`
- `referrer-policy: no-referrer`
- `permissions-policy: camera=(), microphone=(), geolocation=()`
- `cache-control: no-store`

**线上检查发现并修复的缺陷：** Worker 的错误响应之前没有显式设置 `content-type`，Cloudflare 返回 `text/plain;charset=UTF-8`。已在 `backend/src/http.ts` 的 `errorResponse` 增加 `content-type: application/json; charset=utf-8`；`pnpm check:backend`、`pnpm test:backend` 通过，重新 deploy 后实测 `/api/me` 返回 `401 application/json; charset=utf-8 no-store`。

### 3.5 真实线上配置保存与构建状态修复

- 所有者已通过线上管理后台实际保存两次配置：
  - `eaf7830`：`config: update profile settings`，Pages workflow `51784957371` 成功；
  - `73ab93f`：`config: update homepage settings`，Pages workflow `51785491576` 成功。
- 两次保存均由真实 Worker 使用 GitHub App 用户令牌、真实 GitHub Git Data API 与 `force:false` 提交到 `main`，说明线上读取与配置写入链路有效。
- 首次保存后，后台顶部曾显示“尚未发现关联的 GitHub Actions 运行（可能尚未配置部署工作流）”。核查表明提交后 GitHub Actions 运行创建有约 3 秒延迟，而 `BuildStatusBanner` 把单次 `no-workflow` 查询当成了终态，导致停止轮询；实际两次提交的 workflow 均成功。
- 修复：`admin/src/components/BuildStatusBanner.tsx` 的终态集合移除 `no-workflow`，在尝试预算内继续轮询直到运行出现或成功/失败/取消；Worker 的无运行文案改为“可能仍在排队或尚未配置部署工作流”。mock GitHub 也改为首次查询返回空、下一次才出现运行，以覆盖此竞态。
- 修复后 `pnpm test:phase6-7` 的迟延工作流场景 27 个检查点全部通过；已构建并重新部署 Worker（新版本 `a8eca22a-44b4-4f4e-90df-9a4e7dd7b610`），线上 `/admin/` 已引用新 bundle `index-D13rYgsw.js`。

## 4. Giscus 与评论

- GitHub Discussions 与 Giscus GitHub App 均已启用。`giscus.app/api/discussions` 探查由 403 `giscus is not installed on this repository` 变为 404 `Discussion not found`（App 已可访问仓库，只是尚无 Discussion）。
- `config/comments.json` 已设为：
  - `enabled: true`
  - `repo: LSwzx/onion-blog`
  - `repoId: R_kgDOWdWfBQ`
  - `category: Announcements`
  - `categoryId: DIC_kwDOWdWfBc4DOVgz`
- 公开站已重新构建并部署，线上文章页包含评论区；阅读正文不会自动请求第三方，点击“加载评论”后才加载 `https://giscus.app/client.js` 与 iframe。
- 线上真实浏览器检查（Playwright Chrome，`https://lswzx.github.io/onion-blog/posts/building-onion-blog/`）：
  - 点击前 giscus API 响应 0 个；
  - 点击后创建 Giscus iframe，Giscus API 返回 404（尚无 Discussion），iframe 文字为 `0 个表情 0 条评论 输入预览 使用 GitHub 登录`；
  - 页面状态为 `loaded`；点击前没有第三方评论请求。
- 本机 enabled 构建实测（`docs/assets/phase-09/giscus-live.png`）与线上截图（`docs/assets/phase-09/production-comments.png`）均捕获了 Giscus 登录入口。
- `pnpm test:phase8` 已适应原始配置的 enabled/disabled 两种状态：先临时禁用完成 SEO/RSS 正常检查，再启用验证 Giscus 懒加载门禁，最后恢复原配置并重建；最新一次运行 21/21 通过。

未验证：GitHub 登录后创建 Discussion、发表/删除评论、主题切换/反应/回覆等真实交互；需要已登录的 GitHub 会话。

## 5. 相关文件

- `.github/workflows/deploy-pages.yml`
- `backend/src/http.ts`（错误响应 content-type 修复）
- `backend/wrangler.jsonc`（allowlist 数字 ID）
- `config/comments.json`（enabled=true；真实 repoId/categoryId）
- `tests/phase8-acceptance.mjs`（兼容原始 enabled/disabled，当前 21 检查）
- `docs/assets/phase-09/admin-live-login.jpg`（真实 OAuth 登录后的线上后台）
- `docs/assets/phase-09/production-comments.png`（线上 Giscus 匿名加载）
- `docs/assets/phase-09/giscus-live.png`（本机构建实测）
- `backend/.dev.vars`（本机、gitignored；只保存本地/上传用凭据，未入库）

## 6. 尚未验证 / 非阻断验证缺口

1. **真实线上文章/项目/图片写入尚未执行**：线上已实际保存两次配置（见 3.5），但未通过线上后台保存测试文章、项目或上传真实图片。真实 Worker→GitHub 写入已由 `system-audit` 分支与两次线上配置提交证明；本地 mock GitHub E2E 覆盖了文章、项目、回收站、上传、幂等与冲突。
2. **Pages 失败回退未实测**：未用真实失败构建证明旧 Pages 版本保留；这是原阶段九验收项之一，不能宣称已验证。
3. **Giscus 发表评论未验证**：匿名和 iframe 登录入口已实测，但没有登录 GitHub 后发表/删除评论或创建 Discussion。
4. **Worker Free 实测资源预算未测**：真实 5MB 上传、最坏 SVG 清理、大仓库读取的 CPU/内存/子请求限制未在 Cloudflare 实测；仍保留前阶段的限制说明。
5. **限流/上游故障未故障注入**：真实线上未逐一触发 429、Worker 限流、GitHub 5xx、审计 outbox 长期失败等路径。
6. **真实上传/媒体代理未在线上验证**：后台媒体代理在本地 E2E 已验证；线上未登录执行上传。
7. **没有访问统计**：本项目仍然不接入访问统计、广告或追踪脚本。
8. **隐私与历史语义**：公开仓库中的草稿/回收站/审计可被读取，Git 历史仍保留旧版本；线上 Giscus 评论内容由 GitHub Discussions 公开保存。

## 7. 验证命令

| 命令/检查 | 结果 |
| --- | --- |
| `pnpm --dir backend exec wrangler whoami` | OAuth 已登录；Account ID 可见 |
| `pnpm --dir backend exec wrangler deploy --dry-run` | 通过（部署前） |
| `pnpm build:admin` + `wrangler deploy` | 通过；Worker 上线 |
| `wrangler secret put` × 3 | `SESSION_ENCRYPTION_KEY`、`GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET` 成功；值未输出 |
| `pnpm check:backend`、`pnpm test:backend` | 通过（12 项单测）；错误 content-type 修复后重新 deploy |
| `pnpm build`（enabled comments） | 通过：13 页 + RSS/Sitemap/robots |
| `pnpm test:phase8`（原配置 enabled） | 21/21 通过 |
| GitHub Actions run 51780982510 / 51781767905 | build + deploy 成功 |
| 线上 Worker 基础请求与安全头 | 401/CSP 等符合预期；当前 `oauthConfigured:true` |
| 真实 `/auth/login` → GitHub authorize → callback | 成功；进入线上后台并加载真实仓库数据 |
| `system-audit` 分支 | 存在；含 `auth.login success` JSONL 事件 |
| 线上 Giscus 匿名加载 | 成功；未登录、未发表评论 |
| 真实线上配置保存 | 成功：`eaf7830` + `73ab93f`，Pages runs 成功 |
| 真实线上文章/项目/图片写入、Pages 失败回退 | 未执行（见第 6 节） |

实现与文档更新会随本次上线记录再提交推送；`README.md` 和 `docs/stage-03-system-architecture.md` 已同步上线地址、OAuth 与 Giscus 状态。
