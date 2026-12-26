import type { AdminSnapshot, OperationRequest } from "../../shared/admin-contract";
import type { PreparedChange, PreparedOperation } from "./operations";
import { GitHubError, GitHubClient, appendOperationTrailer, messageHasOperation } from "./github";
import { HttpError, bytesToBase64 } from "./http";
import { assertAllowedRepoPath, prepareOperation } from "./operations";
import { PENDING_BRANCH } from "./review";

/**
 * Prepares an operation against the current workspace head. When the editor's
 * baseline is older (for example, right after its admin-pending PR was merged),
 * a stale baseline can be advanced without user action only when the old head
 * is an ancestor of the current workspace head and none of the paths touched
 * by this operation changed in between. Otherwise callers still get the
 * normal 409 conflict and keep the local edits in the browser.
 */
export async function prepareOperationOnCurrentHead(
  github: GitHubClient,
  operation: OperationRequest,
  snapshot: AdminSnapshot,
  actorId: number,
  operationId: string,
): Promise<PreparedOperation> {
  if (operation.baseHead === snapshot.head) {
    return prepareOperation(operation, snapshot, actorId, operationId);
  }

  let canAdvanceBaseline = false;
  try {
    canAdvanceBaseline = await github.isAncestor(operation.baseHead, snapshot.head);
  } catch {
    // If GitHub cannot answer the history question (rate limit/network), fall
    // through to the normal conflict path instead of risking an overwrite.
  }
  if (!canAdvanceBaseline) {
    return prepareOperation(operation, snapshot, actorId, operationId);
  }

  const rebased = { ...operation, baseHead: snapshot.head } as OperationRequest;
  const prepared = prepareOperation(rebased, snapshot, actorId, operationId);
  if (
    !(await github.pathsUnchangedBetween(
      operation.baseHead,
      snapshot.head,
      prepared.changes.map((change) => change.path),
    ))
  ) {
    throw new HttpError(
      409,
      "CONFLICT",
      "工作区已有新提交，且本次要修改的文件在旧基线之后发生过变化。请重新加载最新内容后再保存；你的本地编辑仍保留在编辑器中。",
      {
        retryable: false,
        details: [`remoteHead=${snapshot.head}`, `baseHead=${operation.baseHead}`],
      },
    );
  }
  return prepared;
}

/**
 * One atomic Git Data API commit: blobs -> tree -> commit -> non-forced ref
 * update on the review branch. The first save of a review batch creates the
 * branch after the commit is built; subsequent saves fast-forward it. Main is
 * never updated here — only a repository owner can merge the review PR.
 */
export async function commitPreparedChanges(
  github: GitHubClient,
  baseHead: string,
  changes: PreparedChange[],
  message: string,
  operationId: string,
  options: { branch?: string; createBranch?: boolean } = {},
): Promise<string> {
  const targetBranch = options.branch ?? github.branch;
  const targetGitHub =
    targetBranch === github.branch ? github : github.withBranch(targetBranch);
  const latestHead = options.createBranch ? baseHead : await targetGitHub.getBranchHead();
  if (latestHead !== baseHead) {
    throw new HttpError(409, "CONFLICT", "工作区已在你保存期间更新，请重新加载后再提交。", {
      retryable: false,
      details: [`remoteHead=${latestHead}`, `baseHead=${baseHead}`],
    });
  }

  const baseCommit = await github.getCommit(baseHead);
  const tree: Array<{ path: string; sha: string | null; mode?: string; type?: string }> = [];

  for (const change of changes) {
    assertAllowedRepoPath(change.path);
    if (change.content === null) {
      tree.push({ path: change.path, sha: null, mode: "100644", type: "blob" });
    } else if (typeof change.content === "string") {
      const sha = await github.createBlob(change.content, "utf-8");
      tree.push({ path: change.path, sha, mode: "100644", type: "blob" });
    } else {
      const sha = await github.createBlob(bytesToBase64(change.content), "base64");
      tree.push({ path: change.path, sha, mode: "100644", type: "blob" });
    }
  }

  const newTree = await github.createTree(baseCommit.tree.sha, tree);
  const newCommit = await github.createCommit(
    baseHead,
    newTree,
    appendOperationTrailer(message, operationId),
  );

  try {
    if (options.createBranch) {
      await github.createBranchRef(targetBranch, newCommit);
    } else {
      await targetGitHub.updateBranchRef(newCommit);
    }
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 409 || error.status === 422)) {
      throw new HttpError(
        409,
        "CONFLICT",
        "GitHub 拒绝了更新：待审核分支已有新提交。请重新加载后再保存，系统不会强制覆盖远端。",
        { retryable: false },
      );
    }
    throw error;
  }

  return newCommit;
}

export async function findRecoverableOperation(
  github: GitHubClient,
  operationId: string,
): Promise<{ commitSha: string; message: string; newHead: string; branch: string } | null> {
  for (const branch of [PENDING_BRANCH, github.branch]) {
    let currentHead: string;
    try {
      currentHead = await github.getBranchHead(branch);
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) {
        continue;
      }
      throw error;
    }
    const commits = await github.listCommits(branch, 30);
    const found = commits.find((commit) => messageHasOperation(commit.message, operationId));
    if (found) {
      return {
        commitSha: found.sha,
        message: found.message.replace(/\n*Onion-Operation:[^\n]*\s*$/u, "").trimEnd(),
        newHead: currentHead,
        branch,
      };
    }
  }
  return null;
}
