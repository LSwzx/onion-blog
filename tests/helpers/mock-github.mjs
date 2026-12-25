import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const CLIENT_ID = "mock-client-id";
const CLIENT_SECRET = "mock-client-secret";

function sha1(value) {
  return createHash("sha1").update(value).digest("hex");
}

async function readBody(request, maxBytes = 12 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error("mock request body too large");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Local GitHub App OAuth + Git Data API simulator.
 * It is intentionally in-memory and is never used by the production Worker.
 */
export async function createMockGitHub({ repoRoot, user = { id: 1001, login: "onion-admin", avatar_url: "" } }) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const branches = new Map();
  const oauthCodes = new Map();
  const tokens = new Map();
  const runsByHead = new Map();
  let currentUser = { ...user };
  let treeCounter = 0;
  let commitCounter = 0;
  let runCounter = 0;
  let server;

  function storeBlob(buffer) {
    const bytes = Buffer.from(buffer);
    const sha = sha1(bytes);
    blobs.set(sha, bytes);
    return sha;
  }

  function storeTree(map) {
    const serialized = [...map.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([filePath, sha]) => `${filePath}:${sha}`)
      .join("\n");
    const sha = sha1(`tree:${serialized}:${treeCounter}`);
    treeCounter += 1;
    trees.set(sha, new Map(map));
    return sha;
  }

  function createRun(commitSha) {
    const id = 9000 + runCounter;
    runCounter += 1;
    const run = {
      id,
      name: "Build and Deploy",
      head_sha: commitSha,
      status: "in_progress",
      conclusion: null,
      html_url: `https://github.example.invalid/actions/runs/${id}`,
      polls: 0,
      discoveryPolls: 0,
      autoSuccess: true,
    };
    const list = runsByHead.get(commitSha) ?? [];
    list.push(run);
    runsByHead.set(commitSha, list);
    return run;
  }

  function createCommit(treeSha, parentSha, message) {
    const sha = sha1(`commit:${treeSha}:${parentSha ?? ""}:${message}:${commitCounter}`);
    commitCounter += 1;
    commits.set(sha, {
      sha,
      tree: { sha: treeSha },
      message,
      parents: parentSha ? [{ sha: parentSha }] : [],
    });
    if (message.includes("content: publish article")) {
      createRun(sha);
    }
    return sha;
  }

  async function walk(directory, baseDirectory = directory) {
    const entries = [];
    let items;
    try {
      items = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      return entries;
    }
    for (const item of items) {
      const fullPath = path.join(directory, item.name);
      if (item.isDirectory()) {
        entries.push(...(await walk(fullPath, baseDirectory)));
      } else if (item.isFile()) {
        const relative = path.relative(baseDirectory, fullPath).split(path.sep).join("/");
        entries.push({ relative, fullPath });
      }
    }
    return entries;
  }

  async function seedRepository() {
    const map = new Map();
    for (const seedDirectory of ["config", "content", "public"]) {
      const absolute = path.join(repoRoot, seedDirectory);
      for (const file of await walk(absolute)) {
        const bytes = await fs.readFile(file.fullPath);
        map.set(`${seedDirectory}/${file.relative}`, storeBlob(bytes));
      }
    }
    const treeSha = storeTree(map);
    const head = createCommit(treeSha, null, "seed: local mock repository");
    branches.set("main", head);
  }

  function resolveBranchOrSha(value) {
    return branches.get(value) ?? value;
  }

  function listCommits(value, perPage) {
    const result = [];
    let cursor = resolveBranchOrSha(value);
    while (cursor && result.length < perPage) {
      const commit = commits.get(cursor);
      if (!commit) break;
      result.push({ sha: commit.sha, commit: { message: commit.message } });
      cursor = commit.parents[0]?.sha;
    }
    return result;
  }

  function commitFiles(changes, message) {
    const parent = branches.get("main");
    const parentCommit = commits.get(parent);
    const next = new Map(trees.get(parentCommit.tree.sha));
    for (const [filePath, content] of Object.entries(changes)) {
      if (content === null) {
        next.delete(filePath);
      } else {
        next.set(filePath, storeBlob(typeof content === "string" ? Buffer.from(content, "utf8") : Buffer.from(content)));
      }
    }
    const treeSha = storeTree(next);
    const sha = createCommit(treeSha, parent, message);
    branches.set("main", sha);
    return sha;
  }

  function json(response, status, body) {
    response.writeHead(status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    });
    response.end(JSON.stringify(body));
  }

  function redirect(response, location) {
    response.writeHead(302, { location, "cache-control": "no-store" });
    response.end();
  }

  function authorized(request) {
    const header = request.headers.authorization ?? "";
    if (!header.startsWith("Bearer ")) return null;
    return tokens.get(header.slice("Bearer ".length).trim()) ?? null;
  }

  async function handle(request, response) {
    const url = new URL(request.url, "http://127.0.0.1");
    const pathname = url.pathname;

    if (request.method === "GET" && pathname === "/login/oauth/authorize") {
      const clientId = url.searchParams.get("client_id");
      const redirectUri = url.searchParams.get("redirect_uri");
      const state = url.searchParams.get("state");
      const challenge = url.searchParams.get("code_challenge");
      const method = url.searchParams.get("code_challenge_method");
      if (clientId !== CLIENT_ID || !redirectUri || !state || !challenge || method !== "S256") {
        json(response, 400, { error: "invalid_request", error_description: "bad authorize request" });
        return;
      }
      const code = `mock-code-${randomUUID()}`;
      oauthCodes.set(code, {
        challenge,
        redirectUri,
        state,
        user: { ...currentUser },
      });
      const target = new URL(redirectUri);
      target.searchParams.set("code", code);
      target.searchParams.set("state", state);
      redirect(response, target.toString());
      return;
    }

    if (request.method === "POST" && pathname === "/login/oauth/access_token") {
      const body = new URLSearchParams((await readBody(request)).toString("utf8"));
      const code = body.get("code") ?? "";
      const record = oauthCodes.get(code);
      const verifier = body.get("code_verifier") ?? "";
      const challenge = createHash("sha256").update(verifier).digest("base64url");
      if (
        body.get("client_id") !== CLIENT_ID ||
        body.get("client_secret") !== CLIENT_SECRET ||
        !record ||
        body.get("redirect_uri") !== record.redirectUri ||
        challenge !== record.challenge
      ) {
        json(response, 400, { error: "bad_verification_code", error_description: "invalid OAuth exchange" });
        return;
      }
      oauthCodes.delete(code);
      const token = `mock-token-${randomUUID()}`;
      tokens.set(token, record.user);
      json(response, 200, {
        access_token: token,
        token_type: "bearer",
        scope: "repo",
        expires_in: 3600,
      });
      return;
    }

    if (request.method === "GET" && pathname === "/user") {
      const userRecord = authorized(request);
      if (!userRecord) {
        json(response, 401, { message: "Bad credentials" });
        return;
      }
      json(response, 200, userRecord);
      return;
    }

    const repoMatch = /^\/repos\/([^/]+)\/([^/]+)(\/.*)$/.exec(pathname);
    if (!repoMatch) {
      json(response, 404, { message: "Not Found" });
      return;
    }
    const repository = `${repoMatch[1]}/${repoMatch[2]}`;
    const suffix = repoMatch[3];
    if (repository !== "LSwzx/onion-blog") {
      json(response, 404, { message: "Repository not found" });
      return;
    }
    if (!authorized(request)) {
      json(response, 401, { message: "Bad credentials" });
      return;
    }

    if (request.method === "GET") {
      const refMatch = /^\/git\/ref\/heads\/(.+)$/.exec(suffix);
      if (refMatch) {
        const branch = decodeURIComponent(refMatch[1]);
        const head = branches.get(branch);
        if (!head) {
          json(response, 404, { message: "Not Found" });
          return;
        }
        json(response, 200, { ref: `refs/heads/${branch}`, object: { sha: head } });
        return;
      }

      const commitMatch = /^\/git\/commits\/([^/]+)$/.exec(suffix);
      if (commitMatch) {
        const commit = commits.get(decodeURIComponent(commitMatch[1]));
        if (!commit) {
          json(response, 404, { message: "Not Found" });
          return;
        }
        json(response, 200, commit);
        return;
      }

      const treeMatch = /^\/git\/trees\/([^/]+)$/.exec(suffix);
      if (treeMatch) {
        const tree = trees.get(decodeURIComponent(treeMatch[1]));
        if (!tree) {
          json(response, 404, { message: "Not Found" });
          return;
        }
        json(response, 200, {
          sha: decodeURIComponent(treeMatch[1]),
          tree: [...tree.entries()].map(([filePath, sha]) => ({
            path: filePath,
            mode: "100644",
            type: "blob",
            sha,
            size: blobs.get(sha)?.length ?? 0,
          })),
          truncated: false,
        });
        return;
      }

      const blobMatch = /^\/git\/blobs\/([^/]+)$/.exec(suffix);
      if (blobMatch) {
        const sha = decodeURIComponent(blobMatch[1]);
        const blob = blobs.get(sha);
        if (!blob) {
          json(response, 404, { message: "Not Found" });
          return;
        }
        json(response, 200, { sha, size: blob.length, encoding: "base64", content: blob.toString("base64") });
        return;
      }

      if (suffix === "/commits") {
        const branchOrSha = url.searchParams.get("sha") ?? "main";
        const perPage = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get("per_page") ?? "30", 10) || 30));
        json(response, 200, listCommits(branchOrSha, perPage));
        return;
      }

      if (suffix === "/actions/runs") {
        const headSha = url.searchParams.get("head_sha") ?? "";
        const list = runsByHead.get(headSha) ?? [];
        // The first query after a commit returns no runs, like a real
        // workflow that has not appeared in the API yet. The client must not
        // treat that single empty result as final.
        const visible = list.filter((run) => {
          if (run.discoveryPolls < 1) {
            run.discoveryPolls += 1;
            return false;
          }
          return true;
        });
        const runs = visible.map((run) => {
          if (run.status === "in_progress" && run.autoSuccess) {
            if (run.polls >= 1) {
              run.status = "completed";
              run.conclusion = "success";
            } else {
              run.polls += 1;
            }
          }
          return {
            id: run.id,
            name: run.name,
            head_sha: run.head_sha,
            status: run.status,
            conclusion: run.conclusion,
            html_url: run.html_url,
          };
        });
        json(response, 200, { total_count: runs.length, workflow_runs: runs });
        return;
      }
    }

    if (request.method === "POST" && suffix === "/git/blobs") {
      const body = JSON.parse((await readBody(request)).toString("utf8"));
      const bytes = body.encoding === "base64" ? Buffer.from(body.content, "base64") : Buffer.from(body.content, "utf8");
      json(response, 201, { sha: storeBlob(bytes) });
      return;
    }

    if (request.method === "POST" && suffix === "/git/trees") {
      const body = JSON.parse((await readBody(request)).toString("utf8"));
      const base = trees.get(body.base_tree);
      if (!base) {
        json(response, 422, { message: "base_tree does not exist" });
        return;
      }
      const next = new Map(base);
      for (const entry of body.tree ?? []) {
        if (entry.sha === null) {
          next.delete(entry.path);
        } else {
          if (!blobs.has(entry.sha)) {
            json(response, 422, { message: `unknown blob for ${entry.path}` });
            return;
          }
          next.set(entry.path, entry.sha);
        }
      }
      json(response, 201, { sha: storeTree(next) });
      return;
    }

    if (request.method === "POST" && suffix === "/git/commits") {
      const body = JSON.parse((await readBody(request)).toString("utf8"));
      if (!trees.has(body.tree) || !Array.isArray(body.parents) || typeof body.parents[0] !== "string") {
        console.error("mock invalid commit payload", {
          treeExists: trees.has(body.tree),
          tree: body.tree,
          parents: body.parents,
          message: body.message,
        });
        json(response, 422, { message: "invalid commit payload" });
        return;
      }
      const sha = createCommit(body.tree, body.parents[0], String(body.message ?? ""));
      json(response, 201, { sha });
      return;
    }

    if (request.method === "POST" && suffix === "/git/refs") {
      const body = JSON.parse((await readBody(request)).toString("utf8"));
      const prefix = "refs/heads/";
      if (typeof body.ref !== "string" || !body.ref.startsWith(prefix) || !commits.has(body.sha)) {
        json(response, 422, { message: "invalid ref payload" });
        return;
      }
      const branch = body.ref.slice(prefix.length);
      if (branches.has(branch)) {
        json(response, 422, { message: "Reference already exists" });
        return;
      }
      branches.set(branch, body.sha);
      json(response, 201, { ref: body.ref, object: { sha: body.sha } });
      return;
    }

    const patchRefMatch = /^\/git\/refs\/heads\/(.+)$/.exec(suffix);
    if (request.method === "PATCH" && patchRefMatch) {
      const branch = decodeURIComponent(patchRefMatch[1]);
      const body = JSON.parse((await readBody(request)).toString("utf8"));
      const commit = commits.get(body.sha);
      const current = branches.get(branch);
      if (!commit || !current) {
        json(response, 422, { message: "Reference does not exist" });
        return;
      }
      if (!body.force && commit.parents[0]?.sha !== current) {
        json(response, 422, { message: "Update is not a fast forward" });
        return;
      }
      branches.set(branch, body.sha);
      json(response, 200, { ref: `refs/heads/${branch}`, object: { sha: body.sha } });
      return;
    }

    json(response, 404, { message: "Not Found" });
  }

  await seedRepository();

  server = http.createServer((request, response) => {
    void handle(request, response).catch((error) => {
      console.error("mock GitHub handler failed:", error);
      if (!response.headersSent) {
        json(response, 500, { message: "mock failure" });
      } else {
        response.end();
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;

  return {
    url,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    get head() {
      return branches.get("main");
    },
    getBranchHead(branch) {
      return branches.get(branch) ?? null;
    },
    setUser(nextUser) {
      currentUser = { ...nextUser };
    },
    advanceMain(pathChanges, message) {
      return commitFiles(pathChanges, message);
    },
    fileAt(filePath, branch = "main", commitSha = null) {
      const head = commitSha ?? branches.get(branch);
      if (!head) return null;
      const commit = commits.get(head);
      const map = trees.get(commit?.tree.sha);
      const sha = map?.get(filePath);
      return sha ? (blobs.get(sha) ?? null) : null;
    },
    fileText(filePath, branch = "main", commitSha = null) {
      const bytes = this.fileAt(filePath, branch, commitSha);
      return bytes ? bytes.toString("utf8") : null;
    },
    listFiles(branch = "main") {
      const head = branches.get(branch);
      const commit = head ? commits.get(head) : null;
      return commit ? [...trees.get(commit.tree.sha).keys()] : [];
    },
    listCommits(branch = "main", perPage = 50) {
      return listCommits(branch, perPage);
    },
    async close() {
      if (!server) return;
      await new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
    },
  };
}
