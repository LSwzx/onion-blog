# Onion Blog｜第三阶段系统架构设计

> - 状态：架构基线已完成。由项目所有者授权执行方在阶段三、四中自行决策。
> - 日期：2026-12-24
> - 依据：`stage-01-02-requirements-audit-and-tech-selection.md` 中已经核验的平台事实、风险和建议。
> - 本文是设计与约束说明；阶段四只实现了基础前端工程，后端、内容模块和管理后台仍按后续阶段实施。

## 3.1 已作决议与架构边界

项目所有者已明确要求“直接做第三、四步，不要询问”。因此以下决议由执行方按“免费优先、简单可维护、隐私风险透明、不过度设计”的原则作出，并作为后续实现基线。

| ID | 决议 | 理由与后果 |
| --- | --- | --- |
| D1 | **公开单仓库**。`onion-blog` 保持 public；草稿、回收站和管理数据可能在仓库中被读取，构建产物不包含未发布内容。 | 保留现有仓库、GitHub Free + Pages 与单仓维护，不引入第二个私有仓库和跨仓构建凭据。README 与仓库描述中的“私有仓库”已在阶段四纠正。若未来要求“他人不能读取草稿”，必须迁移到私有内容仓 + 公开部署仓，那是一次需求/架构变更。 |
| D2 | 允许 Cloudflare **Durable Object（SQLite 后端）** 保存短生命周期安全运行态：OAuth state/PKCE verifier、会话、加密后的 Token、幂等键、限流计数和审计待发送队列。 | 没有这层就无法同时可靠地实现“退出立即失效、Token 只在服务端、幂等、防刷”。它不是内容数据库：文章、配置、图片和审计的权威副本都在 GitHub，DO 数据丢失最多导致重新登录或重试。KV 因最终一致性不用于会话吊销。 |
| D3 | **浏览器先优化图片，Worker 在服务端检查并提交**。若原型证明 Worker Free 无法在 10 ms CPU 内可靠完成 5 MB 上传/编码或 SVG 清理，则改用 **GitHub Actions 服务端异步优化**，不自动开启付费。 | 首选路线不花钱、不需要重型 Worker。代价是“上传后自动压缩”改为“上传前客户端预处理 + 服务端验证最终文件”，这一点已作为明确取舍记录。无论哪条路线，进入 Git 历史的内容仍可能保留旧版本（D6）。 |
| D4 | 管理界面和 API **同源部署在 Worker 源**；公开博客仍在 GitHub Pages。 | 默认 `*.github.io` 与 `*.workers.dev` 跨站，HttpOnly 会话 Cookie 不可靠。后台是独立入口但同一套视觉与前端代码；从公开站链接到 Worker 管理地址。未来有自定义域名时可把入口迁移到自定义域，不改变 API 语义。 |
| D5 | 使用 **GitHub App 用户授权**，走 GitHub OAuth 2.0 Web Flow。 | App 只安装到 `LSwzx/onion-blog`，权限按需设为 Contents 读写、Actions 只读（及必要的最小权限）；令牌为短期用户访问令牌。比 OAuth App 的粗粒度 repo scope 更小。仍以不可变 GitHub 数字用户 ID 做服务端 allowlist。 |
| D6 | “永久删除”定义为 **从默认分支移除并由站点/搜索/RSS/Sitemap 清除**；不承诺抹除 Git 历史中的旧对象。 | 保持 Git 审计、可恢复性和协作安全。若要“历史也完全不可读”，必须在 D1 上改为私有内容仓，并单独设计历史清理；不在首版范围内。 |
| D7 | 评论采用 Giscus，使用当前公开仓库的 Discussions；懒加载并更新隐私说明。 | GitHub Discussions 与 Giscus GitHub App 已于 2026-12-25 开启/安装，仓库/Announcements 分类 ID 已写入配置，`enabled:true`。公开站文章页的线上匿名加载已实测，点击前不会请求第三方；尚未实际登录发表评论。访客登录评论属于 GitHub 第三方处理，隐私说明不能写“无任何第三方 Cookie”。 |
| D8 | 接受 GitHub Pages 项目站点子路径 `https://lswzx.github.io/onion-blog/`，所有站内 URL 通过统一 base 助手生成。 | 与免费项目站点一致；RSS 实际地址为 `/onion-blog/rss.xml`。以后改自定义域或用户站根目录时只改 `site.url` / `site.base` 及验证，不把根路径写死到组件里。 |

### 3.1.1 不变量（设计与实现都必须满足）

1. 公开站点只有静态输出；访客页不包含任何后台 Secret、GitHub Token 或可写凭据。
2. 草稿、回收站、未发布的修改不得进入页面、搜索记录、RSS、Sitemap；在构建入口过滤，而不是在 UI 隐藏。
3. 没有服务端验证的后台操作不存在。隐藏按钮、前端路由守卫只用于体验，不是授权。
4. 内容写入只走服务端 GitHub API；浏览器永远不持有 GitHub Token。管理后台保存先写 `admin-pending` 审核分支并创建/复用 PR，由所有者在 GitHub 手动合并后才进入 `main`；不强制推送、不静默覆盖远端。
5. Git 是内容、配置、图片和审计的事实源；Cloudflare 只保存可以重建的安全运行态。
6. 默认全部免费。任何 Paid 计划、超额付费、第三方付费服务或新增存储，都要先单独评估并告知费用。
7. 数据格式校验失败时不发布；构建失败时保留上一个可用的 Pages 部署（第九阶段实测确认），不能靠静默回退掩盖错误。

### 3.1.2 第一阶段范围之外

不实现评论/统计服务、数据库、第三方图床、外部备份、管理员注册/邀请、多用户角色、可视化页面搭建、插件市场。第一版只有单管理员，内容来源全部是仓库文件。

## 3.2 系统总览

