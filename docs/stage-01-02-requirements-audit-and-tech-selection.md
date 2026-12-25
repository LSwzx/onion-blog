# Onion Blog｜阶段一需求审计与阶段二技术选型报告

> **状态：分析与建议稿，等待项目所有者审核。**
>
> 本文件对应任务书的第一、二阶段。你本次明确要求同时完成 1、2 步，因此两阶段的报告一并交付；这不代表技术方案已被批准，也不代表进入第三阶段。应用代码尚未开始编写。
>
> - 审计日期：2026-12-24（Asia/Shanghai）
> - 审计基线：`LSwzx/onion-blog`，`main` 分支提交 `65e5b328cebcd9bbcb1268ce8a11fd425d34a2be`
> - 本地目录：`D:\dshprogram\onion-blog`（本次新建的仓库克隆）
> - 本次交付物：本 Markdown 文档。未修改应用代码，未创建前端工程，未提交或推送远端。
>
> **后续状态（2026-12-24）：** 项目所有者已授权执行方自行决策并继续。原 0.2 节的 D1–D8 已在[第三阶段系统架构设计](stage-03-system-architecture.md) 3.1 节记录为正式决议；本报告保留为当时的审计与选型依据。

---

## 0. 审核摘要

### 0.1 结论

1. 仓库目前是**空项目**：只有一个 `README.md` 和一个初始提交，没有代码、依赖、测试、工作流、Pages 站点或前端技术栈，适合按任务书从零开始，不存在需要保留或改造的既有实现。
2. 项目目标在技术上**可以整体实现**，但“全程免费 + GitHub 唯一持久化 + 草稿隐私 + 精确的服务端图片优化 + 前台内嵌后台 + 默认 `github.io`”这些条件**不能全部不加取舍地同时成立**。必须先由你确认下面八项。
3. 已发现的实质问题中，最需要先处理的是：**仓库实际是 public，但描述和 README 写着“私有仓库”**；公开仓库中的草稿即使不上站，也会被任何能访问仓库的人读取。另一个是 **GitHub Pages 上的站点和 Workers API 默认跨站，HttpOnly 会话 Cookie 在这种部署下不可靠**。
4. Cloudflare Workers Free 足以承担 OAuth 回调、会话校验、GitHub API 编排等以网络等待为主的工作；其 **10 ms/请求的 CPU 额度不适合默认为 5 MB 图片的压缩或重编码服务**。这是需要选择实现路线的约束，不是靠代码技巧可以掩盖的问题。

### 0.2 需要你决定的事项

| 编号 | 待决问题 | 可选路线 | 我的建议 |
| --- | --- | --- | --- |
| D1 | 草稿、管理数据和日志是否可以公开在 GitHub 仓库中？ | A. 公开单仓库，只保证“不上站”；B. 私有内容仓库 + 公开部署产物仓库；C. 加密后放公开仓库（不推荐） | 只要求“不上站”选 A；要求真正限制读取范围选 B |
| D2 | 是否允许 Cloudflare 保存少量运行态安全数据？ | A. 允许 DO(SQLite) 只存会话、临时 OAuth 状态、幂等键、限流计数；B. 绝对只有 GitHub | 推荐 A，否则“退出即失效、Token 只在服务端、GitHub 唯一存储”无法同时严格满足 |
| D3 | 5 MB 图片的“上传后服务端优化”如何落地？ | A. 浏览器预处理 + Worker 校验后提交；B. 免费 GitHub Actions 异步处理；C. Workers Paid；D. 缩减图片能力 | 若可接受优化在浏览器完成，选 A；若坚持字面上传后由服务端优化且不付费，B 最接近，但更复杂，需原型验证 |
| D4 | 管理后台和 API 的 Cookie 同站问题如何解决？ | A. 提前接入自定义域名（站点与 API 同属一个可注册域）；B. 后台页面与 API 同源，部署在 Worker 源；C. `SameSite=None` 跨站 Cookie（不推荐） | 已有或愿意先准备域名选 A；必须先用 `github.io` 则选 B |
| D5 | 用 GitHub App 还是传统 OAuth App？ | A. GitHub App 用户授权；B. OAuth App + PKCE + 短期令牌 | 推荐 A：权限可按单一仓库和 Contents 收窄，仍是 GitHub OAuth 2.0 流程 |
| D6 | “永久删除”和“不保留原图”是否只要求当前分支中不存在？ | A. 当前分支移除、历史保留；B. 要求彻底抹除 Git 历史 | 推荐 A；B 需要改写历史，影响审计和恢复，且不应承诺 GitHub 已彻底清除所有缓存 |
| D7 | 是否启用 Giscus，并接受其第三方数据处理？ | A. 启用一个公开评论仓库的 Discussions，懒加载并披露；B. 暂不启用评论 | 功能要求已包含 Giscus，建议 A，但必须启用 Discussions、安装 giscus App，并改写隐私说明 |
| D8 | 是否接受 GitHub Pages 项目站点位于子路径？ | A. 接受 `https://lswzx.github.io/onion-blog/`；B. 使用用户站点或自定义域名得到根路径 | 首版接受 A 最省事；此时 RSS 是 `/onion-blog/rss.xml`，不是根域 `/rss.xml` |

**以上均为待确认项。** 可以直接回复例如 `D1=B, D2=A, D3=A, D4=A, D5=A, D6=A, D7=A, D8=A`；对其中的取舍我也可以先补充分析，不会自行选定。

---

# 第一部分：项目初始化与需求审计

## 1.1 检查范围与方法

本次先读取本地工作区，确认没有同名项目后，才从 GitHub 克隆到新建目录 `onion-blog`；随后通过 GitHub API 和本地 Git 交叉核对。检查内容：仓库可见性、默认分支、提交、文件树、README、Pages 状态、Actions 工作流、Discussions、账户计划、依赖与构建配置。未安装任何前端依赖，未运行构建。原始仓库状态与克隆后的状态一致，仅新增本报告所在 `docs/` 目录。

## 1.2 仓库现状

| 检查项 | 结果 |
| --- | --- |
| 仓库 | `LSwzx/onion-blog`，不是 fork，未归档，无 License（公开仓库未声明许可证，后续是否添加由你决定） |
| 可见性 | **public**；描述为“个人技术博客与开发者作品集网站（私有仓库，开发中）” |
| 所有者计划 | `free`（GitHub Free 用户账户） |
| 默认分支与提交 | `main`；唯一提交 `65e5b328cebcd9bbcb1268ce8a11fd425d34a2be`，提交信息 `Initial commit`，作者显示为 `Dr_Onion`，提交时间 2026-12-22T13:26:39Z |
| 文件树 | 只有 `README.md`（仓库 API 报告 92 字节；本地检出 94 字节，差异来自换行/编码显示） |
| README 内容 | 标题 `# personal-blog`；正文“个人技术博客与开发者作品集网站（私有仓库，开发中）” |
| 代码与依赖 | 无源码、无 `package.json`、无锁文件、无依赖、无构建配置、无测试、无静态资源 |
| GitHub Pages | `has_pages: false`；Pages API 返回 404，尚未启用 |
| GitHub Actions | 工作流总数 0；环境总数 0 |
| 社区功能 | Issues 开启；Discussions **关闭**；Wiki 关闭 |
| 其他 | `allow_forking: true`，仓库无 Topics；本地克隆后 `HEAD == origin/main`，工作树干净 |

**一致性发现：**

- 仓库名是 `onion-blog`，README 标题是 `personal-blog`。
- 描述和 README 都称“私有仓库”，实际可见性是 public，且账户计划是 Free（不是 API 返回错误导致的误判；本地 `git clone` 也直接成功）。这不是单纯文案问题：它决定了草稿和管理数据是否对公众可读，见 D1。

**是否适合继续开发：** 适合。它是绿地项目，没有需要兼容的旧代码、旧数据或旧 UI；唯一需要处理的是 README 的命名/可见性描述，以及后续决定保留还是重写 README。现有内容不足以构成可运行项目，因此“继续开发”应理解为在同一仓库上开始新工程，而不是在现有应用上迭代。

## 1.3 需求逐域审计

