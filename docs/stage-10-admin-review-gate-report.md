# 阶段十：管理后台人工审核闸门

- 日期：2026-12-25
- 背景：所有者要求“控制端保存后不直接改动线上，必须在 GitHub 仓库里手动确认合并”。阶段九及之前的后台写入是 `force:false` 的快进提交直接更新 `main`；本阶段改为 **待审核分支 + Pull Request，人工合并后才上线**。
- 实现与部署：完成。真实线上已创建并验证测试 PR #2（随后关闭并删除测试分支，未合并）；2026-12-26 所有者已真实合并内容 PR #3（`admin-pending`），并再次合并了 `system-audit` PR #4。
- 后续修复（2026-12-26）：合并 PR #3 后，编辑器还能保留合并前的本地修改；旧基线被服务端拒绝并显示 `CONFLICT`。已加入“已合并 PR 的安全基线接续”，详见第 8 节。

## 1. 已验证的远程状态

操作前先拉取并核对了远程 `main`：

- `eaf7830`：`config: update profile settings`；
- `73ab93f`：`config: update homepage settings`；
- `674840d`：另一条 `config: update homepage settings`；
- `fbf2708`：所有者手动合并的 PR #1（`system-audit` 分支）。
- 2026-12-26：所有者用 `admin-pending` 合并了 PR #3（`79a92e2` profile、`fb4c282` homepage、`7577637` homepage），`main` 变为 `34cd26a`；同时合并了 PR #4（`system-audit`）。

因此所有者在控制端做的配置更改确已进入 `main`。另外，PR #1 把当时的 `audit/2026/12/2026-12-25.jsonl` 快照也合并进了 `main`；管理后台后续审计写入仍只追加到独立的 `system-audit` 分支，不直接改 `main`。不要把 `system-audit` 当作内容审核 PR 再合并。

## 2. 新写入流程

1. 管理员在控制台保存（文章、项目、友链、导航、配置、回收站或图片上传）。
2. Worker 仍先做登录、allowlist、CSRF/Origin、Schema、路径与幂等校验。
3. Git Data API 提交的父提交与目标从 `main` 改为固定审核分支 `admin-pending`：
   - 第一次保存：基于当前 `main` head 构造 commit，创建 `admin-pending` 分支 ref，不更新 `main`；
   - 后续保存：读取 `admin-pending` 的当前内容与 head，追加一次非强制 fast-forward 提交；
   - 每次保存后检查该分支是否有 open PR；没有则通过 GitHub API 新建 PR（`head=admin-pending`、`base=main`），已有则复用，PR 自动显示新提交。
4. `/api/bootstrap`、`/api/validate`、操作保存、上传和 `/api/media` 都读取 `admin-pending`（若存在），因此后台可继续编辑、预览图片和保存；但 `main` 与线上 Pages **不变**。
5. 后台顶部显示待审核横幅，带 `admin-pending`、PR 编号与 GitHub PR 链接，明确说明合并前不会上线。
6. 所有人只在 GitHub 上手动合并该 PR 后，`main` 才更新，push 触发既有 GitHub Pages workflow 部署。
7. 合并后下一次加载后台时，Worker 查到该分支对应 PR 已 merged、且 PR head 与分支 head 一致，就删除旧的 `admin-pending` 分支并从 `main` 重新读取；下一次保存重新开一个审核批次。若所有者合并时启用了 GitHub 的自动删除分支，也一样从 `main` 读取。

Worker **没有任何更新 `main` 的代码路径**；`force:false` 的 fast-forward 约束只作用于 `admin-pending`。这不是分支保护规则的替代品：所有者或其他有权限者仍可手动改 `main`；这里改变的是管理后台自己的写入行为。

## 3. 代码改动

- `shared/admin-contract.ts`：新增 `PendingReview`，`AdminSnapshot` 增加 `pendingReview?`，`OperationSuccess` / `UploadResult` 增加 `pendingReview?`。
- `backend/src/review.ts`（新增）：
  - `PENDING_BRANCH = "admin-pending"`；
  - 查询审核分支与 open PR；检测已合并 PR 并清理分支；
  - `loadWorkspaceSnapshot` 从审核分支或 `main` 读取；
  - `ensureReviewPullRequest` 创建/复用审核 PR。