```mermaid
flowchart LR
  Visitor["访客浏览器"]
  Admin["管理员浏览器"]

  subgraph GH["GitHub"]
    Pages["GitHub Pages<br/>公开静态站点"]
    Repo[("onion-blog 仓库<br/>main + 审计分支")]
    Actions["GitHub Actions<br/>构建 / 部署 / 可选图片处理"]
    Discussions["Discussions<br/>Giscus 评论"]
  end

  subgraph CF["Cloudflare Workers Free"]
    AdminAssets["/admin 管理界面<br/>静态资源"]
    API["/api 校验、发布、查询"]
    Auth["/auth OAuth 与回调"]
    DO[("Durable Object<br/>短期安全状态")]
  end

  GitHubAPI["GitHub OAuth / REST API"]

  Visitor -->|HTTPS| Pages
  Visitor -.->|仅评论区按需加载| Discussions
  Admin -->|HTTPS 同源| AdminAssets
  Admin -->|同源 API + 会话 Cookie| API
  Admin -->|登录重定向| Auth
  API -->|校验会话| Auth
  API -->|会话、幂等、限流| DO
  Auth -->|PKCE/state/令牌| DO
  Auth -->|授权码换令牌| GitHubAPI
  API -->|Git Data API<br/>fast-forward 写入| Repo
  Repo -->|main push 触发| Actions
  Actions -->|上传并部署静态产物| Pages
  Actions -->|构建时读取| Repo
```

### 3.2.1 职责边界

| 组件 | 负责 | 不负责 |
| --- | --- | --- |
| Astro 静态站点 | 页面、主题、Markdown 渲染、搜索索引制品、RSS/Sitemap、SEO | 任何权限判断、Token、内容写入 |
| Worker | OAuth 回调、会话、服务端授权、Schema/路径/图片校验、GitHub API 编排、限流、幂等、审计 outbox | 在请求内做重 CPU 解码、从独立数据库读取内容、直接提供公开博客页面 |
| Durable Object | 单管理员场景下的短生命周期安全状态与强一致串行化 | 文章/配置的权威存储、长期内容备份 |
| GitHub Actions | 构建/部署 Pages；D3 备选路线的图片处理；未来 Worker 的部署 | 作为交互式 OAuth 回调服务 |
| GitHub 仓库 | 内容、配置、图片、代码与审计的版本化持久化 | 动态执行环境、管理员秘密存储 |
| GitHub Pages | 向公众提供静态文件与搜索索引 | 执行后端、设置 Cookie、处理 OAuth |

## 3.3 模块注册机制

模块注册表是**编译期静态清单**，不是运行时插件系统。每个模块是一个目录，导出 `ModuleDefinition`；`src/modules/index.ts` 显式导入并注册。新增模块只改一个注册入口和模块自身，不在 Header、Footer、搜索页、后台导航四处散落硬编码。

```mermaid
flowchart TB
  Posts["posts 模块"] --> Registry
  Projects["projects 模块"] --> Registry
  Friends["friends 模块"] --> Registry
  Navigation["navigation 模块"] --> Registry
  Registry["src/modules/index.ts<br/>静态注册表"]

  Registry --> Routes["统一静态路由<br/>页面 + 参数"]
  Registry --> Nav["主导航 / 页脚贡献"]
  Registry --> Search["统一 Search Record<br/>搜索索引"]
  Registry --> Sitemap["Sitemap / Feed 范围"]
  Registry --> Admin["后台资源清单<br/>表单类型 / 权限"]
  Registry --> Meta["模块元数据"]
```

### 3.3.1 接口草案

下面是概念接口，实际类型在第五阶段与第一个模块一起落地；字段保持小而明确，不引入事件总线、生命周期钩子或动态代码加载。

```ts
export interface SearchRecord {
  id: string;                 // 模块内稳定 ID，如 post:<slug>
  moduleId: string;           // posts / projects / friends / navigation
  type: string;               // 用于结果筛选与展示
  title: string;
  summary?: string;
  body?: string;              // 文章正文纯文本；不包含草稿或回收站内容
  keywords: string[];         // 标签、技术栈、导航关键词等
  url: string;                // 最终站内地址（不含域名）
}

export interface RouteContribution {
  id: string;
  privateOnly?: boolean;
  paths: () => Promise<StaticRoute[]>;
  render: unknown;            // Astro 组件；实现时补精确类型
}

export interface ModuleDefinition {
  id: string;                 // 全局唯一，同时作为内容目录名
  label: string;
  description?: string;
  navigation?: NavigationContribution[];
  routes?: RouteContribution[];
  search?: (context: BuildContext) => Promise<SearchRecord[]>;
  sitemap?: (context: BuildContext) => Promise<SitemapEntry[]>;
  admin?: AdminContribution;  // resource、label、editor kind、schema 名
}

export function defineModule(module: ModuleDefinition): ModuleDefinition {
  return module;
}
```

**路由：** 未发布的动态内容路由由一个统一静态入口收集各模块的路径与最小可序列化 props，再按模块 ID/路由 ID 找到视图组件渲染；首页、关于、404 等核心固定页仍可直接使用 Astro 文件路由。模块 ID、路由 ID、最终 path 冲突在构建开始时直接报错。该动态入口的具体实现要在第五阶段用第一个模块实测，不能用“能构建但丢失静态路径”的方式交差。

**导航：** 模块贡献 `location: "header" | "footer"`、`label`、`href`、`order`；布局只从注册表聚合后的结果渲染，不感知 posts/projects 等具体模块。

**搜索：** 每个模块负责把自己的可见数据转成 `SearchRecord`。注册表聚合后生成索引输入；草稿状态在模块的 `collect` 中先过滤。模块没有贡献搜索时不会悄悄搜索原始 Markdown 或文件系统。

**后台：** 每个资源声明统一的资源名、显示名、编辑类型、加载/保存接口对应键；后台壳根据清单生成入口。后台不直接导入每个模块的内部 UI。具体表单在对应阶段实现。

**RSS/Sitemap：** 只有声明为公开文章/页面的记录才贡献；Sitemap 自动包含公开模块路由并支持排除列表。审计、草稿、搜索合成页永不进入。

### 3.3.2 各模块的边界