| 领域 | 需求是否可实现 | 关键审计结论与后续验证点 |
| --- | --- | --- |
| 首页、视觉、主题、响应式、页脚 | 可行 | 适合静态生成 + 少量客户端脚本。主题在 HTML 绘制前读取已保存偏好，避免闪烁；`prefers-reduced-motion` 与关闭装饰动画必须实现。个人信息只能来自你提供或确认的配置，未提供的用明确占位；页脚不得编造服务器在线状态。 |
| 文章：列表/详情/Markdown/TOC/进度/阅读时间/代码复制/灯箱/锚点/上下一篇 | 可行 | Markdown 渲染全部在构建期完成，客户端只加阅读进度、复制、灯箱等小脚本。标题锚点、TOC 必须基于同一份渲染结果生成。中文阅读时间需要自定义口径（汉字与英文单词分别计），不能用只面向英文的默认值冒充准确值。上一篇/下一篇按发布时间排序。 |
| 文章：分类、标签、封面、草稿过滤 | 可行，依赖 D1 | `draft` 绝不能进入列表、详情构建产物、搜索索引、RSS、Sitemap。公开仓库中的草稿仍可能被读取，见 D1；这是“站内不可见”和“仓库内保密”的区别。 |
| 项目、友链、导航 | 可行 | 项目独立 JSON，友链和导航各自一个 JSON；均用 Schema 校验。排序字段冲突、重复 ID、失效 URL、缺图时的占位必须在写入前和构建前检查。Logo 加载失败占位要有无脚本兜底或错误事件处理。 |
| 首页名片内容与配置中心 | 可行 | 资料、社交链接、主题、SEO、页脚、评论等分文件；做静态配置就应保持“改配置不改组件”。配置错误时阻断提交与部署是明确的；真正“保留上一个有效版本”需要在第三阶段定义失败边界，并在第九阶段实测 Pages 在构建失败时是否仍保留上一次成功部署，不能预先宣称。 |
| 全站搜索 | 可行，需要验证 | 静态站可做本地搜索；中文分词、结果高亮、内容类型筛选和新增模块自动纳入都必须验收。搜索索引只能由公开内容构建；若索引构建扫描整站 HTML，应确认草稿页根本不存在于构建输出。Pagefind 对中文有专门支持，但朋友链接/导航等非独立页面记录的索引方式需要原型验证。 |
| 前台内嵌管理后台、Markdown 编辑器、草稿自动保存 | 可行，依赖 D2/D4/D5 | 页面本身可以静态生成，但权限必须在服务端。自动保存可先放浏览器本地，敏感编辑内容不应无意写入公开仓库；OAuth、会话、写操作见下文。编辑器小屏要能切换编辑/预览，预览必须禁止执行不可信 Markdown/HTML。 |
| 图片上传、5 MB 上限、真实内容检测、SVG 清理、自动优化 | **有条件，需 D3** | GitHub 单文件硬上限 100 MiB、50 MiB 起告警，5 MB 文件本身不是 GitHub 限制问题；难点是 Workers Free 的 CPU、SVG 同源 XSS 风险、GIF 保动画，以及 Git 历史保留旧版本。扩展名或 MIME 头不可信，必须检查文件签名/结构；SVG 应使用允许列表式清理，不能只删 `<script>` 字符串。 |
| 发布、批量提交、冲突保护、重复提交防护 | 可行 | 应走 Git Data API 原子构造多文件提交并更新分支；分支引用默认 fast-forward 校验（`force:false`）可以拒绝覆盖远端新提交。冲突时必须保留编辑内容并让用户处理，不能自动强制覆盖。一次 Worker 请求最多 50 个子请求（Free），单次大提交的文件数有上限，具体见 2.4。 |
| 回收站、恢复、永久删除 | 可行，依赖 D6 | 回收站需要明确软删除存放位置（如仓库内特殊路径）或仅靠历史重建。Git 历史不会因为从当前分支删除而消失；照片、草稿、配置、日志同样如此。 |
| 操作审计 | 可行但需 D2 配套 | 必须记时间、操作者、对象、类型、结果，且绝不记 Token、Client Secret、Cookie、密码。若全部写 GitHub，登录失败也会变成仓库写操作，可能被公网攻击放大；需要限流、聚合等约束。审计是否公开取决于 D1，存放在哪里取决于 D2。 |
| OAuth、allowlist、Cookie、服务端授权 | 可行，依赖 D2/D4/D5 | 不能在 GitHub Pages 上运行 OAuth 回调或保存 Secret。必须走 GitHub App 或 OAuth App 服务端流程；每次写操作重新校验会话和 allowlist。只有前端隐藏按钮不构成权限控制。 |
| SEO、Canonical、OG、JSON-LD、RSS、Sitemap、robots | 可行，依赖 D8 | 应生成独立标题/描述、Canonical、OG/Twitter 标签、文章 JSON-LD。RSS/Sitemap 由构建生成而不是手写；图片 alt 在编辑器中要求/提示。RSS 只能“下次抓取时不再包含已删除文章”，无法撤回读者已下载的旧条目，这是 RSS 协议/阅读器行为，不是实现缺陷。 |
| Giscus 评论、隐私说明 | 可行，依赖 D7 | Giscus 是第三方 iframe，需要公开仓库、Discussions、安装 giscus App；当前仓库 Discussions 关闭。访客登录 GitHub 后参与评论涉及第三方数据；隐私说明必须如实披露。建议评论区点击/接近后才加载，避免每次访问都请求第三方。 |
| 性能、无障碍、无统计 | 可行 | 静态优先、按需水合、图像响应式、Giscus 懒加载、搜索分片。第一版不接统计，仅预留接口；性能指标应在第九阶段实测，不能现在标记通过。 |
| 部署与免费方案 | 有条件可行 | 公开仓库 + GitHub Actions + Pages 免费；Cloudflare Workers Free 适合控制面；自定义域名本身可能有域名注册费用，Cloudflare DNS 免费。是否产生费用取决于 D1/D3/D4 的选择，不得自动升级付费计划。 |

## 1.4 平台限制与免费可行性核验

以下均为 **2026-12-24** 读取官方文档所得；额度可能变化，实施前应再次核对。来源编号见文末。

### GitHub Pages 与 GitHub Actions

- GitHub Pages 对 **GitHub Free 的公开仓库**可用；当前账户是 Free，因此如果改为私有仓库，Pages 不能直接按现有计划启用；私有仓库的 Pages 需要 GitHub Pro/Team/Enterprise（S1、S2）。另外，无论仓库是否私有，**Pages 站点本身都是公开互联网可访问的**（S3）。
- 配额：源仓库建议不超过 1 GB，发布站点不超过 1 GB；部署超过 10 分钟会超时；带宽是每月 100 GB 的软限制；使用分支发布时构建是每小时 10 次的软限制，**使用自定义 GitHub Actions 工作流不受这一条限制**；仍可能收到限流（S2）。
- 本项目不是 Jekyll 默认场景，且需要内容过滤、搜索索引、Feed 生成，因此官方推荐的自定义 Actions 发布方式更适合。部署用 `upload-pages-artifact` / `deploy-pages` 一类标准流程即可，细节留到架构/部署阶段确认（S3）。
- GitHub Actions 中，**公开仓库的标准 GitHub 托管 runner 使用免费**；私有仓库的用量从计划包含的额度中扣除，超出可能计费（S4）。这也是 D1 选 B 时必须重新核算的变量；若内容仓私有、部署仓公开，可以尽量减少私有仓工作流时间，但不能声称全部零成本而不核算。
- 当前仓库没有 Pages 站点，也没有任何工作流；GitHub Pages 也尚未生成地址。按仓库名，开启后的项目站点通常会是 `https://lswzx.github.io/onion-blog/` 这一路径（D8）。

### GitHub API 与身份认证

- 已认证用户的 REST 主限额为 **5,000 请求/小时**；未认证请求是每 IP 60/小时；还有独立的次级限流。超限要按 `retry-after` 或 `x-ratelimit-reset` 等待，并采用有上限的退避（S5）。本后台只有一名管理员，正常的 OAuth 和内容写入量很小，主要风险是循环重试、轮询过密和攻击流量。
- 单文件限制：超过 50 MiB 会警告但仍可推送，超过 100 MiB 会被 GitHub 阻止（S9）。5 MB 原图低于限制，但单文件可存不等于 Workers Free 能在 CPU 时间内完成编码和优化。
- Git 引用更新 API 的 `force` 默认 `false`，用于确保更新是 fast-forward，避免覆盖工作（S8）。内容 API 更新文件要求旧文件的 `sha`；但一次普通 Contents API 调用只操作一个文件，多个文件会形成多个提交，不能把“多次请求都成功”当作原子发布（S6）。
- OAuth：官方建议优先考虑 GitHub App 而非 OAuth App；GitHub App 使用细粒度权限和短期令牌（S12）。OAuth Web Flow 中 `state` 用于防 CSRF，`code_challenge`（S256）用于 PKCE，回调临时 code 10 分钟后过期（S10）。自 **2027-01-05** 起，GitHub.com 上新注册的 GitHub Apps 和 OAuth Apps 只支持会过期的用户访问令牌；访问令牌 8 小时过期，OAuth App 的 refresh token 在不使用时 6 个月过期，GitHub App 的 refresh token 固定 6 个月过期（S10、S11）。当前日期距生效日很近，方案不能假设新应用能永久拿到不过期 Token。
- GitHub App 用户访问令牌的权限是 **App 权限与用户本人权限的交集**，默认 8 小时过期，可刷新（S11）。它仍然走 GitHub 的 OAuth 2.0 用户授权流程，并没有改变“GitHub OAuth 登录”的产品含义。

### Cloudflare Workers 免费额度

