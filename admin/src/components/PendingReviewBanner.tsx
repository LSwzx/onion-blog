import type { AdminSnapshot } from "../../../shared/admin-contract";
import { Notice } from "./UI";

export function PendingReviewBanner({ snapshot }: { snapshot: AdminSnapshot }) {
  const pending = snapshot.pendingReview;
  if (!pending) return null;

  const compareUrl = `https://github.com/${snapshot.repository}/compare/main...${pending.branch}?expand=1`;
  return (
    <div className="review-banner">
      <Notice tone="info">
        <div>
          <strong>待审核改动，尚未上线。</strong> 后台保存只会追加到待审核分支{" "}
          <code>{pending.branch}</code>；你手动合并前，<code>main</code> 和线上站点均不会变化。
        </div>
        <div className="review-banner__action">
          {pending.pullRequestUrl ? (
            <a href={pending.pullRequestUrl} target="_blank" rel="noreferrer">
              在 GitHub 审核并合并 PR #{pending.pullRequestNumber}
            </a>
          ) : (
            <a href={compareUrl} target="_blank" rel="noreferrer">
              在 GitHub 打开待审核分支并创建 PR
            </a>
          )}
        </div>
        <div className="form-hint">在 GitHub 合并后刷新此页面，即可看到已发布到 main 的内容与新的编辑基线。</div>
      </Notice>
    </div>
  );
}