| 模块 | 数据来源 | 公共职责 | 私有/未来职责 |
| --- | --- | --- | --- |
| posts | `content/posts/*.md` + 图片引用 | 列表、分类/标签、详情、TOC、阅读时间、上下篇；产出已发布搜索记录 | 编辑器、草稿保存、发布/回收；产出编辑视图所需元数据 |
| projects | `content/projects/*.json` + 可选 Markdown 详情 | 项目卡片列表、可选详情、精选 | 编辑器/校验/回收 |
| friends | `content/friends.json` | Logo 墙、分组与排序、失败占位 | 批量编辑、排序、回收 |
| navigation | `content/navigation.json` | 分类卡片、排序、外链、关键词 | 分类/链接编辑、排序、回收 |
| core（不属于内容模块） | config JSON、代码 | 首页、关于、404、主题、页脚、SEO 基础 | 后台壳、站点设置管理 |

跨模块不互相导入内部文件；共享的只有 `packages/contracts` 一类的纯 Schema/类型与注册表接口。第五阶段先做最小两模块验证机制，再扩展到四模块，避免先造框架后找用途。

## 3.4 内容、配置与持久化结构

### 3.4.1 目标目录（阶段四已落地的部分用粗体）

```text
onion-blog/
├── **astro.config.mjs**
├── **package.json** / **pnpm-lock.yaml** / **tsconfig.json**
├── **config/**
│   ├── **site.json** / **profile.json** / **homepage.json**
│   ├── **theme.json** / **social.json** / **footer.json** / **seo.json**
│   └── comments.json                         # 阶段八
├── content/
│   ├── posts/<slug>.md
│   ├── projects/<id>.json
│   ├── friends.json
│   ├── navigation.json
│   └── .trash/<module>/<id>/entry + meta.json
├── public/
│   ├── **favicon.svg**
│   ├── images/
│   └── uploads/<yyyy>/<mm>/<hash>.<ext>
├── src/
│   ├── **components/** / **layouts/** / **pages/** / **scripts/** / **styles/**
│   ├── **lib/**                             # config、paths、schemas、未来 API 客户端
│   ├── types/
│   ├── modules/                             # 阶段五：注册表与内容模块
│   ├── registry/                            # 如与 modules 合并则在文档记录
│   └── services/                            # 构建期内容读取/搜索适配
├── backend/                                 # 阶段六/七：Worker 源码与 wrangler 配置
├── packages/contracts/                      # 阶段六/七从 src/lib/schemas 提取共享纯 Schema
├── **tests/**
└── docs/
```

粗体为阶段四当时落地的文件/目录；其余为后续阶段计划，不代表已经存在或已实现。阶段五已在此基础上新增 `content/`、`src/modules/`、`src/pages/[...path].astro` 与搜索端点/页面（详见[第五阶段报告](stage-05-content-modules-report.md)）；后端目录仍未用空壳冒充已实现。

### 3.4.2 内容格式

**文章**：一篇一个 `content/posts/<slug>.md`，slug 为小写 ASCII kebab-case；`date` 为 ISO 日期（带可选时间的按 ISO 8601 保存），用于排序，另可保存 `updated`。核心 frontmatter：

```yaml
---
title: "文章标题"
date: "2026-12-22"
description: "文章简介"
category: "技术"
tags: [AI, 开发]
status: "draft"        # 只允许 draft | published
cover: ""              # 可空，不强制配图
---
```

可选 SEO 字段、摘要、更新时间等在阶段五的共享 Schema 中定义；未填时按标题/摘要生成默认 Meta。`slug` 从文件名取得，重命名视为删除旧路径并新增新路径；需要迁移时同时写入重定向/旧 URL 记录（阶段五再定，不在首版提前做复杂系统）。

**项目**：`content/projects/<id>.json`，字段：`id`, `name`, `description`, `cover`, `techStack[]`, `github`, `demo`, `featured`, `hasDetailPage`, `sortOrder`，可选详情 Markdown 引用或独立 JSON 字段。`id` 与文件名一致。

**友链**：`content/friends.json` 一个文件，顶层带 schema 版本、分组数组和条目数组。分组有稳定 ID、显示名、排序；条目有稳定 ID、网站名称、URL、简介、可选 Logo/Favicon、分组 ID、排序。URL 和图片路径校验；缺失/加载失败在 UI 显示占位。

**导航**：`content/navigation.json` 独立于友链；分类 ID/名称/排序与站点条目 ID/名称/URL/图标/简介/关键词/分类/排序。搜索直接消费名称、简介和关键词。

### 3.4.3 配置中心

| 文件 | 管理内容 | 当前状态 |
| --- | --- | --- |
| `config/site.json` | 站点名、字标、语言、URL、base、起始年份、仓库地址 | 已实现并由 Zod 校验 |
| `config/profile.json` | 显示名、GitHub 用户名、头像、简介、方向、技能、状态 | 已实现；真实个人资料未提供，当前为明确占位 |
| `config/homepage.json` | 首页文案、动作按钮、原则卡片 | 已实现并由 Zod 校验 |
| `config/theme.json` | 默认主题偏好、装饰动效默认值 | 已实现；偏好以浏览器本地存储覆盖 |
| `config/social.json` | 社交入口 | 已实现；目前只有已知 GitHub |
| `config/footer.json` | 页脚标语 | 已实现 |
| `config/seo.json` | 默认标题、描述模板、Twitter Card | 阶段八完成：canonical、OG/Twitter 图片、文章元数据、JSON-LD 与 RSS/Sitemap 发现；当前 Twitter Card 为 `summary_large_image` |
| `config/comments.json` | Giscus 仓库、分类、映射等 | 仓库/分类 ID 已填；Schema 要求启用时必须有完整 ID；Giscus App 已安装，`enabled:true`；匿名线上加载已验证，发表评论未验证 |

所有 JSON 经共享 Zod Schema 解析；错误包含文件名、字段路径和中文原因。阶段四的构建期解析会在错误时直接终止构建、不生成新产物；不能把无效配置悄悄替换成默认值继续部署。GitHub Pages 已通过 Actions 首次真实部署，但“构建失败时保留上一线上版本”的回退行为尚未专门实测。

