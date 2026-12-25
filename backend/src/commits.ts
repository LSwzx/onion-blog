import type { PreparedChange } from "./operations";
import { GitHubError, GitHubClient, appendOperationTrailer, messageHasOperation } from "./github";
import { HttpError, bytesToBase64 } from "./http";
import { assertAllowedRepoPath } from "./operations";

/**
 * One atomic Git Data API commit: blobs -> tree -> commit -> fast-forward ref
 * update. A remote head that moved since the editor loaded is never forced.
 */
export async function commitPreparedChanges(
  github: GitHubClient,
  baseHead: string,
  changes: PreparedChange[],
  message: string,
  operationId: string,
): Promise<string> {
  const latestHead = await github.getBranchHead();
  if (latestHead !== baseHead) {
    throw new HttpError(409, "CONFLICT", "main 已在你保存期间更新，请重新加载后再提交。", {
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
    await github.updateBranchRef(newCommit);
  } catch (error) {
    if (error instanceof GitHubError && (error.status === 409 || error.status === 422)) {
      throw new HttpError(
        409,
        "CONFLICT",
        "GitHub 拒绝了更新：main 已有新提交。请重新加载后再保存，系统不会强制覆盖远端。",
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
): Promise<{ commitSha: string; message: string; newHead: string } | null> {
  const commits = await github.listCommits(github.branch, 30);
  const found = commits.find((commit) => messageHasOperation(commit.message, operationId));
  if (!found) {
    return null;
  }
  const currentHead = await github.getBranchHead();
  return {
    commitSha: found.sha,
    message: found.message.replace(/\n*Onion-Operation:[^\n]*\s*$/u, "").trimEnd(),
    newHead: currentHead,
  };
}
