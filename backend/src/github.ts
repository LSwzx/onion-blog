const API_VERSION = "2026-03-10";
const MAX_ATTEMPTS = 3;

export class GitHubError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly apiMessage: string;
  readonly rateLimited: boolean;

  constructor(status: number, apiMessage: string, retryable = false, rateLimited = false) {
    super(`GitHub API 请求失败（${status}）：${apiMessage}`);
    this.name = "GitHubError";
    this.status = status;
    this.retryable = retryable;
    this.apiMessage = apiMessage;
    this.rateLimited = rateLimited;
  }
}

export interface GitCommit {
  sha: string;
  tree: { sha: string };
  message: string;
  parents: Array<{ sha: string }>;
}

export interface GitTreeEntry {
  path: string;
  mode: string;
  type: string;
  sha: string;
  size?: number;
}

export interface GitTree {
  sha: string;
  tree: GitTreeEntry[];
  truncated: boolean;
}

export interface TreeChange {
  path: string;
  /** `null` deletes the path, `string` is a blob SHA. */
  sha: string | null;
  mode?: string;
  type?: string;
}

export interface GitBlobResponse {
  sha: string;
}

export interface GitHubResponse<T> {
  status: number;
  data: T;
  headers: Headers;
}

export interface PullRequestSummary {
  number: number;
  state: "open" | "closed";
  merged_at: string | null;
  html_url: string;
  title: string;
  head: { ref: string; sha: string };
  base: { ref: string };
}