- Workers Free：**100,000 请求/天**（UTC 零点重置）；**每次调用 10 ms CPU**；128 MB 内存；每个请求最多 **50 个子请求**；同时最多 6 个等待响应头的出站连接；环境变量每 Worker 64 个、每个 5 KB；Worker 未压缩大小 64 MiB；启动时间 1 秒（S13）。
- CPU 时间只计实际执行代码，网络 `fetch` 等等待时间通常不计入；但超过 CPU 限额时返回 **Error 1102（Worker exceeded resource limits）**，不能靠“网络等待不收费”来掩盖本地图片压缩的 CPU。HTTP 触发没有硬性的总时长限制，但 `waitUntil` 在响应后只可延长最多 30 秒，适合短后台收尾，不适合长时间轮询 Pages 构建（S13）。
- 每日请求超限时 Cloudflare 返回 **Error 1027**；路由可选择 fail open 或 fail closed（安全接口应选 fail closed）。免费计划不会自动变成付费；只有主动升级 Workers Paid 才会产生最低 **5 美元/月/账户**的订阅及超额费用（S14）。任何升级、付费组件、Resource 启用都必须先经你确认。
- Workers KV Free：读取 100,000/天、写入 1,000/天、删除 1,000/天、list 1,000/天，存储 1 GB；写操作是最终一致的，其他位置可能最多 60 秒或更久才看到更新（S14、S16）。用于“退出立即失效”的会话吊销不合适。
- Durable Objects（DO）在 Workers Free 可用，但只能用 SQLite 后端；免费额度为 100,000 请求/天、13,000 GB-s/天、行读取 5,000,000/天、行写入 100,000/天、存储总量 5 GB（S15、S29）。同一个 DO 对象内是强一致的，适合单管理员场景下的小型会话/幂等/限流状态；它的 SQLite 仍是“独立于 GitHub 的存储”，所以 D2 必须先获批，不能悄悄使用。
- Workers Logs 已采用独立的 Observability 计费规则，不能当作免费的、无限期的审计数据库。审计的权威存储仍应是 GitHub，运行日志只用于短期排障，并避免记录令牌、Cookie 等敏感值（S14）。

### Giscus

- Giscus 的评论依托 GitHub Discussions，要求评论仓库公开、已开启 Discussions、已安装 giscus App，并选择分类（S20）。当前仓库 `has_discussions=false`；若采用 D1 的私有内容仓方案，需要另外选定一个公开的评论仓库，不能让访客读取私有内容仓。
- 评论只会真正影响加载了 Giscus 的页面；但 iframe 会从 GitHub 加载资源，访客若已登录也可能携带其 GitHub 会话。隐私说明必须披露该第三方处理，不能写成“全站没有任何第三方 Cookie”。懒加载可以减少非评论场景的请求。

## 1.5 关键冲突、原因、影响与建议

### D1｜草稿隐私 vs 公开仓库 + GitHub Pages

**事实：** 当前仓库是 public；GitHub 没有“某个分支仅管理员可见”的公开仓库能力。草稿文件、提交历史、分支、回收站、管理配置只要进入仓库就公开可读，即使没有站内链接、没有进入构建，也不代表保密。公开仓库的网络镜像和 fork 还可能保留副本。

**可选方案：**

- **A. 单公开仓库，接受“草稿不上站但不保密”。** 构建时严格过滤 `status: published`；管理后台、回收站、日志也按公开数据对待。最简单、仍是全免费方案，适合草稿本来就准备公开或只关心访客看不到内容的场景。
- **B. 私有内容仓库 + 公开部署仓。** 草稿、配置和审计放私有仓；公开仓只接收过滤后的构建产物或发布分支。能实现真正的仓库级读取限制，但需要新建仓库、跨仓构建凭据、单独的评论公开仓；当前 GitHub Free 不能给私有仓开 Pages，私有仓 Actions 额度也要核算。这符合 README 的“私有仓库”意图，但复杂度更高。
- **C. 公开仓库里加密草稿。** 不推荐：密钥管理、构建时解密、历史不可撤回、元数据泄漏、后台冲突合并都会更复杂，容易形成“看起来私密”的假安全感。

**影响：** 若选 B，管理员后台使用的 GitHub App 只需安装到私有内容仓；公开产物仓不包含后台源码之外的秘密。若选 A，可以保留单仓库，但必须在隐私说明里如实说明“草稿和管理数据位于公开仓库”。

**建议：** 先确认你要的是“草稿不上网站”还是“别人不能读取草稿”。前者选 A；后者选 B。不要开始写入真实草稿后再决定，因为一旦进入 Git 历史就无法靠普通删除消除。

### D2｜GitHub 是唯一持久化来源 vs OAuth 会话、限流与幂等所需的运行态数据

**冲突点：**

- 要求同时包括：Token 只在服务端、安全 HttpOnly 会话 Cookie、退出后会话立即失效、服务端 allowlist、防重复提交、限流、Git 仓库是唯一持久化来源、不使用独立数据库。
- OAuth 的 `state`/PKCE verifier 需要跨重定向保存；会话 ID 需要服务端存储才能吊销；refresh token 若持久化会活得更久；幂等键和限流计数也必须有 TTL 存储。GitHub 仓库不适合每次请求都写：会产生海量提交、公开失败登录、最终一致/冲突成本高。

**可选方案：**

- **A. 只豁免运行态安全数据。** 允许一个 Cloudflare Durable Object（SQLite 后端）保存 TTL 很短的 OAuth 临时状态、服务端会话、refresh token（加密）、幂等键、限流计数。内容、配置、图片、审计权威副本仍全部在 GitHub；这些状态不承载唯一内容，丢了最多要求重新登录或重试，不会丢文章。仍需要网络/Cloudflare 绑定风险，且有免费额度上限。KV 因最终一致性和每日 1,000 次写入额度，不如 DO 适合会话吊销。
- **B. 字面上只允许 GitHub。** 可以试做“无服务端状态”的签名 Cookie 并把退出做成撤销 GitHub Token；代价是很难同时满足 Token 只在服务端、退出立即失效、限流与幂等，而且每次写操作重验 GitHub Token 仍受 5,000/小时等限制。若你坚持这一条，需要在安全要求上明确取舍，而不是宣称全部满足。

**审计记录需要一并明确：** 需求要求记录登录成功和失败、文章/项目/友链/导航/配置/永久删除以及 GitHub API 提交的结果。若全部进 Git，建议后续架构研究“写入不触发 Pages 部署的审计分支/文件”；但未认证的失败登录可能被攻击者制造大量提交，必须用 DO 限流并在持久化前做去重/聚合，日志不能包含 Token、Cookie、IP 等不必要信息。若不允许这些运行态防护，登录失败日志与防刷无法同时可靠。

**建议：** 采用 A，但请你在审核中明确：**“唯一持久化来源”限制的是内容、配置、图片和审计，不禁止 Cloudflare 保存可重建的安全运行态。** 若不同意，我将先给出修改后的安全需求对照，而不会偷偷启用 DO/KV 或独立数据库。

### D3｜5 MB 图片优化 vs Workers Free 的 10 ms CPU

**事实：** Workers Free 每次调用 10 ms CPU、128 MB 内存；图片解码、缩放、重编码、GIF 动画处理或通用 SVG DOM 清理通常远超其合理预算，而且失败表现为 Error 1102。浏览器图像处理不能替代安全校验；又因为 Git 历史保留旧文件，上传原图后即使删除，原图也可能永久留在仓库历史中。

**可选方案：**

- **A. 浏览器先优化，Worker 负责服务端校验和提交。** 浏览器用 Canvas/WebAssembly 等方式缩放、压缩，Worker 检查真实文件头/结构、尺寸和路径，SVG 用允许列表做服务端清理，再提交优化结果。原图只留在浏览器内存直到成功，失败可重试/下载，不进入 Git。优点：不需要服务器解码大图，免费额度友好；缺点：改变了“上传后由服务端压缩”的字面流程，压缩质量取决于客户端，且 Worker 能否在 10 ms 内完成 5 MB 编码上传、SVG 清理必须实测，不适合未经原型验证就承诺。
- **B. 免费 GitHub Actions 异步服务端处理。** Worker 接收原图并写入非发布暂存位置/分支，Actions runner 用 Sharp 等做服务端优化和 SVG 清理，再写入正式内容；公开仓库的标准 runner 免费。更符合服务端优化语义，但一次上传变成异步流程，构建状态、重试、并发和安全要额外设计。还有一个关键限制：用工作流自带的 `GITHUB_TOKEN` 推送的提交不会触发新的 GitHub Pages 构建（S3），最终发布需要使用受控的 GitHub App 凭据或显式重新部署。原图仍会进入暂存分支的 Git 对象历史，“不保留原图”至多能保证不在当前正式分支/线网站点中。
- **C. Workers Paid。** 付费后 CPU 默认 30 秒/请求、可配置到 5 分钟；需评估 WASM 图像库、128 MB 内存上限及超额费用，最低 5 美元/月，还可能产生用量费用。不是默认选项，开启前必须经你批准并设置花费上限。
- **D. 缩小范围。** 例如 v1 只允许浏览器压缩、SVG 仅受控生成或暂不支持自动优化；这修改已确定需求，不能由我单方面决定。也可以把某些优化放到 GitHub Actions、少量图片手动处理，但需明确验收标准。

