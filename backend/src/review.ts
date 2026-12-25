import type { AdminSnapshot, PendingReview } from "../../shared/admin-contract";
import { GitHubClient, GitHubError, type PullRequestSummary } from "./github";
import { loadSnapshot } from "./repository";

export const PENDING_BRANCH = "admin-pending";

export interface ActiveReview {
  branch: string;
  head: string;
  pullRequest: PullRequestSummary | null;
}

function isNotFound(error: unknown): boolean {
  return error instanceof GitHubError && error.status === 404;
}

async function branchHeadOrNull(github: GitHubClient, branch: string): Promise<string | null> {
  try {
    return await github.getBranchHead(branch);
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    throw error;
  }
}

export function pendingReviewInfo(review: ActiveReview): PendingReview {
  return {
    branch: review.branch,
    pullRequestNumber: review.pullRequest?.number ?? null,
    pullRequestUrl: review.pullRequest?.html_url ?? null,
  };
}

/**
 * Finds the single review branch used by the console. Once its pull request
 * has been merged, the branch is cleaned up so the next save starts from main.
 * The console itself never writes to main.
 */
export async function getActiveReview(github: GitHubClient): Promise<ActiveReview | null> {
  const head = await branchHeadOrNull(github, PENDING_BRANCH);
  if (!head) {
    return null;
  }

  const pullRequests = await github.listPullRequestsForHead(PENDING_BRANCH);
  const open = pullRequests.find(
    (pullRequest) => pullRequest.state === "open" && pullRequest.head.ref === PENDING_BRANCH,
  );
  if (open) {
    return { branch: PENDING_BRANCH, head, pullRequest: open };
  }

  const mergedForThisHead = pullRequests.find(
    (pullRequest) => pullRequest.merged_at !== null && pullRequest.head.sha === head,
  );
  if (mergedForThisHead) {
    try {
      await github.deleteBranchRef(PENDING_BRANCH);
    } catch (error) {
      if (!isNotFound(error)) {
        throw error;
      }
    }
    return null;
  }

  // A branch may exist before its PR is created (or after a PR was closed
  // without merging). Keep reading it as pending; the UI will say that there
  // is no open PR link rather than silently treating it as main.
  return { branch: PENDING_BRANCH, head, pullRequest: null };
}

export async function loadWorkspaceSnapshot(github: GitHubClient): Promise<AdminSnapshot> {
  const review = await getActiveReview(github);
  if (!review) {
    return loadSnapshot(github, github.branch);
  }
  const snapshot = await loadSnapshot(github, review.branch);
  return { ...snapshot, pendingReview: pendingReviewInfo(review) };
}

/**
 * Ensures the review branch has an open pull request. All later console saves
 * append to the same branch and therefore update this same PR until it is
 * merged by the repository owner.
 */
export async function ensureReviewPullRequest(
  github: GitHubClient,
  summary: string,
): Promise<PullRequestSummary> {
  const pullRequests = await github.listPullRequestsForHead(PENDING_BRANCH);
  const open = pullRequests.find(
    (pullRequest) => pullRequest.state === "open" && pullRequest.head.ref === PENDING_BRANCH,
  );
  if (open) {
    return open;
  }

  return await github.createPullRequest({
    head: PENDING_BRANCH,
    title: "后台修改待审核（Onion Blog）",
    body: [
      "此 PR 由 Onion Blog 管理后台创建。**在合并前，main 分支和线上站点都不会变化。**",
      "",
      "请在 GitHub 上审核并手动合并这个 PR。合并后 GitHub Pages workflow 会部署线上版本；未合并时继续在后台保存，会追加到同一分支和这个 PR。",
      "",
      `本次改动：${summary}`,
      "",
      "审计记录位于独立的 `system-audit` 分支；不要把审计分支当作内容审核 PR 合并。",
    ].join("\n"),
  });
}