- `backend/src/github.ts`：`withBranch`、PR 列表/创建、删除分支 ref、204 空响应处理。
- `backend/src/commits.ts`：提交目标可为审核分支；第一次用 `createBranchRef`，后续用 `force:false` 更新审核分支；幂等恢复会先查 `admin-pending` 再查 `main`。
- `backend/src/repository.ts`：`loadSnapshot(github, branch)` 可读取指定分支。
- `backend/src/index.ts`：bootstrap/validate/保存/上传/媒体都使用审核工作区；操作结果返回 PR 信息；PR 暂时不可用时仍保留待审核分支并回退显示无 PR 链接状态（不阻断已完成的提交）。
- `admin/src/components/PendingReviewBanner.tsx`（新增）：阻塞式待审核提示、PR 链接与“合并后刷新”说明。
- `admin/src/App.tsx`：有 PR 的提交不再显示部署状态横幅；根据 snapshot 显示待审核横幅。
- `admin/src/views/*`、`admin/src/types.ts`、`admin/src/styles.css`：确认与提示文案改为“保存到待审核 PR，人工合并后生效”；PostEditor/Collections 在无未保存修改时同步刷新后的基线。
- `tests/helpers/mock-github.mjs`：增加 PR 列表/创建、删除分支 ref、模拟所有者合并、`workspaceBranch()`；`fileText/fileAt` 默认读工作区。
- `tests/phase6-7-e2e.mjs`：断言保存后 `main` 不变、审核 PR 存在、Banner 和链接正确；模拟人工合并后 `main` 前进、待审核状态清除、审核分支删除；另验证合并后旧编辑器基线在“旧 head 是当前 head 祖先且改动路径未变”时自动接续；继续覆盖上传/发布/项目/回收站/友链/导航/配置/审计/幂等/窄屏/退出。现为 **31 个检查点**。

## 4. GitHub App 权限

管理后台使用的 GitHub App `onion-blog-admin-lswzx` 已在设置页补充：

- Repository permission：**Pull requests = Read and write**；
- 原权限保持：Contents read/write、Actions read、Metadata read；
- 已在 installation `197331024` 的权限更新请求中接受新权限；
- 公共 App API 核对到最终权限包括 `pull_requests:write`。

没有申请额外组织权限、没有启用 webhook、没有升 Cloudflare 付费计划。

## 5. 真实验证

### 5.1 本地测试

| 检查 | 结果 |
| --- | --- |
| `pnpm check:backend` / `pnpm check:admin` | 通过 |
| `pnpm test:backend` | 12/12 通过 |
| `pnpm test:phase6-7`（自动构建 admin + mock GitHub/OAuth + wrangler local + Chrome） | **31/31 通过，0 个意外 console error** |
| E2E 中审核闸门路径 | 草稿/发布保存后 `main` 未变，`admin-pending` 有提交、PR 打开、Banner 正确；模拟合并后 `main` 前进、待审核状态消失、审核分支删除 |
| `pnpm check` | 0 errors / 0 warnings / 0 hints（77 个 Astro 文件） |
| `pnpm test` | 29/29 通过 |
| `pnpm build` | 13 页面 + RSS/Sitemap/robots 构建通过 |
| `pnpm test:phase8` | 21/21 通过 |

### 5.2 真实线上测试（测试 PR #2）

在真实 Worker 上线后，用所有者的已登录 Edge 会话在后台做了一次**可回退的测试提交**：

- 把 `config/theme.json` 的 `decorativeEffects` 从 `true` 暂改为 `false` 并保存；
- 保存后真实 `main` head 仍为 `fbf2708...`；`config/theme.json@main` 仍为 `decorativeEffects:true`；
- Worker 创建了 `admin-pending` 分支，head `7cefbc912c46134af4ffdcbdf711a564ebd4a2b0`；
- 创建了真实 PR #2：`https://github.com/LSwzx/onion-blog/pull/2`，`head=admin-pending`、`base=main`、`mergeable=MERGEABLE`、state OPEN；
- `config/theme.json@admin-pending` 为 `decorativeEffects:false`；
- 后台真实显示待审核横幅、“在 GitHub 审核并合并 PR #2”链接与合并后刷新提示；
- 没有对该待审核 commit 触发 Pages 运行（只有 main 上的旧提交运行记录）；
- 随后为避免污染内容，关闭了测试 PR #2并删除 `admin-pending` 分支（未合并）；远程 `main` 仍是 `fbf2708...`，theme 仍为原值；刷新后台后待审核横幅消失，读取 `main`。
- 最终 Worker 版本 `e2c9ce7a-dc0f-4863-950c-d5f28536de0b` 已部署（含合并后刷新时同步编辑基线的 UI 修复），`/api/health` 为 `oauthConfigured:true`，线上 `/admin/` 已引用最终 bundle `index-Ab43UcNI.js`。

未将测试 PR 合并到真实 `main`；真实“人工合并后 cleanup”路径由本地 E2E 的模拟合并覆盖。验证用的 `admin-pending` 分支与 PR #2 已关闭/删除；PR #2 标题已改为“测试：审核闸门验证 PR（已关闭，未合并）”。

## 6. 行为边界与未验证项

