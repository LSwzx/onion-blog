import type { AuditEvent, AuditListResult } from "../../shared/admin-contract";
import type { AdminState } from "./admin-state";
import type { Env } from "./env";
import { GitHubClient, GitHubError } from "./github";

type StateStub = DurableObjectStub<AdminState>;

export function createAuditEvent(event: Omit<AuditEvent, "id" | "time"> & Partial<Pick<AuditEvent, "id" | "time">>): AuditEvent {
  return {
    id: event.id ?? crypto.randomUUID(),
    time: event.time ?? new Date().toISOString(),
    actorGitHubId: event.actorGitHubId,
    actorLogin: event.actorLogin,
    action: event.action,
    objectType: event.objectType,
    objectId: event.objectId,
    result: event.result,
    ...(event.commitSha ? { commitSha: event.commitSha } : {}),
    ...(event.requestId ? { requestId: event.requestId } : {}),
    ...(event.errorCode ? { errorCode: event.errorCode } : {}),
  };
}

export async function enqueueAudit(state: StateStub, event: AuditEvent): Promise<void> {
  await state.enqueueAudit(event.id, JSON.stringify(event), Date.now());
}

function auditPathFor(time: string): string {
  const date = time.slice(0, 10);
  return `audit/${date.slice(0, 4)}/${date.slice(5, 7)}/${date}.jsonl`;
}

async function getOrCreateAuditHead(github: GitHubClient, env: Env): Promise<string> {
  try {
    return await github.getBranchHead(env.AUDIT_BRANCH);
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) {
      const mainHead = await github.getBranchHead(env.GITHUB_BRANCH);
      await github.createBranchRef(env.AUDIT_BRANCH, mainHead);
      return mainHead;
    }
    throw error;
  }
}

/**
 * Append pending audit events to the non-deployed `system-audit` branch.
 * Duplicate ids already present in the branch are skipped, so a crash after
 * the GitHub ref update but before the outbox acknowledgement is recoverable.
 */
export async function flushAudit(
  env: Env,
  github: GitHubClient,
  state: StateStub,
  limit = 40,
): Promise<{ flushed: number; persisted: boolean }> {
  const pending = await state.getPendingAudit(limit);
  if (pending.length === 0) {
    return { flushed: 0, persisted: true };
  }

  const ids = pending.map((row) => row.id);
  try {
    const events = pending
      .map((row) => {
        try {
          return JSON.parse(row.eventJson) as AuditEvent;
        } catch {
          return null;
        }
      })
      .filter((event): event is AuditEvent => Boolean(event?.id && event.time));

    if (events.length !== pending.length) {
      // A malformed outbox row should not block every later audit event.
      await state.acknowledgeAudit(ids);
      return { flushed: 0, persisted: false };
    }

    const head = await getOrCreateAuditHead(github, env);
    const commit = await github.getCommit(head);
    const tree = await github.getTree(commit.tree.sha);
    const entries = new Map(
      tree.tree
        .filter((entry) => entry.type === "blob" && entry.path.startsWith("audit/"))
        .map((entry) => [entry.path, entry.sha]),
    );

    const groups = new Map<string, AuditEvent[]>();
    for (const event of events) {
      const filePath = auditPathFor(event.time);
      const list = groups.get(filePath) ?? [];
      list.push(event);
      groups.set(filePath, list);
    }

    const changes: Array<{ path: string; sha: string }> = [];
    let appended = 0;

    for (const [filePath, groupEvents] of groups) {
      const existing = entries.get(filePath) ? await github.getBlobText(entries.get(filePath)!) : "";
      const knownIds = new Set(
        existing
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            try {
              return (JSON.parse(line) as { id?: unknown }).id;
            } catch {
              return null;
            }
          })
          .filter((id): id is string => typeof id === "string"),
      );

      const newEvents = groupEvents.filter((event) => !knownIds.has(event.id));
      if (newEvents.length === 0) {
        continue;
      }
      const text = `${existing.replace(/\s*$/, "") ? `${existing.replace(/\s*$/, "")}\n` : ""}${newEvents
        .map((event) => JSON.stringify(event))
        .join("\n")}\n`;
      const blob = await github.createBlob(text, "utf-8");
      changes.push({ path: filePath, sha: blob });
      appended += newEvents.length;
    }

    if (changes.length > 0) {
      const newTree = await github.createTree(
        commit.tree.sha,
        changes.map((change) => ({ path: change.path, sha: change.sha, mode: "100644", type: "blob" })),
      );
      const newCommit = await github.createCommit(
        head,
        newTree,
        `audit: append ${appended} event${appended === 1 ? "" : "s"}`,
      );
      await github.updateBranchRef(newCommit, env.AUDIT_BRANCH);
    }

    await state.acknowledgeAudit(ids);
    return { flushed: appended, persisted: true };
  } catch (error) {
    await state.markAuditAttempts(ids).catch(() => undefined);
    console.error(
      "Audit flush failed",
      error instanceof GitHubError
        ? `GitHub ${error.status}: ${error.apiMessage}`
        : error instanceof Error
          ? error.message
          : "unknown",
    );
    return { flushed: 0, persisted: false };
  }
}

export async function recordAudit(
  env: Env,
  github: GitHubClient,
  state: StateStub,
  event: AuditEvent,
): Promise<boolean> {
  await enqueueAudit(state, event);
  const result = await flushAudit(env, github, state);
  return result.persisted;
}

export async function readAuditEvents(
  github: GitHubClient,
  env: Env,
  limit = 100,
): Promise<AuditListResult> {
  let head: string;
  try {
    head = await github.getBranchHead(env.AUDIT_BRANCH);
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) {
      return { events: [], branchAvailable: false };
    }
    throw error;
  }

  const commit = await github.getCommit(head);
  const tree = await github.getTree(commit.tree.sha);
  const paths = tree.tree
    .filter((entry) => entry.type === "blob" && /^audit\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\.jsonl$/.test(entry.path))
    .sort((a, b) => b.path.localeCompare(a.path));
  const events: AuditEvent[] = [];
  const seen = new Set<string>();

  for (const entry of paths) {
    if (events.length >= limit) {
      break;
    }
    const text = await github.getBlobText(entry.sha);
    for (const line of text.split(/\r?\n/).reverse()) {
      if (!line.trim()) {
        continue;
      }
      try {
        const event = JSON.parse(line) as AuditEvent;
        if (typeof event.id === "string" && !seen.has(event.id)) {
          seen.add(event.id);
          events.push(event);
        }
      } catch {
        // Ignore malformed historical lines rather than taking down the UI.
      }
      if (events.length >= limit) {
        break;
      }
    }
  }

  return { events, branchAvailable: true };
}