export interface GitHubOptions {
  token: string;
  repository: string;
  apiBase?: string;
  branch?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function integerHeader(headers: Headers, name: string): number | null {
  const value = headers.get(name);
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Small typed GitHub REST client. Tokens are only ever placed in the
 * Authorization header; errors and thrown messages deliberately omit it.
 */
export class GitHubClient {
  private readonly token: string;
  private readonly repository: string;
  private readonly apiBase: string;
  readonly branch: string;

  constructor(options: GitHubOptions) {
    this.token = options.token;
    this.repository = options.repository.replace(/^\/+|\/+$/g, "");
    this.apiBase = (options.apiBase ?? "https://api.github.com").replace(/\/+$/, "");
    this.branch = options.branch ?? "main";
  }

  get repositoryPublicName(): string {
    return this.repository;
  }

  withBranch(branch: string): GitHubClient {
    return new GitHubClient({
      token: this.token,
      repository: this.repository,
      apiBase: this.apiBase,
      branch,
    });
  }

  private async request<T>(
    method: string,
    path: string,
    options: { body?: unknown; retry?: boolean; accept?: string } = {},
  ): Promise<GitHubResponse<T>> {
    const url = `${this.apiBase}${path}`;
    const retry = options.retry ?? method !== "PATCH";
    let lastError: unknown;

    for (let attempt = 0; attempt < (retry ? MAX_ATTEMPTS : 1); attempt += 1) {
      let response: Response;
      try {
        response = await fetch(url, {
          method,
          headers: {
            accept: options.accept ?? "application/vnd.github+json",
            authorization: `Bearer ${this.token}`,
            "x-github-api-version": API_VERSION,
            "user-agent": "onion-blog-admin",
            ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });
      } catch (error) {
        lastError = error;
        if (!retry || attempt + 1 >= MAX_ATTEMPTS) {
          throw new GitHubError(0, "网络请求失败", true);
        }
        await sleep(200 * 2 ** attempt);
        continue;
      }

      if (response.ok) {
        if (response.status === 204) {
          return { status: response.status, data: undefined as T, headers: response.headers };
        }
        const data = (await response.json()) as T;
        return { status: response.status, data, headers: response.headers };
      }

      let apiMessage = response.statusText || "Unknown error";
      try {
        const payload = (await response.json()) as { message?: unknown };
        if (typeof payload.message === "string") {
          apiMessage = payload.message;
        }
      } catch {
        // Keep the HTTP status text when GitHub did not return JSON.
      }

      const remaining = integerHeader(response.headers, "x-ratelimit-remaining");
      const reset = integerHeader(response.headers, "x-ratelimit-reset");
      const retryAfter = integerHeader(response.headers, "retry-after");
      const rateLimited =
        response.status === 429 ||
        (response.status === 403 && (remaining === 0 || apiMessage.toLowerCase().includes("rate limit")));
      const retryable = rateLimited || response.status >= 500;

      if (retry && retryable && attempt + 1 < MAX_ATTEMPTS) {
        let waitMs = 200 * 2 ** attempt;
        if (retryAfter !== null) {
          waitMs = retryAfter * 1000;
        } else if (remaining === 0 && reset !== null) {
          waitMs = Math.max(0, reset * 1000 - Date.now());
        }
        // A long primary-limit reset is surfaced to the caller instead of
        // holding a request open; the browser shows a retryable error.
        if (waitMs <= 4_000) {
          await sleep(waitMs);
          continue;
        }
      }

      lastError = new GitHubError(response.status, apiMessage, retryable, rateLimited);
      throw lastError;
    }

    throw lastError instanceof Error ? lastError : new GitHubError(0, "未知 GitHub 错误", true);
  }

  private repoPath(suffix: string): string {
    return `/repos/${this.repository}${suffix}`;
  }

  private branchPath(prefix: string, branch: string): string {
    return `${prefix}${branch.split("/").map(encodeURIComponent).join("/")}`;
  }

  async getBranchHead(branch = this.branch): Promise<string> {
    const response = await this.request<{ object: { sha: string } }>(
      "GET",
      this.repoPath(this.branchPath("/git/ref/heads/", branch)),
    );
    return response.data.object.sha;
  }

  async getCommit(sha: string): Promise<GitCommit> {
    return (await this.request<GitCommit>("GET", this.repoPath(`/git/commits/${encodeURIComponent(sha)}`))).data;
  }

  async getTree(sha: string, recursive = true): Promise<GitTree> {
    const response = await this.request<GitTree>(
      "GET",
      this.repoPath(`/git/trees/${encodeURIComponent(sha)}${recursive ? "?recursive=1" : ""}`),
    );
    return response.data;
  }

  async getBlobBytes(sha: string): Promise<Uint8Array> {
    const response = await this.request<{ content: string; encoding: string }>(
      "GET",
      this.repoPath(`/git/blobs/${encodeURIComponent(sha)}`),
    );
    if (response.data.encoding !== "base64") {
      throw new GitHubError(502, "GitHub Blob 编码不是 base64", true);
    }
    const binary = atob(response.data.content.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  async getBlobText(sha: string): Promise<string> {
    return new TextDecoder().decode(await this.getBlobBytes(sha));
  }

  async createBlob(content: string, encoding: "utf-8" | "base64" = "utf-8"): Promise<string> {
    const response = await this.request<GitBlobResponse>(
      "POST",
      this.repoPath("/git/blobs"),
      { body: { content, encoding } },
    );
    return response.data.sha;
  }

  async createTree(baseTree: string, tree: TreeChange[]): Promise<string> {
    const response = await this.request<{ sha: string }>(
      "POST",
      this.repoPath("/git/trees"),
      {
        body: {
          base_tree: baseTree,
          tree: tree.map((entry) => ({
            path: entry.path,
            mode: entry.mode ?? "100644",
            type: entry.type ?? "blob",
            sha: entry.sha,
          })),
        },
      },
    );
    return response.data.sha;
  }

  async createCommit(parentSha: string, treeSha: string, message: string): Promise<string> {
    const response = await this.request<{ sha: string }>(
      "POST",
      this.repoPath("/git/commits"),
      { body: { message, tree: treeSha, parents: [parentSha] } },
    );
    return response.data.sha;
  }

  async updateBranchRef(newSha: string, branch = this.branch): Promise<void> {
    await this.request(
      "PATCH",
      this.repoPath(this.branchPath("/git/refs/heads/", branch)),
      { body: { sha: newSha, force: false }, retry: false },
    );
  }

  async createBranchRef(branch: string, sha: string): Promise<void> {
    await this.request(
      "POST",
      this.repoPath("/git/refs"),
      { body: { ref: `refs/heads/${branch}`, sha } },
    );
  }

  async deleteBranchRef(branch: string): Promise<void> {
    await this.request("DELETE", this.repoPath(this.branchPath("/git/refs/heads/", branch)));
  }

  async listPullRequestsForHead(branch: string): Promise<PullRequestSummary[]> {
    const owner = this.repository.split("/")[0] ?? "";
    const query = new URLSearchParams({
      state: "all",
      head: `${owner}:${branch}`,
      base: this.branch,
      per_page: "20",
    });
    return (
      await this.request<PullRequestSummary[]>("GET", this.repoPath(`/pulls?${query.toString()}`))
    ).data;
  }

  async createPullRequest(input: {
    head: string;
    title: string;
    body: string;
  }): Promise<PullRequestSummary> {
    return (
      await this.request<PullRequestSummary>("POST", this.repoPath("/pulls"), {
        body: { ...input, base: this.branch },
      })
    ).data;
  }

  async listCommits(branch = this.branch, perPage = 20): Promise<Array<{ sha: string; message: string }>> {
    const response = await this.request<
      Array<{ sha: string; commit: { message: string } }>
    >(
      "GET",
      this.repoPath(`/commits?sha=${encodeURIComponent(branch)}&per_page=${perPage}`),
    );
    return response.data.map((commit) => ({ sha: commit.sha, message: commit.commit.message }));
  }

  /**
   * Uses GitHub's compare API to tell whether `ancestorSha` is already part of
   * `descendantSha`'s history. The API is only called for stale saves, not on
   * the normal editor load path.
   */
  async isAncestor(ancestorSha: string, descendantSha: string): Promise<boolean> {
    if (ancestorSha === descendantSha) {
      return true;
    }
    try {
      const response = await this.request<{ status: string }>(
        "GET",
        this.repoPath(`/compare/${encodeURIComponent(ancestorSha)}...${encodeURIComponent(descendantSha)}`),
      );
      return response.data.status === "ahead" || response.data.status === "identical";
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) {
        return false;
      }
      throw error;
    }
  }

  /**
   * True when every path has the same blob (or is absent) at both commits.
   * Used to allow a stale editor baseline after its pending PR was merged:
   * moving a change from the old merged head onto main is safe only when the
   * files involved have not changed on main since that baseline.
   */
  async pathsUnchangedBetween(ancestorSha: string, descendantSha: string, paths: string[]): Promise<boolean> {
    if (ancestorSha === descendantSha || paths.length === 0) {
      return true;
    }
    const [ancestorCommit, descendantCommit] = await Promise.all([
      this.getCommit(ancestorSha),
      this.getCommit(descendantSha),
    ]);
    const [ancestorTree, descendantTree] = await Promise.all([
      this.getTree(ancestorCommit.tree.sha),
      this.getTree(descendantCommit.tree.sha),
    ]);
    if (ancestorTree.truncated || descendantTree.truncated) {
      return false;
    }
    const ancestorEntries = new Map(ancestorTree.tree.map((entry) => [entry.path, entry.sha]));
    const descendantEntries = new Map(descendantTree.tree.map((entry) => [entry.path, entry.sha]));
    return paths.every(
      (filePath) =>
        (ancestorEntries.get(filePath) ?? null) === (descendantEntries.get(filePath) ?? null),
    );
  }

  async getWorkflowRunsForHead(sha: string): Promise<
    Array<{
      id: number;
      status: string;
      conclusion: string | null;
      html_url: string;
      name?: string;
    }>
  > {
    const response = await this.request<{
      workflow_runs: Array<{
        id: number;
        status: string;
        conclusion: string | null;
        html_url: string;
        name?: string;
      }>;
    }>(
      "GET",
      this.repoPath(`/actions/runs?head_sha=${encodeURIComponent(sha)}&per_page=5`),
    );
    return response.data.workflow_runs ?? [];
  }
}

export function operationTrailer(operationId: string): string {
  return `Onion-Operation: ${operationId}`;
}

export function messageHasOperation(message: string, operationId: string): boolean {
  return message.split(/\r?\n/).some((line) => line.trim() === operationTrailer(operationId));
}

export function appendOperationTrailer(message: string, operationId: string): string {
  return `${message.trimEnd()}\n\n${operationTrailer(operationId)}`;
}

export function stripOperationTrailer(message: string): string {
  return message.replace(/\n*Onion-Operation:[^\n]*\s*$/u, "").trimEnd();
}