- 同一时间只有一个 `admin-pending` 审核批次；后续保存会追加到同一 PR，不按操作创建多个 PR。
- 待审核 PR 合并前，管理员继续在控制台编辑看到的是审核分支内容；合并后通常需要刷新页面回到 `main` 的新基线。若合并后仍保留旧编辑器继续保存，服务端会在满足“旧 head 是当前 head 祖先且本次改动路径不变”时自动接续基线；否则以冲突拒绝，不会覆盖。
- PR 的关闭（未合并）分支会继续被视为待审核，但可能没有 open PR 链接；此时 UI 会给出比较链接让所有者处理。没有“丢弃待审核批次”按钮。
- PR 标题固定为“后台修改待审核（Onion Blog）”，不会随着后续提交改标题；提交列表与 diff 在 GitHub PR 中可见。
- 没有强制分支保护规则；Worker 自身的写入已不再更新 `main`，但有人手动 push `main` 不受此功能阻止。
- `BuildStatusBanner` 仍保留用于非审核提交，但控制台新保存的提交不再触发它；合并后的 Pages 构建状态通过 GitHub PR/Actions 查看，后台刷新只回到 main，不自动追踪 merge commit 的 workflow。
- PR #3 已真实合并，远程 `admin-pending` 分支现不存在；无法仅从此状态区分是合并时删除还是 Worker 自动清理，自动清理仍由本地 E2E 模拟合并覆盖。
- 其余阶段九验证缺口仍存在：真实线上文章/项目/图片上传、Pages 失败回退、Workers Free 资源极限、Giscus 登录后发表评论等。

## 7. 备份与回退

- 这是仓库内的代码改动；所有者如要回到旧的直写 `main` 模式，可 `git revert` 本阶段提交。不要删除 `system-audit` 历史。
- 真实测试分支已清理；线上 `main` 的内容没有被本阶段测试修改。

## 8. 合并 PR 后的编辑器旧基线修复（2026-12-26）

所有者合并 PR #3 后继续在后台编辑，保存时遇到：

```text
main 已有新的提交。请重新加载最新内容后再保存；你的本地编辑仍保留在编辑器中。
remoteHead=34cd26a34d66db6bcf7364bfb66eafb1733d420f
baseHead=757763704db20be502be80879f207c6c908a310d
```

原因：`7577637` 是刚被合并的 `admin-pending` 最后一个提交；`34cd26a` 是 `main` 上由 PR #3 产生的 merge commit（父提交包含 `7577637`）。编辑器仍拿着旧 `baseHead=7577637`，而服务端按最新 `main` 的 `34cd26a` 校验，旧 `assertBase` 直接拒绝。`7577637` 是 `34cd26a` 的祖先，且两者之间的 `config/`、`content/`、`public/` 完全一致；这次冲突是合并自己产生的 head 变化，不是内容分歧。

修复（后端）：

- 新增 `prepareOperationOnCurrentHead`（`backend/src/commits.ts`），在 `/api/validate` 与 `/api/operations` 使用：
  1. `baseHead === snapshot.head` 时走原路径；
  2. 否则调用 GitHub compare API 判断 `baseHead` 是否是当前工作区 head 的祖先；
  3. 是祖先时，以最新 snapshot 重新准备操作，并比较本次 `changes` 涉及的所有路径在 base/head 两端的 blob（`pathsUnchangedBetween`）都完全一致；
  4. 只有“祖先 + 改动路径无漂移”同时满足才允许在最新基线上继续保存；否则仍返回 409 并保留编辑器本地修改。
- 上传同样处理：旧 base 是当前 head 祖先且目标 `public/uploads/...` 路径未变化时接续最新 head；否则 409。
- `assertBase` 的冲突文案改为“工作区已有新的提交”，不再误说成 `main`；错误详情仍带 `remoteHead`/`baseHead` 便于定位。
- 没有禁用冲突保护：若旧基线不是祖先（真正的并发分叉）或本次要改的文件在中间被改过，仍会拒绝，不会覆盖。

验证：

- 本地 mock GitHub E2E 新增检查：草稿保存后模拟所有者合并 PR，旧编辑器仍用旧 `baseHead` 调 `/api/validate`，验证成功接续并返回预览；`pnpm test:phase6-7` **31/31 通过**。
- 真实 GitHub 上核对 `compare/7577637...34cd26a` 返回 `status=ahead`、`ahead_by=6`、`behind_by=0`、`merge_base_commit=7577637...`；`git diff 7577637 34cd26a -- config content public` 为空。因此这次具体基线的安全条件成立。
- 修复已部署到 Worker（版本 `49cbd217-75f6-4055-abf5-573cbe4f2494`，`/api/health` 为 `oauthConfigured:true`）。所有者可以保留当前编辑器内容，重新点击“校验并保存”提交；若已刷新页面，则恢复本地草稿后再提交。服务端会创建/更新新的 `admin-pending` PR，仍需所有者在 GitHub 手动合并。
