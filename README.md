# Onion Blog

个人技术博客与开发者作品集网站。当前完成到**第五阶段：核心内容模块开发**，尚处于搭建阶段；管理后台、Worker 后端、评论与线上部署还未实现。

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

## 当前内容是示例

当前三篇已发布文章、四个友链与一个项目卡片都明确标注为示例，只用于验证模块与交互，不代表站点所有者的真实经历或项目。导航中的外链是实际可访问的官方文档。

替换真实内容时：

- 文章：编辑 `content/posts/*.md`，草稿使用 `status: "draft"`。
- 项目：编辑 `content/projects/*.json`；需要详情页时，同时提供 `content/projects/details/<id>.md`。
- 友链：编辑 `content/friends.json`。
- 导航：编辑 `content/navigation.json`。

## 重要说明

- 仓库当前是 **public**。第一版决议接受公开仓库：未发布草稿仍会被构建、搜索、RSS 与 Sitemap 排除，但不能承诺对能读取仓库的人保密。个人隐私草稿请勿直接写入。
- 昵称 `Onion`、简介、技术方向与技能标签均为占位，不代表真实经历、能力或项目。
- 目前没有线上部署、Worker、GitHub App、Giscus、访问统计或图片上传后端。功能未测试/未部署就不会标为完成。
- 本项目默认只使用免费方案，任何 Paid 服务或收费资源都需要事先明确批准。

## 本地开发

环境：Node.js `>=22.23.4`、pnpm `11.24.0`（当前在 Node 24.20.0 下验证）。

```powershell
pnpm install
pnpm dev                 # http://127.0.0.1:4321/onion-blog/
pnpm check               # Astro / TypeScript 检查
pnpm build               # 生成 dist/（12 个页面 + 搜索索引）
pnpm preview --port 4321 # 预览生产构建
pnpm test                # 23 个单元测试（含 tsx）
```

真实浏览器验收需要先在一个终端运行 `pnpm preview --port 4321`，再在另一个终端运行：

```powershell
pnpm test:e2e            # 第四阶段基础层的回归验收
pnpm test:phase5         # 第五阶段内容模块与搜索验收
```

默认使用已安装的 Chrome channel；如使用 Edge 可先设置 `$env:PLAYWRIGHT_CHANNEL = "msedge"`。脚本不下载浏览器，只在本机启动 Chromium 系浏览器。验收截图写入 `docs/assets/phase-04/` 与 `docs/assets/phase-05/`。

## 文档

- [阶段一需求审计与阶段二技术选型报告](docs/stage-01-02-requirements-audit-and-tech-selection.md)
- [阶段三系统架构设计](docs/stage-03-system-architecture.md)
- [阶段四基础架构开发报告](docs/stage-04-foundation-report.md)
- [阶段五核心内容模块开发报告](docs/stage-05-content-modules-report.md)

后续阶段会补充：前台内嵌式管理后台、Cloudflare Workers 后端、图片上传与优化、评论/RSS/Sitemap、部署流程与安全验收。