### 3.4.4 图片与回收站

- D3 的浏览器预处理产物（或备选 Actions 产物）放在 `public/uploads/yyyy/mm/<content-hash>.<ext>`；文件名带内容哈希，便于缓存和发现重复上传。图片元数据（可选 alt、尺寸）在 Markdown/JSON 里引用；HTML 中必须有合理 alt。
- 上传限制：单张 ≤ 5 MB；只允许 JPG、PNG、WebP、GIF、SVG。实际文件头/结构校验通过后才可写入。SVG 必须允许列表清理并验证不含脚本/事件属性/外部危险引用；GIF 保留动画帧。无法验证或无法安全处理的文件直接拒绝，不写入。
- 回收站：阶段六/七实际实现为 `content/.trash/<operationId-derived-id>.json`，记录 kind/module、标题、原路径、删除时间、操作者数字 GitHub ID 与可恢复 payload。它不在任何内容 loader 的扫描范围内，不进入构建。恢复 = 重新走正常校验与写入，目标已存在/分组缺失返回冲突；永久删除 = 从当前分支移除记录，构建不再包含（D6 的历史语义）。
- 删除文章不会自动删除 Giscus 讨论；这是第三方评论系统的独立数据。隐私说明和管理提示应告知。

### 3.4.5 审计分支

审计记录默认持久化到独立的 `system-audit` 分支（由 Worker 首次写入时创建，内容示例 `audit/YYYY/MM/<day>.jsonl`），Worker 不把它合并进 `main`、不触发 Pages 部署。2026-12-25 所有者已通过 PR #1 手动把当时的审计快照合并进 `main` 一次；后续审计仍只追加到 `system-audit`，不要把审计分支当作内容审核 PR 合并。事件最小字段：`id`, `time` (UTC), `actorGitHubId`, `action`, `objectType`, `objectId`, `result`, `requestId`, `commitSha?`, `errorCode?`。禁止存 Token、Client Secret、Cookie、密码、完整请求体、非必要 IP/邮箱。审计事件公开可读（D1），所以字段最小化。

成功/失败均记录；API 结果未知时记录“结果待确认”并在后续确认，不伪造成功。Worker 在 DO 中保留待发送 outbox，失败可重试；审计写入失败不会反向宣称内容写入失败。登录失败事件同样受 DO 限流，避免公网攻击无限制造审计提交。审计分支与 main 的并发由各自引用管理，不用强推。

## 3.5 数据流

### 3.5.1 公开站点的构建与访问

```mermaid
flowchart LR
  R[("GitHub main<br/>content + config + src")] --> L["读取配置与模块内容"]
  L --> V["Schema 校验<br/>过滤 draft / trash"]
  V --> M["模块注册表<br/>路由 + 导航 + Search Record"]
  M --> A["Astro 静态渲染<br/>Shiki / TOC"]
  A --> P["/search-index.json 静态端点<br/>注册表聚合 Search Record"]
  A --> F["RSS / Sitemap / robots"]
  P --> D["dist 构建产物"]
  F --> D
  D --> G["GitHub Pages<br/>公开 HTTPS"]
  G --> B["访客浏览器"]
  B -.->|首次搜索时加载静态 JSON| P
```

访客只访问 Pages；无动态后端。搜索在浏览器加载静态索引并本地计算；未发布内容在构建阶段消失，因此不会进入索引。

**阶段五实现修订：** 搜索没有采用第二阶段优先验证的 Pagefind，而是使用 **MiniSearch + `/search-index.json` 静态端点**。原因是本项目更看重“模块注册表直接贡献结构化条目（包括没有独立页面的友链和导航）”以及可测试的中文分词；Pagefind 以 HTML 页面为索引单位，为这些条目需要额外的虚拟页面适配。实现中为连续汉字建立单字和二元组；查询先按 AND 求全部词项，没有结果时再退回 OR 提高召回。该选择保留了“静态索引、实时搜索、类型筛选、高亮、草稿不泄漏”的全部公开行为契约；规模变大后需评估索引分片，而不是改变后端职责。

**阶段八实现修订：** RSS 使用官方 `@astrojs/rss@4.0.20`，在 `src/pages/rss.xml.ts` 中只读取已发布文章；Sitemap 没有使用 `@astrojs/sitemap` 的 index 分片默认形态，而是用受测的 `src/pages/sitemap.xml.ts` + `renderSitemapXml` 生成单个 `/sitemap.xml`，显式带上 base、只列出公开核心页/已发布文章/有详情项目并给出文章 lastmod。这样测试和 robots 指向同一个确定地址，也避免把搜索合成页/无详情项目/草稿带进索引；`robots.txt` 由端点按 config 生成。页面 SEO 统一由 `BaseLayout` 输出 canonical、OG/Twitter 图片、文章元数据、RSS/Sitemap 发现链接与 JSON-LD；详情页的 WebSite 之外还有 BlogPosting/CreativeWork 与 BreadcrumbList。默认社交卡片为 1200×630 PNG；当前示例文章的 SVG 封面不作为社交图，回退到默认 PNG。Giscus 前端只在 `enabled` 且 repoId/categoryId 等完整时显示，且必须点击才注入第三方脚本。

### 3.5.2 管理读/写

1. 管理员打开 Worker 源的 `/admin/`，浏览器只持有 HttpOnly 会话 Cookie；管理 UI 从 `/api/...` 读取当前仓库内容和会话状态。
2. 所有 `/api/*` 除健康检查外先验证会话、GitHub 用户 ID allowlist 和所需权限，再执行业务校验。
3. 草稿自动保存优先保存在浏览器本地（IndexedDB/本地存储），避免每次键入都产生提交；只有用户显式保存/发布并再次确认时才写仓库。敏感草稿的公开仓库风险已在 D1 说明。
4. 编辑器预览用与服务端相同的 Markdown 规则，但预览不替代服务端校验。
5. 页面数据读取可缓存短时间；写后自己的读用新 commit SHA 校验，避免把旧缓存当最新。缓存失效不承担一致性裁决，Git 头是事实。

