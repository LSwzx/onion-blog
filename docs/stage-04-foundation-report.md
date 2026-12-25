# Onion Blog｜第四阶段基础架构开发报告

> - 状态：第四阶段完成，等待审核。
> - 日期：2026-12-24
> - 前置文档：[第三阶段系统架构设计](stage-03-system-architecture.md)
> - 本阶段只实现基础工程；没有实现文章/项目/友链/导航业务、搜索、管理后台、Worker 后端或线上部署。

## 4.1 本阶段完成内容

- 初始化 Astro 7.5.3 + TypeScript 6.0.3 静态站点工程，使用 pnpm 11.24.0 和锁文件。
- 建立 `config/` 配置、`src/` 分层、`public/` 静态资源、`tests/` 测试与 `docs/` 文档结构。
- 实现 `BaseLayout`、`Header`、`Footer`、`AppearanceMenu`、`BrandMark`、`Icon` 等基础组件。
- 实现首页、关于页、自定义 404，带 `aria-current` 主导航、跳过导航链接、统一页头/页脚。
- 实现深色、浅色、跟随系统主题：首屏前初始化、无刷新切换、本地记忆、系统偏好变化实时响应。
- 实现可关闭的装饰动效，并支持 `prefers-reduced-motion`。
- 实现独立设计的深/浅色设计令牌、系统字体栈、响应式布局与可访问焦点样式。
- 实现配置 Schema 校验、主题纯函数单元测试、真实浏览器验收与阶段截图。

## 4.2 实际工程结构

```text
onion-blog/
├── astro.config.mjs
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── config/
│   ├── site.json
│   ├── profile.json
│   ├── homepage.json
│   ├── theme.json
│   ├── social.json
│   ├── footer.json
│   └── seo.json
├── public/
│   └── favicon.svg
├── src/
│   ├── components/
│   │   ├── AppearanceMenu.astro
│   │   ├── BrandMark.astro
│   │   ├── Footer.astro
│   │   ├── Header.astro
│   │   └── Icon.astro
│   ├── layouts/
│   │   └── BaseLayout.astro
│   ├── lib/
│   │   ├── config.ts
│   │   ├── navigation.ts
│   │   ├── paths.ts
│   │   └── schemas.ts
│   ├── pages/
│   │   ├── index.astro
│   │   ├── about.astro
│   │   └── 404.astro
│   ├── scripts/
│   │   ├── appearance.ts
│   │   └── theme-core.ts
│   ├── styles/
│   │   ├── tokens.css
│   │   └── global.css
│   └── env.d.ts
├── tests/
│   ├── config-schema.test.ts
│   ├── theme-core.test.ts
│   └── phase4-acceptance.mjs
└── docs/
    ├── stage-01-02-requirements-audit-and-tech-selection.md
    ├── stage-03-system-architecture.md
    ├── stage-04-foundation-report.md
    └── assets/phase-04/
        ├── home-desktop-dark.png
        ├── home-mobile-light.png
        ├── appearance-panel-dark.png
        └── about-desktop-dark.png
```

后端、内容模块等属于后续阶段，没有用空壳代码冒充已完成。

## 4.3 路由

| 源文件 | 输出 | 说明 |
| --- | --- | --- |
| `src/pages/index.astro` | `dist/index.html` | 开发者名片式首页、基础工程原则说明 |
| `src/pages/about.astro` | `dist/about/index.html` | 关于本站、进度与资料占位声明 |
| `src/pages/404.astro` | `dist/404.html` | 自定义 404，`noindex` |

`astro.config.mjs` 从 `config/site.json` 读取 `site` 与 `base`；当前是 `https://lswzx.github.io` + `/onion-blog/`。`src/lib/paths.ts` 统一处理站内 URL 与外链，避免把 `/onion-blog/` 写死到组件。Canonical 使用生产域名，不受本地预览地址影响。

## 4.4 主题与外观系统

### 4.4.1 状态模型

| 状态 | 取值 | 位置 |
| --- | --- | --- |
| 偏好 | `system` / `dark` / `light` | `localStorage["onion-theme"]`；未设置时用 `config/theme.json` 的默认值 `system` |
| 实际主题 | `dark` / `light` | `<html data-theme="...">`，由偏好和系统色彩偏好解析 |
| 实际偏好 | `system` / `dark` / `light` | `<html data-theme-preference="...">` |
| 装饰动效 | `on` / `off` | `<html data-effects="...">`；`localStorage["onion-effects"]` 或配置默认值 |

### 4.4.2 初始化与切换

