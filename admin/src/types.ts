import type { AdminSnapshot, ConfigName, PendingReview, SessionInfo } from "../../shared/admin-contract";

export interface CommitEvent {
  commitSha: string;
  newHead: string;
  message: string;
  pendingReview?: PendingReview;
}

export interface ViewProps {
  snapshot: AdminSnapshot;
  session: SessionInfo;
  publicBase: string;
  navigate: (hash: string) => void;
  refresh: () => Promise<void>;
  onCommitted: (event: CommitEvent) => Promise<void> | void;
}

export function configData<T = Record<string, unknown>>(
  snapshot: AdminSnapshot,
  name: ConfigName,
): T {
  return snapshot.configs.find((file) => file.name === name)?.data as unknown as T;
}

export function publicSiteBase(snapshot: AdminSnapshot): string {
  const site = configData<{ url?: string; base?: string }>(snapshot, "site");
  try {
    return new URL(site.base ?? "/", site.url ?? window.location.origin).href;
  } catch {
    return window.location.origin + "/";
  }
}