## 3.6 OAuth、会话与服务端授权

```mermaid
sequenceDiagram
    participant A as 管理员浏览器
    participant W as Worker /auth
    participant D as Durable Object
    participant G as GitHub OAuth / API

    A->>W: GET /auth/login (同源)
    W->>W: 生成 state、PKCE verifier/challenge (S256)
    W->>D: 保存 state 哈希、加密 verifier、TTL≈10 分钟
    W-->>A: 302 到 GitHub authorize + state + code_challenge
    A->>G: 用户授权
    G-->>A: 302 /auth/callback?code=...&state=...
    A->>W: GET /auth/callback
    W->>D: 原子消费 state；一次性使用
    W->>G: 服务端 POST access_token<br/>code + client_secret + code_verifier
    G-->>W: access_token、expires_in（不保存 refresh_token）
    W->>G: GET /user（或适用的用户 API）
    G-->>W: 不可变 GitHub 数字 ID、登录名
    W->>W: 数字 ID 是否在服务端 allowlist
    W->>D: 写入加密 Token 会话 + 随机会话哈希
    W-->>A: Set-Cookie 会话 ID；HttpOnly; Secure; SameSite=Lax/Strict<br/>302 /admin/
    A->>W: /api/* 同源请求 + Cookie
    W->>D: 查会话哈希与到期时间；过期即重新登录
    W->>W: 每次重验 allowlist 与权限
```

**实现要求：**

- OAuth Client Secret、App 凭据、会话加密密钥只存在 Worker Secret；不在 Git、不发送给浏览器、不写日志。
- `state` 与 `code_verifier` 保存在 DO，带 TTL、绑定浏览器的一次性 Cookie，回调原子消费一次。PKCE 使用 S256。OAuth code 10 分钟过期是 GitHub 的平台行为，我们仍立即交换并一次性使用。
- GitHub App 用户令牌默认约 8 小时；阶段六/七**不保存 refresh token**，会话到期时间取 `SESSION_TTL_SECONDS` 与令牌 `expires_in` 的较小值，到期后重新登录。发生会话过期/解密失败时删除服务端会话并清 Cookie，不自动无限重试。GitHub 返回 401/403 时的 API 错误会展示给管理员；当前版本不主动探测或刷新权限。
- Cookie 只放随机不透明会话 ID（32 字节随机值的 base64url），服务端仅保存 `session:` 前缀的 SHA-256 哈希；设置 `HttpOnly; SameSite=Lax; Path=/`，生产默认 `Secure`（本地 HTTP 验证显式设为 false）。没有使用 `__Host-` 前缀。Access Token 在 DO 中 AES-256-GCM 加密保存，不出现在 Cookie、localStorage、URL、前端状态或日志中。
- 会话在 DO 中强一致；退出登录 POST 删除当前服务端会话并清 Cookie，因此重放旧 Cookie 会在 `/api/me` 等入口被拒绝。**退出不调用 GitHub 撤销接口**：上游 GitHub 授权/访问令牌仍可能有效到期，重新登录仍可能不弹授权。若浏览器带着旧会话重新登录会删除旧会话；除此之外没有并发会话数量上限，只有统一的到期时间。
- allowlist 用 GitHub 数字 ID 而非可变登录名，每次认证和登录回调都重验；真正的仓库写权限仍由 GitHub API 使用短期令牌校验。没有额外的 GitHub 用户权限查询/缓存。
- 写接口做 Origin 校验和 CSRF 令牌（SameSite 只是纵深防御，不是唯一防线）；CORS 精确允许同源/未来明确来源，绝不允许 `*` 带凭据。
- 认证失败使用统一少量错误码，避免暴露敏感区别；登录/回调/写入/上传分别限流。

### 3.6.1 Durable Object 的存储边界

单个 `ADMIN_STATE` 命名空间使用 SQLite 后端，按管理员隔离/串行处理。表中只保存：

| 数据 | TTL/清理 | 是否必须可重建 |
| --- | --- | --- |
| OAuth state hash、浏览器 nonce hash、PKCE verifier、redirect_uri | 约 10 分钟，一次性消费；失败也消费 | 是；过期即重新登录 |
| Session（会话哈希、用户 ID、登录名、头像、加密 Access Token、到期时间、CSRF token） | 短期可配置，退出/失效即删 | 是；重新授权即可 |
| Idempotency key → 操作结果/进行中状态 | 成功的记录约 24 小时后清理；90 秒无更新的 pending 允许查 commit trailer 后恢复 | 是；超期重复提交仍需业务层检查 |
| Rate limit 计数桶 | 按窗口过期 | 是 |
| Audit outbox（待写 Git 的审计事件） | 确认写入后删除 | 是；尽量重试，不将丢失伪装成已审计 |

禁止把唯一文章/配置/长期审计只写进 DO；“唯一持久化 GitHub”仍成立。

## 3.7 GitHub API 提交与发布

```mermaid
sequenceDiagram
    participant A as 管理员浏览器
    participant W as Worker API
    participant D as Durable Object
    participant G as GitHub REST / Git DB
    participant R as Actions / Pages

    A->>W: POST /api/operations (Idempotency-Key)
    W->>W: 会话 + allowlist + Schema + 路径 + 图片校验
    W->>D: 原子登记操作，防重复提交
    W->>G: GET ref/commit/tree (main)
    G-->>W: base commit sha、tree、当前文件
    W->>G: POST /git/blobs ×N
    W->>G: POST /git/trees (base_tree + 新增/修改/删除)
    W->>G: POST /git/commits (parent = 观测到的 base)
    W->>G: PATCH /git/refs/heads/main (force=false)
    alt 引用仍指向 base，成功
      G-->>W: 新 ref；一个 commit 包含全部改动
      W->>D: 记录 commitSha / 成功
      W->>G: 写入审计分支事件（重试 outbox）
      W-->>A: 已提交，附 commitSha；之后轮询构建状态
    else 非 fast-forward / baseHead 已过期
      G-->>W: ref 更新 409/422，或提交前读数发现 head 已移动
      W->>D: 记录失败；不自动 rebase
      W-->>A: 409 CONFLICT；保留编辑内容和本地草稿
    end
    A->>W: GET /api/operations/:id / build-status
    W->>G: 查询与该 commit 关联的 workflow/Pages 状态
    W-->>A: queued / building / success / failure / timeout
```