- `BaseLayout` 在 `<head>` 中、首次绘制前运行一小段内联脚本，读取已保存的偏好并设置实际主题，减少主题闪烁；脚本读不到本地存储时仍回退到默认值。
- `src/scripts/theme-core.ts` 保存可测试的纯函数：偏好合法性、主题解析、中文标签。
- `src/scripts/appearance.ts` 绑定外观控件：选择主题时立即更新 `<html>` 与 `color-scheme`、写入本地存储，不刷新页面；系统偏好变化时通过 `matchMedia` 监听，只在偏好为 `system` 时更新。
- 三种偏好都可用：深色、浅色、跟随系统；重新加载后保留上次选择。切换回跟随系统后实时跟随重新生效。
- 偏好只保存在当前浏览器；不向服务端发送，不设置 Cookie。
- 无 JavaScript 时，CSS 的 `prefers-color-scheme` 媒体查询提供系统浅色回退；主题选择控件仍可见但无法工作，这属于渐进增强边界。

### 4.4.3 视觉与可访问性

- 深色：近黑墨绿底、薄荷绿强调、低对比网格与柔和光晕；作为主要设计基准。
- 浅色：暖纸色底、深墨绿文字、较深的绿色强调，独立调整边框、阴影和层次，不是简单颜色反转。
- 字体全部来自系统：无衬线正文/标题、等宽代码与技术元信息；没有外部字体请求。
- 外观面板使用原生 `<details>`、真实单选/复选输入与可见标签；`Enter` 可打开，`Escape` 关闭并把焦点还给触发按钮，点击面板外关闭。
- 主题选项的选中态不只靠颜色：带图标、勾选标记和 `role="status"` 的切换播报；原生输入保有键盘焦点。
- 所有交互控件具备 `:focus-visible` 样式；按钮最小高度约 46 px；跳过导航链接在键盘聚焦时可见。
- 页脚显示真实的静态渲染/主题/动效/偏好状态，不显示虚构的服务器在线时间、CPU 或请求数据。
- `prefers-reduced-motion: reduce` 时动画时长被压缩到接近零、循环次数为 1；关闭装饰动效时不播放网格漂移、光晕呼吸、页面进入、状态脉冲和光标闪烁；按钮/卡片的功能性悬停过渡仍保留（在减少动态偏好下也会缩短）。

### 4.4.4 配置与占位数据

- 站点名、标语文案、个人资料、社交、主题默认值、首页文案与原则卡片、页脚、SEO 默认值均来自 `config/*.json`，不散落在模板中。
- `src/lib/schemas.ts` 使用 Zod 校验：URL、base 子路径、年份、主题枚举、按钮 href、原则编号等；`src/lib/config.ts` 汇总配置。错误会包含 `config/<name>.json` 与字段路径；例如错误 base 会让构建在读取配置时失败，而不是产出奇怪链接。
- `config/profile.json` 中只有已知的 `LSwzx` / GitHub 地址是真实信息；昵称 `Onion` 为图示化的临时名称，其余简介、方向、技能标签均为明确占位，页面在名片与“关于”中以“占位资料”标注。
- 首页 `/` 与 `/about/` 的完整截图见下；所有占位与进度说明都是当前阶段的临时页面内容，将在后续阶段替换。

### 4.4.5 截图

深色桌面首页（1440 px，全页）：

![深色桌面首页](assets/phase-04/home-desktop-dark.png)

浅色手机首页（390 px，全页）：

![浅色手机首页](assets/phase-04/home-mobile-light.png)

外观面板（深色桌面）：

![外观面板](assets/phase-04/appearance-panel-dark.png)

关于页（深色桌面）：

![关于页](assets/phase-04/about-desktop-dark.png)

## 4.5 响应式、性能基础与范围边界

- 首页在桌面为双栏名片 + 内容；平板/手机单栏，导航换行但无需独立移动页面；页脚在小屏重排。断点以内容宽度为参考，并使用 clamp、minmax、min(100%, …) 避免固定宽度导致的溢出。
- 运行阶段自动检查 320、360、390、768、1024、1440 px 下首页、关于页、404：无横向滚动、无交互元素越出视口、可见 `.button` 高度不低于 44 px。移动端外观面板也检查了左右边界。
- 公开页只有主题/外观脚本约一个很小的模块；没有引入框架运行时、外部字体、统计脚本或图片依赖。
- 尚未实现的性能项：文章图片响应式、Pagefind 分片、CSP/缓存头、Lighthouse/Core Web Vitals 实测；不能标记为完成。
- 任务书中“编辑器在手机上切换编辑/预览”的要求随编辑器一起在**第六阶段**实现和验收；本阶段没有虚构一个编辑器来声称通过。

## 4.6 验证记录

