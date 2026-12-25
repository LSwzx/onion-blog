# Onion Blog

个人技术博客与开发者作品集网站。当前完成到**第四阶段：基础架构开发**，尚处于搭建阶段，文章、项目、搜索、管理后台与后端还未实现，也未部署到线上。

## 当前已有内容

- Astro 7 + TypeScript 静态站点骨架，支持 GitHub Pages 项目子路径 `/onion-blog/`。
- 首页、关于页、自定义 404；统一页头/页脚、跳过导航链接和基础可访问性样式。
- 深色、浅色、跟随系统三种主题；手动选择与装饰动效偏好在浏览器本地记忆，系统偏好实时响应。
- `prefers-reduced-motion` 支持，以及可关闭的装饰动效。
- 无第三方请求的系统字体栈与独立设计的深/浅色令牌。
- `config/*.json` 配置及 Zod 校验；个人资料目前是**明确标注的占位内容**。
- 主题核心与配置 Schema 的 Node 单元测试；Chrome 真实浏览器验收（主题、键盘、响应式、控制台错误）。

## 重要说明

- 仓库当前是 **public**。第一版决议接受公开仓库：未发布草稿仍必须被构建、搜索、RSS 与 Sitemap 排除，但不能承诺对能读取仓库的人保密。个人隐私草稿请勿直接写入。
- 昵称 `Onion`、简介、技术方向与技能标签均为占位，不代表真实经历、能力或项目。
- 目前没有线上部署、Worker、GitHub App、Giscus 或访问统计。功能未测试/未部署就不会标为完成。
- 本项目默认只使用免费方案，任何 Paid 服务或收费资源都需要事先明确批准。

## 本地开发

环境：Node.js `>=22.23.4`、pnpm `11.24.0`（当前在 Node 24.20.0 下验证）。

```powershell
pnpm install
pnpm dev                 # http://127.0.0.1:4321/onion-blog/
pnpm check               # Astro / TypeScript 检查
pnpm build               # 生成 dist/
pnpm preview --port 4321 # 预览生产构建
pnpm test                # 主题核心与配置 Schema 单元测试
```

浏览器验收需要先在一个终端运行 `pnpm preview --port 4321`，再在另一个终端运行：

```powershell
pnpm test:e2e
```

默认使用已安装的 Chrome channel；如使用 Edge 可先设置 `$env:PLAYWRIGHT_CHANNEL = "msedge"`。脚本不下载浏览器，只在本机启动 Chromium 系浏览器。验收截图写入 `docs/assets/phase-04/`。

## 文档

- [阶段一需求审计与阶段二技术选型报告](docs/stage-01-02-requirements-audit-and-tech-selection.md)
- [阶段三系统架构设计](docs/stage-03-system-architecture.md)
- [阶段四基础架构开发报告](docs/stage-04-foundation-report.md)

后续阶段会补充：文章/项目/友链/导航模块、全站搜索、前台内嵌式管理后台、Cloudflare Workers 后端、测试与部署流程。