### 3.7.1 写入设计

- 使用 Git Data API 构造一个 commit 指向 main：每个变化文件一个 blob，写入一个以 `base_tree` 为基础的新 tree；删除用 `sha: null`；新增/修改用新模式；空目录不存在于 Git 的语义无需处理。文件夹由路径自动创建。
- Contents API 用于简单读取/查询即可；多文件发布不逐个 Contents API 更新，因为会产生多个提交且无跨文件原子性。
- 引用更新**永远不传 `force: true`**，并且阶段六/七采用更保守的规则：编辑器或校验返回的 `baseHead` 与当前 main 不相等就立即 409 CONFLICT，不自动合并、不自动在新 base 上 rebase。管理员重新加载后再次确认即可；本地表单与浏览器草稿不会因冲突丢失。
- GitHub 读取和对创建 Git 对象的安全 POST 最多尝试 3 次（网络错误/429/部分 5xx，短时间 `Retry-After` 才等待）；PATCH ref 更新不自动重试，避免在结果未知时重复写入。失败后同一 `Idempotency-Key` 可重试：Worker 先查最近提交的 `Onion-Operation: <id>` trailer，找到则复用原提交，不会再提交一次。
- 所有校验在创建 Git 对象前完成；失败不能留下指向半成品的分支。未引用的 blob/tree 可能暂时存在，但不是发布。
- 一次 Worker 调用最多 50 个子请求；取 ref/commit/tree、N 个 blob、tree、commit、ref 更新、审计/冲突处理都要占用。阶段六/七在准备操作时限制单次最多 32 个变化路径，超出会拒绝并要求分批；不会把多个 commit 宣称为一次原子发布。真实 Cloudflare 下的子请求/CPU 预算仍待实际部署测量。
- 提交信息由服务端按约定生成，管理员在确认前可改；最终写入前服务端再验证一次内容没有在确认后被改变。
- 响应不返回 Token；返回 commit SHA、操作 ID、状态等。前端轮询有最大时长/退避，不在一个请求里等待完整部署。构建失败要展示失败状态；即使构建失败，Git 内容已经写入的事实要据实说明，由管理员决定修复或回滚。

### 3.7.2 错误与重试合同

API 统一返回：

```json
{
  "ok": false,
  "error": {
    "code": "CONFLICT",
    "message": "main 上同一路径已被更新，请保存当前编辑内容后重新加载。",
    "retryable": false,
    "requestId": "op_...",
    "details": ["content/posts/example.md"]
  }
}
```

可能码：`AUTH_REQUIRED` (401)、`FORBIDDEN` (403)、`VALIDATION_FAILED` (422)、`CONFLICT` (409)、`RATE_LIMITED` (429)、`UPSTREAM_UNAVAILABLE` (502/503)、`INTERNAL` (500)。`details` 只含无秘密的可公开信息。UI 据 `retryable` 决定显示“重试”还是“重新加载/合并/保存草稿”。

## 3.8 后台 API 资源轮廓

以下是阶段六/七已实现的实际接口（`backend/src/index.ts`）。除 `/api/health` 外，所有 `/api/*` 都要求会话和 allowlist；变更接口还要求同源 Origin 与 `X-CSRF-Token`。写操作还需要 UUID 形式的 `Idempotency-Key`。

| 资源 | 职责 | 典型路由 |
| --- | --- | --- |
| 认证/会话 | 登录、回调、当前用户与 CSRF、退出 | `GET /auth/login`, `GET /auth/callback`, `GET /api/me`, `POST /auth/logout`；公开的 `GET /api/health` 只返回服务名与是否已配置 |
| 内容读取 | 有审核分支时读取 `admin-pending`（否则 `main`）的配置、文章（含草稿）、项目、友链、导航、回收站与 head；响应可带 `pendingReview`（分支、PR 编号/链接）供后台渲染 | `GET /api/bootstrap` |
| 校验 | 基于当前审核工作区统一验证并返回提交信息/摘要/变化路径，不写仓库 | `POST /api/validate` |
| 发布/保存 | 一次原子提交写入审核工作区：没有 `admin-pending` 时创建分支，否则非强制 fast-forward 追加；随后创建/复用 PR。**不更新 `main`**。支持 `post.save`, `post.delete`, `project.save`, `project.delete`, `friends.save`, `navigation.save`, `config.save`, `trash.restore`, `trash.purge` | `POST /api/operations`（请求体 `{ operation, commitMessage? }`，`Idempotency-Key` 必填；重复键返回原结果；结果带 `pendingReview`） |
| 上传 | 接收 JSON base64（不是 multipart）、验证签名/大小，SVG 服务端允许列表清理后提交到审核工作区 `public/uploads/yyyy/mm/<hash>.<ext>`，并创建/复用 PR | `POST /api/uploads` |
| 媒体预览 | 鉴权读取审核工作区（否则 `main`）的 `public/images` 或 `public/uploads` 图片并代理给后台预览；合并前也能预览待审核图片。禁止路径穿越/未知扩展名 | `GET /api/media?path=/uploads/...` |
| 回收站 | 软删/恢复/永久删除都通过 operation；返回统一操作结果 | `POST /api/operations`（`trash.restore` / `trash.purge`） |
| 构建状态 | 按 commitSha 查询 GitHub Actions 运行；无工作流时如实返回 `no-workflow`。待审核分支的提交不会触发 Pages 构建，后台改为显示 PR 横幅 | `GET /api/build-status?commitSha=<sha>` |
| 审计 | 读取 `system-audit` 分支最近事件；不存在的分支返回空列表 | `GET /api/audit?limit=120` |

