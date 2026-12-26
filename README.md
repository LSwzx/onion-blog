# Onion Blog

个人技术博客与开发者作品集。公开站使用 Astro 静态生成并部署到 GitHub Pages；管理后台由 Cloudflare Worker 提供，内容、配置、图片与审计都以 GitHub 仓库为事实源。

本项目采用 [MIT + No Capture License（MITNC-1.1）](LICENSE)（`LicenseRef-MITNC-1.1`）。

**在线地址**

- 博客：<https://lswzx.github.io/onion-blog/>

## 功能

- **文章与项目**：Markdown 文章、分类/标签筛选、目录、代码高亮、阅读时间与进度、图片灯箱；项目卡片与可选 Markdown 详情页。
- **内容模块**：友链和导航分类，支持分组、排序与自定义图标/首字母回退。
- **搜索**：构建期生成静态搜索索引，MiniSearch 在浏览器内完成中文二元组分词、标题/摘要/正文检索与高亮。
- **SEO 与订阅**：canonical、Open Graph/Twitter Card、JSON-LD、RSS、Sitemap、robots.txt 和静态 404。
- **评论**：Giscus 接入 GitHub Discussions；访客点击“加载评论”后才请求第三方脚本。
- **后台管理**：文章、项目、友链、导航、站点配置、图片上传、回收站与操作审计。编辑器支持本机草稿自动保存与恢复、Markdown 实时预览、提交前校验和可修改的提交信息。
- **内容审核闸门**：后台保存只写入 `admin-pending` 分支并创建/复用 Pull Request；所有者在 GitHub 手动合并后才进入 `main` 并触发上线。
- **访问与安全**：GitHub App 用户 OAuth、数字 GitHub ID allowlist、PKCE/state、HttpOnly 同源 Cookie、CSRF/Origin 校验、幂等提交、限流、审计 outbox 与服务端图片校验。

## 架构与发布流程

```mermaid
flowchart LR
    A["管理后台 /admin/"] -->|OAuth 会话 + CSRF| W["Cloudflare Worker"]
    W -->|保存与上传| P["admin-pending 分支 + PR"]
    P -->|所有者在 GitHub 手动合并| M["main 分支"]
    M -->|GitHub Actions| B["构建静态站"]
    B --> G["GitHub Pages"]
    W -->|追加审计事件| S["system-audit 分支"]
    W --> D["Durable Object（会话/幂等/审计 outbox）"]
```

- **公开站**：Astro 在构建时读取 `config/*.json` 与 `content/*`，输出纯静态页面、RSS、搜索索引与 Sitemap。
- **管理后台**：React + Vite 单页应用，由 Worker Static Assets 提供。
- **Worker**：处理 GitHub OAuth 回调、会话、内容读写、图片校验/优化与审计；浏览器不接触 GitHub Token。
- **人工确认**：Worker 永远不直接更新 `main`。保存后后台顶部显示待审核横幅和 PR 链接；合并后刷新后台页面即回到新的 `main` 基线。
- **审计**：默认写入独立的 `system-audit` 分支，不触发 Pages 构建。审计分支和仓库历史是公开可读的。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 公开站 | Astro 7、TypeScript、浏览器原生 CSS、MiniSearch |
| 内容校验 | Zod、YAML、Markdown/YAML 内容集合 |
| 后台 | React 19、Vite 8、marked、DOMPurify |
| Worker | Cloudflare Workers、Durable Objects（SQLite）、Web Crypto、Wrangler |
| 发布 | GitHub REST / Git Data API、GitHub Actions、GitHub Pages、Giscus |

## 仓库结构

```text
.
├─ config/                站点、资料、首页、主题、SEO、评论等 JSON 配置
├─ content/               文章、项目、友链、导航、回收站
├─ public/                图片与静态资源
├─ src/                   Astro 页面、布局、组件、模块与核心库
├─ admin/                 管理后台 React 源码与构建配置
├─ backend/               Cloudflare Worker 源码、配置与测试
├─ shared/                前后端共享的 API 类型契约
├─ tests/                 单测、浏览器验收与 mock GitHub/OAuth
├─ scripts/               辅助脚本（例如生成默认 OG 图片）
├─ docs/                  各阶段架构、交付与验收报告
└─ .github/workflows/     GitHub Pages 部署 workflow
```

## 本地开发

环境要求：Node.js `>=22.23.4`、pnpm `11.24.0`；浏览器验收使用本机已安装的 Chrome。

```powershell
pnpm install

pnpm dev                  # 公开站开发服务器，http://127.0.0.1:4321/onion-blog/
pnpm check                # Astro / TypeScript 检查
pnpm build                # 生成静态站点 dist/
pnpm preview --port 4321  # 预览生产构建
pnpm test                 # 根目录单元测试（29 项）
```

### 内容与配置

- 文章：`content/posts/*.md`；草稿使用 `status: draft`，不会进入公开页面、搜索、RSS 或 Sitemap。
- 项目：`content/projects/*.json`；需要详情时同时提供 `content/projects/details/<id>.md`。
- 友链：`content/friends.json`；导航：`content/navigation.json`。
- 站点配置：`config/*.json`，修改前先看字段结构；构建和后台都会用同一套 Schema 校验。
- 当前仓库仍有明确标注的示例文章、示例项目和占位个人资料，发布真实内容前请替换。

### 管理后台与 Worker