**建议：** 在“必须零费用”前提下，首选 A，前提是你能接受“上传前客户端优化 + 服务端安全校验/提交”。若你坚持“上传后服务端优化且不改变字面要求”，先选 B 做小范围原型（真实 5 MB JPG、PNG、WebP、动图 GIF、恶意 SVG）再决定；不要直接用 Workers Free 接图片重编码。无论哪条路线，都应设置格式/尺寸上限、异常不写仓库、成功前不丢原图。

### D4｜GitHub Pages 前台 + Workers API vs HttpOnly 会话 Cookie

**原因：** 默认的 `https://lswzx.github.io/onion-blog/` 和 `*.workers.dev` 属于不同站点。前端 `fetch` 到 Worker 时，即使加 `credentials: include` 并配置 CORS，`SameSite=Strict/Lax` 的 Cookie 不会作为跨站请求发送；设成 `SameSite=None; Secure` 又依赖第三方 Cookie，现代浏览器的隐私策略可能阻止，不能作为可靠方案。把 Token 放 `Authorization` 头交给前端脚本同样违反“Token 不暴露浏览器”和 HttpOnly 会话要求。

**可选方案：**

- **A. 提前使用自定义域名。** 例如博客 `www.example.com`（仍由 GitHub Pages 托管）、API `api.example.com`（Worker）；二者同属一个可注册域，算同站但仍是跨源。API 设置仅对 `api.example.com` 有效的 HttpOnly、Secure、SameSite=Lax/Strict Cookie；CORS 精确允许博客源并允许凭据。OAuth 回调在 API 域名。域名注册可能有费用，Cloudflare DNS 记录、HTTPS 证书和 Pages 自定义域名需在第九阶段验证；这会把“后续再接域名”变成首版上线前置条件。
- **B. 后台页面与 API 同源，部署在 Worker 源。** 公开博客继续在 GitHub Pages；管理入口跳到 `admin`/Worker 源上，由 Worker Static Assets 提供管理界面并调用同源 API，Cookie 是一方 Cookie。需要你接受“后台不是嵌在 GitHub Pages 页面里的同源 SPA”这一交付形态调整（可以在前台保留入口链接，但后台实际源是 Worker）。不依赖自定义域名。
- **C. 继续 `github.io` + `workers.dev` 并使用 `SameSite=None`。** 不推荐：超出常见的 Cookie 阻断后无法保证后台稳定，不应作为验收通过的标准方案。

**建议：** 若能尽早确定自有域名并完成 DNS，选 A；否则选 B，先保证安全会话可靠，再考虑未来合并到自定义域名。无论 A/B，写接口都要同时做 Origin/CSRF 校验，CORS 不能使用 `*`，Cookie 中只放不透明的随机会话标识，不放 GitHub Token。

### D5｜GitHub App vs OAuth App：权限与令牌生命周期

- **OAuth App** 实现简单，但权限是粗粒度 scope；写仓库通常需要 `repo`（私有）或至少 `public_repo`（公开）等，会覆盖该用户可访问的比本博客更多的仓库。新注册应用的短期令牌要求即将生效，不能再依赖永久 Token。
- **GitHub App 用户授权** 仍是 GitHub OAuth 2.0 Web Flow，但权限是 App 的细粒度权限（如仅对目标仓库的 Contents 读写、按需 Actions 只读）与用户权限的交集；用户访问令牌 8 小时过期、refresh token 6 个月。安装到具体仓库后爆炸半径更小。设置步骤更多，回调 URL、App 私有凭据、安装流程都要记录在部署文档中。

**建议：** 采用 GitHub App 用户授权（S11、S12），在服务端按不可变的 GitHub 数字用户 ID 做 allowlist，不以可改名的 login 作为唯一身份依据；任何写请求重新检查会话、allowlist、目标仓库和权限。限制可写路径（例如只允许内容/配置/图片路径，明确拒绝 `.github/workflows` 改写入），不把 `repo` 级宽权限交给浏览器或第三方。若你更看重最少配置，可改选 OAuth App，但必须加 PKCE、state、短期令牌和 refresh 轮换。

### D6｜回收站、永久删除、不保留原图 vs Git 历史

Git 删除是新增一个“删除文件”的提交；之前的对象仍可由历史、reflog、fork 或缓存访问。“永久删除”若要求彻底不可恢复，就要重写公开分支历史、强推并使旧提交失效；这会破坏审计链、使其他克隆分叉，也无法控制 GitHub 内部备份或第三方镜像，不能作为承诺。同理，“优化后不保留原图”只能定义为当前发布分支/站点中不存在原图；一旦原图曾提交到仓库，历史里可能仍有。

**建议：** 把“永久删除”定义为：从当前默认分支移除，站点/搜索/RSS/Sitemap 不再生成它，回收站不再可恢复，但 Git 历史保留审计副本；删除前明确警告可能仍能从历史恢复。若你要求真正保密或不可恢复，优先用 D1 的私有内容仓方案，并在隐私说明中避免绝对化表述。回收站存放位置和保留期限可在第三阶段定，但不能绕过这个事实。

### D7｜当前仓库的 Giscus 前提与隐私口径

Giscus 还没配置：Discussions 关闭、giscus App 未安装、仓库没有 Discussions 分类。需要你同意开启并确定评论仓库。如果 D1 选 B，公开内容仓可以承载 Discussions，但它不应暴露私有内容仓的草稿。启用后若访客选择登录评论区，GitHub 会处理其账户信息；隐私说明应写明服务提供方、触发场景、数据类别和可选的懒加载策略，不能宣称“完全没有任何第三方 Cookie”。第一版不接访问统计仍需遵守这一披露。

### D8｜免费项目站点的路径与根级 URL 预期

GitHub Pages 用户站是 `https://<user>.github.io/`，项目站是 `https://<user>.github.io/<repo>/`。当前仓库名是 `onion-blog`，所以开启 Pages 后默认在子路径；根相对写法 `/rss.xml`、`/admin` 会指向用户站根域而失效。需要：

- **A.** 接受子路径，所有内部链接/构建 `base` 正确配置，RSS 实际在 `/onion-blog/rss.xml`，部署后以实际地址为准；或
- **B.** 通过用户站点仓（`LSwzx.github.io`）或自定义域名把站点放在根路径，代价是仓库组织/域名变化。

这是产品预期与部署形态的取舍；无论哪种，Canonical、Sitemap、RSS、OG 链接都使用最终完整地址，不写死本地路径。

## 1.6 第一阶段结论

项目技术目标整体可行，当前仓库适合作为新项目起点；但下面的前置决策未确定前，不进入编码：

1. **D1** 公开草稿/日志是否可接受，或采用私有内容仓 + 公开部署仓；
2. **D2** 是否豁免 Cloudflare DO 保存短生命周期安全运行态，及审计存放方式；
3. **D3** 图片优化由浏览器还是服务端 Actions/付费 Worker 执行；
4. **D4** 是否提前引入自定义域名，或接受后台部署在 Worker 源；
5. **D5** GitHub App（推荐）或 OAuth App；
6. **D6** “永久删除/不保留原图”的历史语义；
7. **D7** 启用 Giscus 的公开评论仓和隐私说明；
8. **D8** 首版是否接受 `/onion-blog/` 子路径。

我没有修改任何应用代码，也没有替你做上述取舍。

---

# 第二部分：技术选型与可行性分析

> 下面是研究结论和推荐，不是已锁定方案。每项技术的选择、版本锁定、引入依赖都要在你确认本报告并批准技术选型后进行。

## 2.1 评估标准

优先顺序：可静态部署到 GitHub Pages、免费且免费额度可解释、安全边界清晰、模块化但不过度设计、内容与 UI/配置与逻辑分离、依赖少且长期可维护、性能与可访问性可验证。任何可能产生费用的选项均不作为默认，若需要会先单独列出。

## 2.2 前端技术比较

### 2.2.1 前端框架