管理员界面由 Worker Static Assets 在 `/admin/` 提供（`admin/dist` 构建产物），采用与公开站相同的设计令牌，页面与 API 同源。未发布的页面代码可公开被下载也无妨，因为页面内没有秘密，授权完全在 Worker API。Worker 对所有 HTML 响应附加 CSP、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer` 等头部。

## 3.9 部署架构

```mermaid
flowchart TB
  subgraph Local["本地开发"]
    Dev["Astro dev / 浏览器测试"]
    Wrangler["Wrangler local / vitest（后续）"]
  end

  subgraph GHA["GitHub Actions（Pages workflow 已运行；失败回退待测）"]
    Build["Web 静态构建<br/>astro check + astro build"]
    Upload["upload-pages-artifact"]
    DeployPages["deploy-pages<br/>environment: github-pages"]
    WorkerCI["Worker 检查与部署<br/>手动/受保护 environment"]
    Build --> Upload --> DeployPages
  end

  Main[("GitHub main")] -->|push| Build
  DeployPages --> Pages["GitHub Pages 生产<br/>lswzx.github.io/onion-blog/"]
  WorkerCI --> ProdWorker["Cloudflare Worker 生产<br/>*.workers.dev/admin"]
  ProdWorker --> DO["Durable Object"]
  Owner["仓库所有者"] -->|手动审核合并 PR| Main
  ProdWorker -->|保存到 admin-pending + PR| GitHub["GitHub API<br/>onion-blog / admin-pending / system-audit"]
  ActionsRunner["（D3 备选）图片优化 workflow"] -.-> Main