```powershell
pnpm build:admin          # 构建 admin/dist，供 Worker Static Assets 使用
pnpm check:admin          # 后台 TypeScript 检查
pnpm check:backend        # Worker TypeScript 检查
pnpm test:backend         # Worker 图片 / 操作单测（12 项）
pnpm --dir backend dev    # 本地 Worker，默认 http://127.0.0.1:8787
```

本地运行前，把 `backend/.dev.vars.example` 复制为 `backend/.dev.vars`（该文件已被 `.gitignore` 忽略），填入 GitHub App 的 Client ID/Secret、32 字节随机会话密钥与管理员数字 ID。GitHub App 需要至少以下仓库权限：

- Contents：Read and write
- Actions：Read-only
- Pull requests：Read and write（审核 PR 必需）
- Metadata：Read-only

## 测试

| 命令 | 说明 |
| --- | --- |
| `pnpm test` | 根目录单测：配置/内容 Schema、搜索、SEO、主题、文本处理，共 29 项 |
| `pnpm test:backend` | Worker 图片校验/SVG 清理与操作逻辑，共 12 项 |
| `pnpm test:phase6-7` | 自包含浏览器端到端验收：启动 mock GitHub/OAuth、Wrangler local 和 Chrome；共 31 项，覆盖审核分支、PR、模拟合并、合并后安全接续旧基线 |
| `pnpm test:phase8` | 自包含构建/浏览器验收：RSS、Sitemap、SEO、隐私说明与 Giscus 懒加载，共 21 项 |
| `pnpm test:e2e`、`pnpm test:phase5` | 阶段四/五浏览器验收；需要先在另一个终端运行 `pnpm preview --port 4321` |

`test:phase6-7` 与 `test:phase8` 不需要云端凭据。`test:phase8` 会临时切换评论配置并在结束后恢复；如本机没有 Chrome，可按脚本提示设置 `PLAYWRIGHT_CHANNEL=msedge`。

## 部署

### 公开站

[`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) 在 `main` 收到 push 或手动触发时运行：

1. `pnpm install --frozen-lockfile`
2. `pnpm check`、`pnpm test`
3. `pnpm build`
4. 上传并部署 GitHub Pages artifact

公开站路径是项目子路径 `/onion-blog/`；切换自定义域前要同步调整 `config/site.json` 的 `url` / `base`。

### 管理 Worker

```powershell
pnpm build:admin
pnpm --dir backend exec wrangler deploy
```

生产环境使用 Worker Secrets 保存 `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET` 与 `SESSION_ENCRYPTION_KEY`，allowlist 在 `backend/wrangler.jsonc`；部署前确保 GitHub App 已安装到本仓库并接受最新权限。

## 安全、隐私与已知边界

- 仓库是公开的：草稿、回收站、审计事件和 Git 历史都可能被读取；不要把密钥或敏感内容写入仓库或后台。
- 审计写入失败不会阻断内容保存，事件会在下一次成功登录/操作时重试；旧内容可能仍留在 Git 历史中，永久删除不等于抹除历史。
- 后台写入改为 `admin-pending` PR 后，管理员需在 GitHub 手动合并；本仓库没有强制分支保护规则，有权限的人仍可手动改 `main`。
- 合并审核 PR 后如果编辑器里还有本地修改，服务端会在旧基线是当前工作区祖先、且本次改动路径在两端完全一致时安全接续到最新工作区；否则仍返回冲突并保留本地编辑供你处理。
- Giscus 是唯一按需加载的评论第三方；搜索和主题切换均在浏览器本地完成。项目没有接入访问统计或广告。
- Workers Free 的 CPU/内存/子请求预算未做完整线上极限测试；真实线上的文章/项目/图片合并上线、Pages 构建失败回退等场景仍属于后续验证项。
- 全部功能使用免费方案；若未来需要付费资源，应先取得明确批准。

## License

本项目采用 [MIT + No Capture License (MITNC-1.1)](LICENSE)（SPDX：`LicenseRef-MITNC-1.1`），版权归 `LSwzx` 所有。它提供 MIT 式的使用、复制、修改、分发、再许可和销售权利，但对符合其定义的 **Excluded Party** 保留权利；`NC` 指 **No Capture**，不是 NonCommercial（非商业）。

这是 **source-available** 许可，不是 OSI Open Source；GitHub 可能将其识别为 `Other`。完整条款以仓库根目录的 [`LICENSE`](LICENSE) 为准。许可原文与采用说明来自 [the-shop/mitnc](https://github.com/the-shop/mitnc)（v1.1）。

## 文档

- [阶段一/二：需求审计与技术选型](docs/stage-01-02-requirements-audit-and-tech-selection.md)
- [阶段三：系统架构设计](docs/stage-03-system-architecture.md)
- [阶段四：基础架构开发报告](docs/stage-04-foundation-report.md)
- [阶段五：核心内容模块开发报告](docs/stage-05-content-modules-report.md)
- [阶段六/七：管理后台与安全后端](docs/stage-06-07-admin-security-report.md)
- [阶段八：SEO、RSS/Sitemap 与评论准备](docs/stage-08-seo-feeds-comments-report.md)
- [阶段九：部署与线上验收](docs/stage-09-deployment-and-live-acceptance-report.md)
- [阶段十：管理后台人工审核闸门](docs/stage-10-admin-review-gate-report.md)

更完整的设计取舍、验证记录和仍未验证的边界都保留在 `docs/` 中。