| 候选 | 主要作用 | 优点 | 缺点 | 免费情况与维护成本 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Astro（推荐）** | 静态站点生成、内容页面和局部交互 | 默认输出静态 HTML、零客户端 JS；内容集合 + Markdown 集成好；图片、语法高亮、RSS 等官方能力完整；可用岛架构只水合登录后的编辑器/搜索等交互 | 不是完整 React 应用框架；管理员岛屿仍需维护一个交互框架；不同页面心智模型要比纯 SPA 多学一点 | 开源免费；中低维护成本。审计日 npm 最新 `astro@7.5.3`，要求 Node `>=22.23.4`（S26）；实施时再锁定具体版本 | **最适合**内容型博客 + 静态托管 + 局部后台交互 |
| Next.js（静态导出） | React 全栈框架的静态导出模式 | React 生态成熟；若全站都用 React 可共享组件 | 对纯静态站点更重；`output: export` 下服务端图片优化等能力受限制，需要自定义 loader/导出策略；App Router 概念和升级迁移成本较高 | 开源免费；中高维护成本 | 适合复杂应用，本项目不需要其服务端能力，性价比低于 Astro |
| VitePress | Vue 驱动的静态文档站 | 构建快、Markdown 与本地搜索开箱即用、Vue 生态 | 为技术文档/文档站设计，博客列表、分类、标签、RSS、项目作品集需较多定制；主题布局调整不如自建自由 | 开源免费；低到中维护，但定制越多越接近自维护框架 | 文档站很合适；作为个人博客主站不够贴合 |
| Vite + React/Vue SPA | 客户端单页应用 | 交互开发直接，生态大；适合后台编辑器 | 需要自己补 SSG/预渲染、路由、SEO、RSS、Sitemap、图片响应式；空 HTML 首屏和 SEO 风险更大；维护工作转移给自己 | 开源免费；构建工具维护低，但整体自研维护高 | 不推荐作为公开博客主体；可作为纯后台岛屿内部实现 |
| Hugo / Eleventy | 传统静态站点生成器 | 构建极快；模板稳定；静态能力成熟 | 模板语言/生态与前端 TypeScript 分开；管理后台仍需另写交互；模块注册和类型共享需要额外适配 | 开源免费；低到中维护 | 可用，但综合内容类型和后台一体化，Astro 更顺 |

**结论：** 推荐 Astro 作为主站构建框架；公开页面尽量是静态 HTML，只有主题切换、搜索、灯箱/复制、阅读进度和后台相关组件使用少量 TypeScript/岛。管理员编辑器是较重的交互界面，推荐用 React 岛（或只对后台采用同一种组件框架），但该依赖不应进入公开文章页的首屏脚本。具体交互框架在批准技术选型后再定，不能为了“全站一个框架”把公共页面改成重型 SPA。

### 2.2.2 构建工具与包管理

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Vite + pnpm（推荐）** | 开发服务器、生产打包、依赖管理 | Astro 本身构建在 Vite 上；开发热更新快；生态成熟；pnpm 严格、安装快，锁文件可复现 | 需要统一 Node/pnpm 版本；GitHub Actions 要装依赖缓存；Vite 底层配置仍要了解 | 开源免费；低维护 | 最合适。用当前活跃 LTS 的 Node（需满足 Astro 要求），提交锁文件和版本声明 |
| webpack | 通用打包器 | 成熟、插件多、兼容老项目 | 配置复杂、开发反馈通常慢；对内容型静态站没有额外收益 | 开源免费；中高维护 | 不选 |
| 仅用 esbuild/Rollup | 底层打包能力 | 快、可控 | 路由、HTML、静态资源、开发体验都需要自己拼装；维护成本高 | 开源免费；高维护 | 不选 |

**结论：** 用 Astro 自带的 Vite 工具链即可，不另起一套打包器。pnpm 负责依赖；CI 与本地固定相同 Node/pnpm 大版本。

### 2.2.3 UI 组件方案

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **自建语义化组件 + 少量 headless primitives（推荐）** | 页面布局、卡片、列表、表单、对话框 | 视觉完全可控；公共页面客户端 JS 小；无头库只解决可访问交互，不把品牌视觉锁死 | 自建组件需要自己保证 focus、ARIA、键盘和移动端；团队只有一人时容易漏细节 | 开源免费；中等实现成本、低运行成本 | 适合个人风格强的博客；复杂 dialog/dropdown 可考虑 Radix 类无头组件，不整站套组件库 |
| 完整 UI 套件（Ant Design、MUI 等） | 提供大量成品组件 | 快、表单和表格齐全、文档多 | 视觉趋同，覆盖主题成本高；包体和样式体积可能大；容易让博客看起来像通用后台模板 | 开源免费；前期快、定制与升级成本中高 | 不用于公开站点；后台如需临时辅助可以评估，但不应默认引入 |
| shadcn/ui 一类可拷贝组件 | 组件源码放入项目并定制 | 可访问性与样式起点好，可完全改 | 往往绑定 Tailwind/React 生态；组件代码归自己维护，升级不是自动的 | 开源免费；可控但有一定维护成本 | 如果后台选 React + Tailwind 可考虑；与推荐的 scoped CSS 风格需二选一，不混搭两套体系 |

### 2.2.4 CSS 方案

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **CSS 自定义属性（设计令牌）+ Astro 作用域样式/CSS Modules（推荐）** | 主题、排版、布局、组件样式 | 零运行时；深/浅主题可用令牌独立设计；无全局冲突；没有额外工具链 | 需要建立命名和令牌纪律；复用靠组件/变量；写响应式较手工 | 原生免费；低依赖、长期维护稳定 | 最匹配“深色为主、浅色独立设计、克制薄荷绿、少而精”的定制视觉 |
| Tailwind CSS | 原子类样式系统 | 开发快、约束一致、响应式方便；社区大 | 标记较长；需要配置设计令牌；容易出现“满屏类名”；展示型设计仍要大量定制 | 开源免费；中低维护 | 可行但非首选。若选它，需用令牌与组件层约束，禁止直接套通用主题 |
| CSS-in-JS（运行时） | JS 内写样式 | 组件局部化、动态主题方便 | 运行时/水合开销，SSR 场景需额外处理；和 Astro 静态零 JS 目标不一致 | 依赖免费；维护成本中高 | 不推荐 |
| Sass/PostCSS 大量插件 | CSS 预处理/后处理 | 变量、嵌套、兼容性转换 | 原生 CSS 变量已足够；预处理增加构建依赖；现代浏览器兼容已好 | 免费；额外维护 | 仅在确有需要时局部引入，不默认使用 |

**结论：** 使用统一设计令牌和分层 CSS（reset → tokens → base → layout → components → utilities → motion），深色/浅色各有一套有意的语义色与对比度，不做简单颜色反转。允许少量工具类，但避免 Tailwind 与本方案两套并行。

### 2.2.5 Markdown 渲染、内容建模与代码高亮

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Astro 内容集合 + Zod + remark/rehype（推荐）** | Front Matter Schema、正文 AST 转换、HTML 生成 | 类型化检查；构建时渲染；可与 TOC/锚点/图片插件统一；校验失败在构建期暴露 | 插件链要固定且测试；原始 HTML 若放行会有 XSS 面；预览和构建的渲染一致性需维护 | 开源免费；低到中维护，生态成熟 | 最贴合文章/项目内容与“配置先校验” |
| markdown-it 自组装 | Markdown → HTML | 轻量、可预测、同步 API 简单 | 需要自己接入校验、资源路径、TOC、构建集成；后台预览/主站两套配置容易漂移 | 开源免费；中维护 | 可做编辑器预览引擎，但不应与主构建各用一套规则 |
| MDX | Markdown 中直接写 JSX/组件 | 表达力强，可在文中嵌组件 | 内容与组件强耦合，可执行代码面更大，安全与构建复杂度提高；v1 不需要 | 开源免费；中高维护 | 不选。v1 用 Markdown，必要时用受限组件语法/短代码，且默认禁用原始 HTML |

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Shiki（Astro 内置，推荐）** | 代码块语法高亮 | 构建期输出静态高亮 HTML；颜色准确；不向浏览器发送完整高亮运行时；支持自定义主题变量 | 输出标记较大；需在构建时做代码体积/样式策略；双主题用 CSS 变量 | 开源免费；低维护 | 最适合静态博客。代码复制按钮只用很小的客户端脚本 |
| PrismJS / highlight.js | 客户端或构建期高亮 | 轻、语言包多、老牌 | 运行时高亮会增加 JS/CSS 或造成主题闪烁；构建期集成不如 Astro 直接 | 开源免费；低维护 | 可行但不优先 |

**结论：** 使用 Astro 内容集合 + Zod 定义文章、项目、友链、导航及各类配置 Schema；正文统一走 remark/rehype 管线，构建时生成 TOC 与标题 ID 锚点。`rehype-sanitize` 类白名单防线和禁用原始 HTML 的策略必须一起设计，不能只信“管理员写的内容”。代码使用 Shiki 在构建期高亮，复制按钮/阅读进度/灯箱都是独立的小型客户端增强。