验证环境：Windows，Node v24.20.0，pnpm 11.24.0，Astro 7.5.3，TypeScript 6.0.3。

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| Astro/TypeScript 检查 | `pnpm check` | 通过，0 errors / 0 warnings / 0 hints |
| 单元测试 | `pnpm test` | 通过，8 个用例：主题偏好、解析、标签、配置合法/非法、路径/枚举等 |
| 静态构建 | `pnpm build` | 通过；生成首页、关于、404 与资源 |
| 真实浏览器验收 | `pnpm preview --port 4321` + `pnpm test:e2e` | 通过；本机 Chrome headless（Playwright channel=`chrome`） |

浏览器验收实际覆盖并输出通过的点：

1. 默认跟随系统在深色系统下解析正确，桌面布局渲染。
2. 系统配色实时变化（深→浅→深）无需刷新。
3. 手动选浅色覆盖系统、写入本地存储、刷新后保持。
4. 重新选跟随系统后，系统实时更新恢复。
5. 外观面板可键盘打开，`Escape` 关闭并归还焦点。
6. 关闭装饰动效后背景、主页面进入、状态脉冲动画为 `none`，写入偏好，刷新保持，并能重新开启。
7. `prefers-reduced-motion` 下动画/过渡时长被压缩。
8. 首页 → 关于页导航正常；Canonical 为生产绝对 URL；自定义 404 返回 404 状态。
9. 320–1440 px 范围内三个页面的文档/body 无横向溢出，交互元素不越界，按钮触控高度满足 44 px。
10. 390 px 下外观面板完全位于视口内。
11. 浅色手机与深色面板截图生成。
12. 除测试主动访问 404 产生的预期网络状态外，无控制台错误、页面异常或失败请求。

**未验证/不能声称已完成的边界：** 尚未在真实 GitHub Pages 上运行，因此没有实测缓存、证书、域名或在线构建；尚未在 Safari/Firefox 实机测试；没有部署、没有线上 Worker、没有安全验收结论。

## 4.7 已知问题与未完成事项

| 类型 | 内容 | 处理阶段 |
| --- | --- | --- |
| 功能尚未实现 | 文章、项目、友链、导航、搜索、评论、RSS/Sitemap 完整输出、管理后台、编辑器、Worker、GitHub App 配置 | 阶段五起按顺序 |
| 资料占位 | 个人简介、头像、技术方向、技能标签、社交入口仅占位/只有 GitHub；没有虚构经历或项目 | 等待真实资料确认；不影响后续工程开发 |
| 部署未执行 | 未开启 Pages、未创建工作流、未部署 Worker、未注册 GitHub App、未开启 Discussions | 阶段六至九 |
| 环境覆盖 | 自动化只在本机 Chrome；其他浏览器仅使用标准 HTML/CSS/JS 特性，未做跨浏览器验收 | 阶段九可补；存在差异再修 |
| 配置回退 | 无效配置会在构建时明确失败；尚未证明 Pages 在实际失败构建时保留上一个版本 | 阶段九部署验收 |
| D1 取舍 | 仓库公开，草稿/回收站/审计可被仓库读者看到；不要在仓库写真正保密内容 | 已记录；若改变隐私要求需迁移方案 |
| D3 待原型 | 浏览器图片优化 + Worker 校验尚未实现；免费额度/格式/动图/SVG 需要阶段六实测 | 阶段六；失败转 Actions 路线 |

## 4.8 项目状态记录

| 字段 | 当前内容 |
| --- | --- |
| 当前阶段 | 第三阶段架构设计、第四阶段基础架构开发均已完成；等待审核 |
| 已完成内容 | 架构文档与图表、基础工程、路由、主题系统、响应式与动效开关、基础组件、配置校验、基础和浏览器测试 |
| 已确认决策 | 见第三阶段文档 D1–D8：公开仓库、DO 限安全运行态、浏览器预处理 + Worker 校验优先、后台同源 Worker 源、GitHub App、删除只从 HEAD 移除、Giscus、接受项目子路径 |
| 待处理问题 | 无阻塞第四阶段的待决问题；真实个人资料、GitHub App/Pages/Worker 实际配置等待后续阶段 |
| 下一阶段任务 | 在审核后进入第五阶段：文章/项目模块先验证注册机制，再做友链、导航、全站搜索；不得把未实现的模块标为完成 |
| 本次副作用 | 新增工程文件、配置、测试、文档与截图；同步把 GitHub 仓库描述改为公开建设中。没有提交、推送、开启 Pages、部署或注册任何外部应用 |

**审核通过后才进入第五阶段。** 如果直接继续，也应从 posts/projects 的最小端到端闭环开始，不用一次性生成全部功能替代验收。