```

- **本地：** 公开站使用 `pnpm dev`（`/onion-blog/` base）、`pnpm check`、`pnpm build`、`pnpm preview`、`pnpm test`；后台/Worker 使用 `pnpm build:admin`、`pnpm check:admin`、`pnpm check:backend`、`pnpm test:backend`、`pnpm --dir backend dev`。`pnpm test:phase6-7` 会自动构建后台、启动本机模拟 GitHub/OAuth 和 `wrangler dev --local`，以 Chrome 真实浏览器验收；不需要云端凭据，但需要先安装 Chrome 和 workerd 构建批准。
- **预览/生产静态：** 采用 GitHub Actions 自定义构建和 Pages artifact 部署；公开仓库标准 runner 免费，且自定义工作流不受“每小时 10 次构建”的软限制。构建成功后才 deploy；失败保留现有站点，具体行为阶段九验收。
- **Worker：** `backend/wrangler.jsonc` 的 Worker + Static Assets + SQLite Durable Object 已通过 Wrangler OAuth 部署到 Cloudflare：<https://onion-blog-admin.simonwang2009.workers.dev>。已上传 `SESSION_ENCRYPTION_KEY` secret、配置数字 ID allowlist，并创建/安装登录用 GitHub App `onion-blog-admin-lswzx`、上传 Client ID/Secret；`/api/health` 为 `oauthConfigured:true`，真实管理员 GitHub OAuth 登录、后台读取与 `system-audit` 首条审计写入已实测。**阶段十起 Worker 的内容保存/上传只写 `admin-pending` 分支并创建 PR，不更新 `main`；所有者在 GitHub 手动合并 PR 后才部署线上。** Workers Free 保持默认，未经批准不升 Paid、不启用按量付费产品。
- **域名：** 第一版用 `lswzx.github.io/onion-blog/` 和 `*.workers.dev`；自定义域仅作为后续可选步骤，不改代码中的根路径假设。将来如把 Pages 与 API 都用同一可注册域，能简化后台同源迁移，但当前 D4-B 不依赖它。
- **Secrets 清单（Worker）：** `GITHUB_APP_CLIENT_ID`、`GITHUB_APP_CLIENT_SECRET`、`SESSION_ENCRYPTION_KEY`（base64 编码的 32 字节 AES 密钥）均已上传为 Worker secrets。`ADMIN_GITHUB_IDS` 当前放在 `wrangler.jsonc` 的非敏感变量中（数字 ID 不是密钥）；其他变量包括 `GITHUB_REPOSITORY`、`GITHUB_BRANCH`、`AUDIT_BRANCH`、`GITHUB_OAUTH_BASE`、`GITHUB_API_BASE`、`SESSION_TTL_SECONDS`、`COOKIE_SECURE`。本地使用 `backend/.dev.vars`（已忽略），模板见 `.dev.vars.example`；凭据只在忽略文件、Worker secrets 与本机 Wrangler OAuth 存储中，不入库、不写日志。
- **GitHub App 权限：** 安装目标仅限本仓库；Contents: Read and write（写 `admin-pending` 审核分支、上传）；**Pull requests: Read and write**（创建/查找审核 PR）；Actions: Read（读取工作流状态）；Metadata 只读随附。不开 Workflows 写权限，Worker 路径校验拒绝 `.github/**`。所有者在 installation `197331024` 已接受新增的 Pull requests 权限。
- **费用：** 静态托管与公开仓 Actions 免费；Workers Free + DO Free 额度见阶段一/二报告，超限是报错/限流而不是自动扣费。KV 不用于关键会话。域名费用（若未来使用）不是当前支出。

## 3.10 安全与隐私要点

| 风险 | 控制 |
| --- | --- |
| OAuth CSRF、code 重放、登录 CSRF | state + PKCE S256、一次性/短 TTL、回调绑定、同源 Cookie、Origin 检查 |
| Token 泄漏到前端/日志/Git | Token 仅服务端加密存储；日志脱敏；不写 Authorization；页面/构建不接收敏感环境变量；secret scanning 后续阶段启用 |
| 会话固定/重放/退出不失效 | 登录轮换随机 SID、Hash 后存储、DO 强一致吊销、Cookie 生命周期控制、退出删除服务端会话 |
| 未授权写入 | allowlist 数字 GitHub ID；每次写重新校验会话+身份；GitHub 服务端权限再验证；前端隐藏不是控制。后台只写 `admin-pending` 并开 PR，`main` 只能由所有者在 GitHub 手动合并审核 PR 后改变 |
| CSRF/跨站读取 | 同源后台 + SameSite Lax/Strict + Origin/CSRF token；CORS 精确白名单；不开放通配凭据 |
| 路径穿越/覆盖敏感文件 | 统一路径规范化与允许前缀；拒绝 `..`、编码/斜杠绕过、`.git`、`.github/workflows`；白名单模块路径；项目/文章 ID 约束 |
| 恶意 Markdown/HTML XSS | 公开站 Markdown 的原始 HTML 节点在构建时剥离，代码高亮类受控；管理后台 Markdown 预览用 `marked` + DOMPurify 清理；后台 HTML 响应已配置 CSP，图片仅经同源鉴权代理预览 |
| SVG/文件上传攻击 | 真实文件头/基本结构检查；SVG 用 @xmldom 解析后按允许列表清理（移除脚本、事件属性、外部引用、style、foreignObject 等）；限制 5MB 和格式；GIF/动画 WebP 保留原字节以避免静态化；`/api/media` 响应带 `default-src 'none'; sandbox` CSP |
| 重复提交、盲目重试 | 幂等键+DO 短期结果；写后核查 commit；有限次退避；冲突不自动覆盖 |
| GitHub 限流/不可用 | 分类处理、退避、取消非必要请求；告知用户稍后重试，不滚动无限重试 |
| 公开仓库信息公开 | D1 明示：草稿、回收站、审计可公开；不存真正敏感信息；隐私说明如实描述；未来若需隐私改架构 |
| Giscus 第三方 | 懒加载、隐私说明、不过度读取；不在评论加载前主动请求第三方 |
| 供应链/依赖 | 锁定版本和 lockfile；只用成熟依赖；安全审计与更新在维护流程；不引入付费构建链 |

## 3.11 测试与验收切入点

| 层级 | 计划验证 |
| --- | --- |
| 单元 | 共享 Schema（合法/非法配置、Front Matter、项目/友链/导航）；路径校验；主题核心函数；Git path diff 冲突判断 |
| 集成 | Worker OAuth mock、会话 cookie 属性、未授权/过期、幂等重放、GitHub API 错误与重试；Git Data 提交载荷断言 |
| 构建/数据 | 构建成功；draft/trash 字节级不出现在 HTML、搜索索引、RSS、Sitemap；坏配置明确报错且不部署 |
| 浏览器 E2E | 主题三态与持久化、系统跟随、减少动态、键盘、窄屏无溢出、基础路由；阶段四已有子集 |
| 部署/安全 | 实际操作 Pages、Worker、OAuth；Token 泄漏检查、CSP/响应头、上传类型、GitHub 限流与冲突恢复（阶段九） |

阶段六/七已运行 `pnpm test:backend`（12 个图片/操作单测）与 `pnpm test:phase6-7`（31 个本机浏览器/Worker 集成检查，含审核分支、PR 创建、人工合并模拟、合并后清理，以及“旧基线是已合并 PR 的祖先且改动路径未漂移时安全接续”）；阶段八已运行 `pnpm test`（29 个单测）与 `pnpm test:phase8`（21 个构建/浏览器/懒加载检查）。真实线上已创建测试 PR #2（关闭未合并），所有者随后真实合并了 PR #3（admin-pending）；此后编辑器旧基线冲突的修复见阶段十报告。Workers Free CPU/内存与 GitHub 限流仍需真实实测；阶段四/五的自动化只声称覆盖各自基础能力，不能代替后续验收。

## 3.12 已知风险与后续入口

1. **D1 的隐私取舍已生效**：当前仓库公开，真实草稿会在仓库可见；不要把敏感数据写进去。README 与仓库描述已统一为公开。如需保密，先走 D1 迁移分析。
2. **D2 的 DO 例外只限安全运行态**：如果严格“唯一存储”被重新解释为连会话也不能存，需重新设计安全机制；不得偷偷落库。
3. **D3 的浏览器优化已有本机原型，但真实 Workers Free 限制未实测**：浏览器用 Canvas 将 JPG/PNG/静态 WebP 转成体积更小的 WebP（最大边 2400px，质量 0.82）；GIF/动画 WebP 保留原字节；SVG 由服务端清理。本机验收用约 1.7MB 的 PNG 生成约 27KB 的 WebP。5MB 原始文件、最坏 SVG、CPU 10ms/内存和真实 Workers Free 限制尚未在 Cloudflare 实测；若不合格，再走预定的 GitHub Actions 异步优化路线，不启用付费。
4. **搜索索引规模**：阶段五选用 MiniSearch 结构化索引并通过样例与中文/跨模块验收；当文章正文继续增长时，需要评估分片/延迟加载以控制首包体积。当前没有第三方搜索服务。
5. **真实个人资料和内容未提供**：目前所有昵称以外资料为明确占位；不得在阶段五/八编造经历、能力或项目。
6. **部署、OAuth、Giscus 与审核闸门状态**：GitHub Pages 与 Cloudflare Worker 已真实部署；Giscus App 已安装并与公开评论开关一起上线（匿名加载已实测）；Worker 登录用 GitHub App `onion-blog-admin-lswzx` 已创建/安装，OAuth、allowlist、Secrets 与后台读取均已实测。阶段十已启用 `admin-pending` 审核 PR 流程（真实测试 PR #2 只进审核分支，`main` 与 theme 配置未变；测试 PR 已关闭未合并）。所有者已通过 PR #1 把一次审计快照合并进 `main`，另三条配置提交已在 `main`。仍未实测：真实线上 PR 合并后的真实清理、真实文章/项目/图片合并上线、Pages 构建失败保留旧版本、Workers Free CPU/内存/子请求。阶段八的 RSS、Sitemap、robots、完整 SEO、隐私说明与 Giscus 启用路径已在本机及公开站验证。

阶段六/七/八已完成本机实现与验收；阶段九已完成 Pages/Worker 部署、登录用 GitHub App 创建/安装/Secrets、真实管理员 OAuth 登录与公开站线上验收；阶段十已完成管理后台人工审核闸门与真实审核 PR 创建验证。真实线上合并后的清理、内容/图片合并上线、Pages 失败回退与 Workers Free 资源极限仍留作后续验证缺口（见阶段九、十报告）。