### 2.2.6 图片处理

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Sharp / Astro 图像能力（构建期，推荐）** | 生成多尺寸 AVIF/WebP 衍生图、压缩、保留动图/元数据策略 | Node 端成熟，速度快，Astro 可直接集成；GitHub Actions 构建环境适合批量处理 | 原生依赖需匹配 Node/平台，Cloudflare Workers 运行时不能直接拿 Node 原生二进制；SVG/GIF 仍需专门安全与动画策略；产物增加仓库/构建时间 | 开源免费；低维护、需固定版本 | 最适合构建期响应式图；不等同于上传时的 5 MB 服务端优化 |
| 浏览器 Canvas/WebAssembly 预处理（上传候选） | 在用户机器上缩放、重编码 | 不消耗 Worker CPU，免费；可在上传前展示优化前后大小 | 各浏览器编码支持不同；WASM 包体积与内存；客户端可伪造结果，必须服务端校验；GIF 动图、EXIF/方向、高质量 WebP 需逐项测试 | 开源库/原生 API 免费；中等实现成本 | 免费图片优化的现实候选，对应 D3-A |
| GitHub Actions + Sharp/WASM 服务端处理（上传候选） | 在 runner 上做服务端优化、SVG 清理 | 免费公开仓；Node 生态完整，便于测试；服务端可信 | 异步、构建触发与权限复杂；原图若进 Git 暂存就保留历史；`GITHUB_TOKEN` 推送不触发 Pages；需要提交回写冲突处理 | 公开仓标准 runner 免费；中高维护 | 坚持服务端优化时的免费路线，对应 D3-B，先做原型 |
| Cloudflare Workers 内 WASM 图片库 | 上传时即时压缩 | 贴近 Worker 入口、无需额外服务 | 10 ms CPU（Free）几乎不可行，128 MB 内存与冷启动限制；库兼容性需逐个验证 | 代码免费，运行受额度/付费影响 | 不推荐依赖；除非实测小图稳定且可量化预算 |
| 第三方图床/Cloudflare Images 等 | 云端优化与分发 | 省开发、CDN 成熟 | 违反“不使用第三方图床”，通常另收费或额度受限，引入外部持久化 | 非免费/不符合约束 | 不选 |

**结论：** 构建时用 Sharp（经 Astro 集成）生成响应式图；上传优化按 D3 决策执行。SVG 要么用经过审查的允许列表清理库后再提交，要么在无法稳定清理时明确禁止上传；不要让带脚本的 SVG 和站点同源发布。GIF 要验证保留全部帧和循环信息，不能只存第一帧。

### 2.2.7 搜索方案

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **Pagefind（推荐先做原型）** | 构建后生成静态全文索引并搜索 | 纯静态、无需后端；索引分块、高亮、过滤、Metadata、Keyboard shortcut 均可接；官方文档当前 v1.6.0，中文有专门分词支持（S21）；新增页面可自动被索引 | 以 HTML 页面为索引单位；朋友/导航等“条目”不是独立页面时，需要从模块注册表生成可索引记录并带自定义目标 URL，不能假设零适配；CJK 同义词/分词召回要实测；索引路径必须处理 Pages 子路径 | 开源免费；低运行成本、中等集成维护 | 最贴合静态站；先做小原型验证中文、多类型筛选、非页面条目和 base path |
| MiniSearch / FlexSearch / Orama 等自建索引 | 把模块注册表生成的 Search Record 索引到 JSON | 每条数据字段可控；类型/权重/摘要/高亮可完全定制；自然支持非页面模块 | 要自己实现中文分词、查询、高亮、分片加载、缓存；文章正文增加后索引体积和首屏性能要持续优化 | 开源免费；中高自研维护 | Pagefind 无法满足按条目检索或中文验收时的备选 |
| Algolia DocSearch / 外部搜索 SaaS | 云端全文检索 | 搜索体验成熟、运维少 | 需要外部服务/数据发送/账号审核，免费资格与额度不由项目决定，违反少收集数据倾向；无法保证长期免费 | 有条件免费，可能付费；外部绑定 | 不选 |

**建议：** 选 Pagefind，但把“所有模块按条目可搜索、可高亮、可按内容类型筛选、中文可用、所有链接带正确子路径”列为第三/五阶段的验收门槛；由模块注册机制提供搜索记录/索引适配，结果统一渲染。若原型不能满足朋友和导航条目级结果，改用结构化索引库而不是堆补丁。草稿和回收站内容必须在生成搜索记录之前被过滤，绝不能只是 UI 隐藏。

### 2.2.8 RSS、Sitemap 与 SEO

| 候选 | 主要作用 | 优点 | 缺点 | 免费与维护 | 适配结论 |
| --- | --- | --- | --- | --- | --- |
| **`@astrojs/rss` + `@astrojs/sitemap`（推荐）** | 构建时生成 RSS 与 Sitemap | Astro 官方生态集成；可用过滤器只包含已发布文章；与站点地址、构建流程一致 | 仍需自定义更新规则、Canonical、过滤规则；RSS 删除不等于撤回旧条目；依赖升级需测试 | 开源免费；低维护 | 合适。`rss.xml`、`sitemap.xml` 放构建输出而非手写源文件；`robots.txt` 可静态维护并用构建检查 |
| 手写 XML 模板/自定义生成脚本 | 完全控制 Feed | 无集成依赖、规则透明 | 容易漏转义、日期/时区、规范的 Atom/RSS 校验；重复造轮子 | 免费；中等维护 | 不优先 |
| 第三方 Feed 生成/托管 | 自动化 | 省事 | 外部服务、数据同步、免费额度与链接不可控 | 可能付费 | 不选 |

**建议：** 官方集成为主。RSS 只查询 `status === "published"` 的文章，按发布时间排序；已发布文章修改时更新条目日期/内容（读端是否重新显示由阅读器决定）；删除后下一次构建不再输出。Sitemap 同样过滤草稿、回收站、搜索结果合成页（如果生成）和后台路由。Canonical/OG/JSON-LD 由布局和文章组件生成，并用自动化测试检查草稿从未出现在任何输出文件。

## 2.3 后端与 Serverless 比较

后端边界很明确：负责 GitHub OAuth 回调、管理员会话与 allowlist、GitHub API 写入、内容校验、图片接收/校验、审计和 Pages 构建状态查询。GitHub Pages 不能承担这些。

### 2.3.1 候选平台

| 候选 | 主要作用 | 优点 | 缺点 | 免费情况 | 维护成本与适配性 |
| --- | --- | --- | --- | --- | --- |
| **Cloudflare Workers Free（推荐）** | OAuth、API、校验、会话、GitHub API 编排 | 日 10 万请求对本博客后台足够；全球边缘；TypeScript；Secrets 绑定；原生 fetch；可与 DO(SQLite) 组合解决强一致小型运行态；Wrangler 本地开发成熟 | 每请求 10 ms CPU、50 子请求、128 MB；Workers 不是完整 Node，Sharp 等原生模块不可用；重图片任务困难；Cloudflare 平台绑定；免费额度超限是错误而非自动扣费 | 免费；Paid 最低 $5/月，不默认启用 | 低到中；**控制面适配度高**，图片重处理适配度低 |
| Vercel Functions（Hobby） | 同类 HTTP 后端，Node 生态 | 公开的 Hobby 额度包括每月约 100 万函数调用、4 CPU 小时、100 GB Fast Data Transfer、360 GB-hrs Provisioned Memory 等；Fluid compute 下 Hobby 最长 300 秒、2 GB 内存，更适合 Node 图像库 | 默认请求体上限 4.5 MB，5 MB 原图直接上传不满足（20 MiB 的更大请求体仍属 Beta 且需要 Pro/Enterprise 等条件，不能当免费承诺）；超额后可能暂停到下一个周期；仍有跨站 Cookie 问题；平台功能/额度变化 | 有免费 Hobby；超量不是默认支付模式，按各配额暂停或受限 | 中；若未来需要 Node 图像处理，可评估把上传优化单独放在此，但会引入第二个后端平台，不建议首版默认 |
| Deno Deploy Free | 边缘 TypeScript/JavaScript 函数 | 免费层当前公开为每月 100 万请求、20 GiB 出站带宽、5 个自定义域名等；Web 标准 API，部署简单 | 运行时与 Node/Workers 的兼容细节不同；生态和图像原生库不如 Node；免费额度和 CPU 口径要按项目实测；同样无法单独解决 Cookie 同站问题；平台较新 | 有免费层；超出后购买 Pro/Builder | 中；可作为备选，但不作为首选。若使用需重新做兼容和费用验证 |
| Workers Paid | 提高 CPU/子请求额度 | 默认 30 秒 CPU/请求、可到 5 分钟；10M 请求/月包含，超出按量计费；适合重计算 | 最低 5 美元/月，且可能产生超额；仍需评估 128 MB 内存与图像库；需设置花费上限 | 付费，不是默认 | 仅在 D3 明确接受付费后评估 |
| 自建 VPS/容器 | 完全控制 | 可选 Node/Sharp、持久化灵活 | 有服务器、域名、证书、运维成本和安全补丁；不符合“优先 Serverless/免费” | 通常不免费 | 不选 |
| Netlify Functions | 无服务器函数 | 生态可用，可接表单/部署 | 官方计费正区分 credit-based 与 legacy 计划，免费额度和账户类型相关，本轮未确认一个稳定统一数值；仍需处理 Cookie 同站；引入第二个平台增加维护 | 需按账户核实，不当作稳定免费承诺 | 不作首版推荐；如要纳入下一轮比较需提供账户计划并重新核官方额度 |

**建议：** 首版控制面选 Cloudflare Workers Free。OAuth、校验、限流、GitHub API 调用、状态查询都是网络 IO 主导，符合免费额度设计；明确不在 Worker 内做未经实测的重图片处理。只有在 D3 选择移动重计算到独立平台时，才评估 Vercel Hobby 等托管 Node 的方案，且要先解决请求体大小、Cookie 同站、多平台 Secrets 与审计一致性。

### 2.3.2 会话与安全状态存储

| 方案 | 用法与优点 | 局限 | 结论 |
| --- | --- | --- | --- |
| **Durable Object（SQLite 后端）** | 每个管理员一个对象，串行处理登录/会话/幂等键；强一致；可设过期清理；免费层 10 万请求/天、1 万 GB-s/天等 | 属于 Cloudflare 平台状态，是否违反“唯一持久化”需 D2 明确豁免；不能把内容或唯一审计副本只放这里；仍受免费额度和平台故障影响 | **若 D2 批准，推荐只存短寿命安全运行态** |
| Workers KV | 简单键值、全球只读分发快 | 最终一致，写后可能 60 秒以上才在其他位置可见；免费写入 1,000/天；会话撤销可能滞后 | 不用于会话吊销、幂等和 OAuth 状态的主存储 |
| 无状态签名 Cookie | 无需存储；可放加密的会话载荷 | 不把 Token 放浏览器很难同时满足“只在服务端”；退出无法可靠吊销所有副本；限流/幂等仍缺存储 | 不推荐；若 D2 选严格无存储，需要你接受安全取舍并重新定义会话要求 |
| GitHub 仓库保存会话 | 理论上符合单一来源 | 每次登录/请求产生提交、公开暴露会话或敏感数据、并发合并复杂；失败登录可被攻击放大 | 不可用于运行态；仅作为内容/配置/审计的权威存储 |

### 2.3.3 安全基线

- OAuth 使用 `state` 与 PKCE（S256）并在服务端校验；回调 code 仅用一次；Client Secret 只存 Worker Secret。建议 GitHub App 私有凭据也只存服务端，日志脱敏。
- 管理员身份用服务端 allowlist 的 GitHub 数字 ID；每次写入重新查会话与权限；不仅靠菜单隐藏。Cookie 使用随机不透明 ID、HttpOnly、Secure、SameSite=Lax/Strict、明确 Path/有效期；退出删除服务端会话并清 Cookie；登录后轮换 ID，限制会话数量。
- 所有写入的路径先做允许列表与规范化检查，拒绝 `..`、绝对路径、反斜杠/编码绕过、空字节、超长/非法 Unicode、symlink 类目标以及 `.git`、`.github/workflows` 等敏感路径。内容/JSON Schema、文件实际类型、大小、图片密度/尺寸和权限都在服务端重验。
- 写请求防 CSRF（SameSite + Origin 校验 + 可选的同步令牌）和重放（幂等键 + 短时间窗口）；限流分层：登录回调、写操作、图片上传、轮询。
- CORS 只允许明确的前台源，允许凭据时不能用 `*`；错误响应不回显令牌、不把 GitHub 原始错误中的敏感头写入日志。
- Token 仅存服务端会话存储；前端不接触 Access/Refresh Token。GitHub API 不可在日志中输出 Authorization。

## 2.4 GitHub API 写入与发布方案

### 2.4.1 两种 API 的分工

| 方案 | 能做什么 | 原子性与冲突检测 | 适用 |
| --- | --- | --- | --- |
| Contents API | 读取/创建/更新/删除单个文件；更新时传旧文件 `sha`，可拒绝覆盖单个文件的更新；读取支持 raw 媒体类型 | 多文件调用是多个提交，不是一次原子发布；同一文件并发更新存在竞态 | 读取小文件、简单查询；不用于一次发布跨多文件/多图的业务写 |
| **Git Data API（推荐写入路径）** | 创建 blobs、trees、commits，更新 ref；可在 tree 中用 `sha: null` 删除路径，通过路径自然形成目录 | 先在内存中构造全部对象，最后一次更新 ref；`force:false` 确保 fast-forward，失败则检测新头并报告冲突 | 一次发布同时改多份内容/配置/图片/回收站状态 |
| GraphQL | 可用 GraphQL 读写部分仓库对象 | 仍不适合作为本项目原子多文件内容的唯一方案；与 REST 文档、权限和错误语义需额外维护 | 暂不引入；如状态查询需要再评估 |

**实现时以当前稳定 REST API 版本（官方文档当前示例为 `2026-03-10`）和 `X-GitHub-Api-Version` 头为准，并在客户端统一封装。**

### 2.4.2 建议的发布流水线

1. 校验会话、管理员 allowlist、操作意图、幂等键和路径。
2. 读取默认分支最新引用；用提交/树 API 得到 base commit 与 base tree。大仓库可用递归树一次取必要元数据，避免逐文件请求。
3. 服务端校验所有 JSON 对 Schema、Markdown 元数据、引用关系、路径、大小、图片实际内容；草稿/发布规则在这里生效。任何校验失败都在写任何 Git 对象前返回明确错误。
4. 读取可能被并发修改的当前文件内容/SHA；确认编辑基于的版本。重复提交由幂等键和一次性操作记录拦住。
5. 对新增内容用 Git Blobs API 生成 blob（文本可 utf-8，图片 base64）；用 Trees API 以 `base_tree` 构造最终树；新增、修改、删除（`sha:null`）都体现在同一个树中。
6. 用 Commits API 创建带父提交的新 commit，提交信息按规范生成并允许管理员在确认前修改。
7. 用 References API 更新 `refs/heads/main`，**不传 `force:true`**。成功后远端是一个新的提交指针，触发自定义 Pages Actions 部署。
8. 记录操作审计；把提交 SHA 返回给前端。后端/前端用有上限的轮询查询与提交 SHA 关联的工作流运行/部署状态；不要用一个 HTTP 请求阻塞等完 10 分钟部署，也不要伪造“在线”。

### 2.4.3 冲突、失败、幂等与重试

- **远端变化：** 更新 ref 返回冲突/非 fast-forward 时，重新读取最新头并比较改动路径。若同一路径被他人更新，停止并展示冲突，保留用户编辑内容；若仅是无交集的新提交，重新在最新 base 上构造提交并再尝试，重试次数有限。绝不强推覆盖。
- **失败分类：** 4xx 校验/权限/冲突等一般不可自动重试；5xx、网络超时、GitHub 次级限流按错误类型做有限指数退避，遵守 `retry-after` 或重置时间；每次重试先用提交 SHA/幂等键检查是否其实已成功，避免重复提交。
- **幂等：** 同一操作键只对应一个逻辑提交；在 D2 批准的存储里保留短 TTL 的结果。不能只靠按钮禁用防重。
- **失败保留：** 浏览器保留编辑内容和上传文件直到确认成功；服务端失败不应把半成品写入正式分支。Git 对象可能已经创建但未被引用，不构成已发布内容。
- **批量上限：** 每个 blob 约一个子请求，加上 ref/commit/tree 等，Workers Free 每 HTTP 请求 50 个子请求，单次最多大约 40 多个改动文件；要限制单次发布文件数并在超出时明确拆分/分阶段，不能把多次提交谎称为一次原子提交。图片较多时尤其明显。
- **等待构建：** 轮询 GitHub Actions/Pages 状态由前端或分布式定时任务做，Worker 只在每次查询中消耗少量请求；不要用 Worker 单请求长时间 sleep。对轮询设置最大时长、间隔退避和停止条件。

### 2.4.4 回收站、审计与历史

- 软删除可把原因、删除时间、原路径存入回收站（具体是特殊路径、分支还是清单文件由第三阶段定），恢复时生成新提交还原。**若仓库公开，这些回收内容仍公开**（D1）；若“永久删除”只从当前分支移除，则 Git 历史仍可恢复（D6）。
- 审计建议采用结构化、只追加的 JSONL 记录，字段：时间（UTC）、操作者数字 ID、动作、对象类型/标识、结果、错误类别、关联 commit SHA、请求关联 ID；不含 Token、Client Secret、Cookie、密码、完整请求体或多余个人信息。发布动作可与内容提交在同一事务性提交中携带审计记录；登录类事件单独写入不触发部署的审计分支/文件是第三阶段的候选设计，但必须接受公开范围与防刷约束。
- 配置的上一有效版本来自 Git 历史；在写入前阻止无效 JSON 是主要防线。构建失败时不能声称站点一定切换不到坏版本，需在第九阶段用实际 Pages 行为验证并记录已知限制。

## 2.5 推荐技术栈（待审批）

| 层 | 推荐 | 说明/状态 |
| --- | --- | --- |
| 语言与工程 | TypeScript + 当前活跃 LTS Node + pnpm 锁文件 | 所有核心数据、API、Schema 共用类型/校验；不引入独立数据库 |
| 静态站点 | **Astro + Vite** | 静态输出为主；公开页面零/极少 JS；后台是局部岛。审计日 Astro 最新为 7.5.3，批准后锁定实际稳定版本并提交锁文件 |
| 公开交互 | 原生 TypeScript + 少量岛；后台可用 React 岛 | 编辑器/表单才需要 React 等交互框架；具体版本实施时锁定 |
| UI/CSS | 自建语义化组件 + 无头可访问基础件；CSS 变量 + 作用域 CSS/CSS Modules | 不默认引入完整 UI 库或 Tailwind；深/浅独立观感，统一设计令牌 |
| 内容与校验 | Markdown + Front Matter；Astro 内容集合 + Zod + remark/rehype；Shiki 高亮 | 禁用/清理原始 HTML；同一渲染规则给实时预览与构建；TOC/锚点由构建得出 |
| 图片 | Sharp（构建期）+ D3 决定的免费上传路线 | 响应式图、GIF 保动画、SVG 安全清理；5 MB 服务端重编码不在 Workers Free 默认承诺 |
| 搜索 | Pagefind（先原型验证中文/条目级/子路径） | 备选：MiniSearch/FlexSearch 结构化索引；由模块注册表生成搜索记录，草稿不索引 |
| RSS/Sitemap | `@astrojs/rss` + `@astrojs/sitemap` | 构建期生成，仅已发布内容；RSS/Canonical 用最终站点绝对 URL |
| 控制面后端 | **Cloudflare Workers Free + TypeScript + Wrangler** | OAuth 回调、会话、校验、GitHub API、审计；不默认启用 Paid |
| 运行态安全存储 | Durable Objects（SQLite）— **仅在 D2 批准后** | 只存短期 session/OAuth state/幂等/限流；内容与审计权威在 GitHub |
| 身份与写入 | GitHub App 用户授权（D5 批准）；GitHub Git Data API | PKCE + state；细粒度权限；fast-forward 引用更新与冲突检测；无强制推送 |
| 部署 | GitHub Actions 自定义构建 + Pages artifact 部署 | 公开仓标准 runner 免费；Worker 单独部署；费用触发前先审批 |

**不在推荐中的默认项：** 独立 CMS/数据库、第三方图床、Algolia、Paid Workers、Cloudflare Images、外部统计、Next.js 服务端运行时、独立 VPS、自动部署到付费计划。若未来需要，必须另提方案并预算。

## 2.6 第二阶段结论与下一步

推荐栈的总体方向是“**静态优先、内容以 Markdown/JSON 为源、轻量 Worker 控制面、GitHub 为内容与审计的事实源、少量强一致运行态只用于安全**”。该方向与 GitHub Pages 和免费约束契合；但以下三点在技术选型被批准前仍需你确认：

1. D1-D8，尤其是草稿读取权限、DO 运行态例外、图片处理路线和 Cookie 同源路线；
2. 是否接受 GitHub App（而不是宽 scope OAuth App）；
3. 是否同意用 Pagefind + 少量 GitHub Actions 作为首版验证路线，不提前锁定任何版本或依赖清单。

审批后第三阶段才会输出目录结构、模块注册接口、数据流、OAuth 与 GitHub API 提交图、部署架构和回收站/审计的具体设计；在这些设计被确认前不开始第四阶段编码。

---

## 附录 A：项目状态记录

| 项目 | 内容 |
| --- | --- |
| 当前阶段 | 第一阶段审计完成；第二阶段分析与推荐完成；**等待所有者审核** |
| 已完成内容 | 核对仓库与本地目录；审计需求冲突；核验 Pages/Actions/GitHub API/OAuth/Workers 的当前限制；比较前端/后端/API 方案；形成一份合并报告 |
| 已确认决策 | 仅任务书中的产品目标、免费优先、GitHub 唯一内容源、GitHub Pages 前台、单管理员 GitHub 登录等既定要求；**尚无已批准的技术栈或架构** |
| 待处理问题 | D1-D8（见 0.2 与 1.5 节）；还待确认 README 名称/可见性描述、仓库 License、是否启用 Discussions |
| 下一阶段任务 | 审批本报告与技术选型后，进入第三阶段系统架构设计；不提前开始基础架构开发 |
| 本次副作用 | 新建本地克隆 `D:\dshprogram\onion-blog` 与 `docs/`；新增本文件；未改应用代码、未推送远端 |

## 附录 B：来源与核验

以下链接均在 **2026-12-24** 读取。GitHub/Cloudflare/Vercel 文档可能继续变更；实施前需再次核对，尤其是免费额度和 OAuth 2027 年生效规则。仓库现状来自当日 GitHub API 与本地 Git 检查，而不是从旧文档推断。

1. [S1] [GitHub 仓库 LSwzx/onion-blog](https://github.com/LSwzx/onion-blog)（通过 GitHub API/本地克隆检查；审计基线 `main@65e5b32`）。
2. [S2] [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)（公开/私有仓库可用计划、仓库与站点大小、带宽、构建次数、超时、非商业用途限制）。
3. [S3] [Configuring a publishing source for your GitHub Pages site](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)（公开可见性、Actions 发布流程、`GITHUB_TOKEN` 推送不触发 Pages 构建）。
4. [S4] [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)（公开仓库标准托管 runner 免费、私有仓用量规则）。
5. [S5] [Rate limits for the GitHub REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api?apiVersion=2026-03-10)（5,000/小时已认证用户、60/小时未认证、次级限流与等待）。
6. [S6] [REST API endpoints for repository contents](https://docs.github.com/en/rest/repos/contents?apiVersion=2026-03-10)（Contents API、更新文件的 `sha` 要求）。
7. [S7] [REST API endpoints for Git blobs](https://docs.github.com/en/rest/git/blobs?apiVersion=2026-03-10)（创建 blob、base64/utf-8）。
8. [S8] [REST API endpoints for Git references](https://docs.github.com/en/rest/git/refs?apiVersion=2026-03-10)（更新引用的 `force` 默认 false、fast-forward 与冲突状态）。
9. [S9] [About large files on GitHub](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)（50 MiB 警告、100 MiB 阻止）。
10. [S10] [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps)（Web Flow、`state`、PKCE S256、回调 code 10 分钟、OAuth App 过期令牌与 refresh token、2027-01-05 规则）。
11. [S11] [Generating a user access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)（默认 8 小时、refresh 6 个月、权限为 App 与用户交集）。
12. [S12] [GitHub Apps overview](https://docs.github.com/en/apps/overview)（官方建议优先 GitHub App：细粒度权限、可按仓库、短期安装令牌）。
13. [S13] [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)（Free 100,000 请求/天、10 ms CPU、128 MB、50 子请求、Error 1027/1102 等；页面显示 2026-12-22 更新）。
14. [S14] [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)（Free/Paid、KV Free、Paid 最低 $5/月；页面显示 2026-12-21 更新）。
15. [S15] [Cloudflare Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)（Free 只支持 SQLite 后端、DO 请求/持续时间/存储免费额度；页面显示 2026-12-23 更新）。
16. [S16] [How Workers KV works](https://developers.cloudflare.com/kv/concepts/how-kv-works/)（最终一致、其他位置可能最多 60 秒或更久）。
17. [S17] [Vercel Hobby Plan](https://vercel.com/docs/plans/hobby)（免费额度、超额暂停；页面显示 2026-11-12 更新）。
18. [S18] [Vercel Functions limits](https://vercel.com/docs/functions/limitations)（Hobby 通过 Fluid compute 的内存/时长上限、默认 4.5 MB 请求体）。
19. [S19] [Deno Deploy pricing](https://deno.com/deploy/pricing)（Free 计划请求/出站带宽等；以页面当日显示为准）。
20. [S20] [Giscus](https://giscus.app/) 与 [giscus/giscus 的公开仓库/Discussions 要求说明](https://github.com/giscus/giscus/issues/1395)（使用前提与配置）。
21. [S21] [Pagefind: Multilingual search](https://pagefind.app/docs/multilingual/)（中文分词专门支持；当前文档版本 v1.6.0）。
22. [S22] [Astro: Content collections](https://docs.astro.build/en/guides/content-collections/)（内容集合/结构化内容）。
23. [S23] [Astro: Images](https://docs.astro.build/en/guides/images/)（构建期图片处理与图片组件）。
24. [S24] [Astro: Syntax highlighting](https://docs.astro.build/en/guides/syntax-highlighting/)（Shiki 集成）。
25. [S25] [Astro: RSS](https://docs.astro.build/en/guides/rss/)（RSS 生成）。
26. [S26] [npm registry: astro latest](https://registry.npmjs.org/astro/latest)（审计日 `astro@7.5.3`，`engines.node >=22.23.4`；仅作为版本现状依据，未安装、未锁定）。
27. [S27] [Managing a custom domain for your GitHub Pages site](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)（自定义域名、CNAME/A/AAAA、HTTPS；供后续阶段参考）。
28. [S28] [Netlify: Functions usage and billing](https://docs.netlify.com/build/functions/usage-and-billing/)（credit-based 与 legacy 计费差异；本轮不将其作为稳定免费承诺）。
29. [S29] [Cloudflare Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/)（SQLite 后端，Free 账户存储与对象限制）。
