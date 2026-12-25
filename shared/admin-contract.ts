export const CONFIG_NAMES = [
  "site",
  "profile",
  "homepage",
  "theme",
  "social",
  "footer",
  "seo",
  "comments",
] as const;

export type ConfigName = (typeof CONFIG_NAMES)[number];
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export const CONFIG_LABELS: Record<ConfigName, string> = {
  site: "站点信息",
  profile: "个人资料",
  homepage: "首页内容",
  theme: "外观主题",
  social: "社交账号",
  footer: "页脚",
  seo: "SEO",
  comments: "评论系统",
};

export interface PostData {
  title: string;
  date: string;
  updated?: string;
  description: string;
  category: string;
  tags: string[];
  status: "draft" | "published";
  cover: string;
  seoTitle?: string;
  seoDescription?: string;
  sample: boolean;
}

export interface PostRecord {
  id: string;
  path: string;
  data: PostData;
  body: string;
}

export interface ProjectData {
  id: string;
  name: string;
  description: string;
  cover: string;
  techStack: string[];
  github: string;
  demo: string;
  featured: boolean;
  hasDetailPage: boolean;
  sortOrder: number;
  sample: boolean;
}

export interface ProjectRecord {
  id: string;
  path: string;
  detailPath: string | null;
  data: ProjectData;
  detail: string;
}

export interface FriendGroup {
  id: string;
  name: string;
  description: string;
  order: number;
}

export interface FriendItem {
  id: string;
  name: string;
  url: string;
  description: string;
  logo: string;
  favicon: string;
  group: string;
  order: number;
}

export interface FriendsData {
  demo: boolean;
  groups: FriendGroup[];
  items: FriendItem[];
}

export interface NavigationGroup {
  id: string;
  name: string;
  description: string;
  order: number;
}

export interface NavigationItem {
  id: string;
  name: string;
  url: string;
  icon: string;
  description: string;
  keywords: string[];
  group: string;
  order: number;
}

export interface NavigationData {
  demo: boolean;
  groups: NavigationGroup[];
  items: NavigationItem[];
}

export type TrashKind =
  | "post"
  | "project"
  | "friend-group"
  | "friend-item"
  | "navigation-group"
  | "navigation-item";

export interface TrashRecord {
  id: string;
  kind: TrashKind;
  module: "posts" | "projects" | "friends" | "navigation";
  title: string;
  originalPath: string;
  deletedAt: string;
  deletedBy: number;
  payload: JsonValue;
}

export interface AdminConfigFile {
  name: ConfigName;
  path: string;
  data: JsonValue;
}

export interface PendingReview {
  branch: string;
  pullRequestNumber: number | null;
  pullRequestUrl: string | null;
}

export interface AdminSnapshot {
  head: string;
  branch: string;
  repository: string;
  loadedAt: string;
  configs: AdminConfigFile[];
  posts: PostRecord[];
  projects: ProjectRecord[];
  friends: FriendsData;
  navigation: NavigationData;
  trash: TrashRecord[];
  pendingReview?: PendingReview;
}

export interface AdminUser {
  id: number;
  login: string;
  avatarUrl: string;
}

export interface SessionInfo {
  user: AdminUser;
  csrfToken: string;
  expiresAt: string;
  repository: string;
  branch: string;
}

export interface OperationSuccess {
  operationId: string;
  commitSha: string;
  newHead: string;
  message: string;
  changes: string[];
  auditQueued: boolean;
  pendingReview?: PendingReview;
}

export interface OperationPreview {
  commitMessage: string;
  summary: string;
  changes: string[];
}

export type OperationRequest =
  | {
      kind: "post.save";
      id: string;
      data: PostData;
      body: string;
      baseHead: string;
    }
  | { kind: "post.delete"; id: string; baseHead: string }
  | {
      kind: "project.save";
      id: string;
      data: ProjectData;
      detail: string;
      baseHead: string;
    }
  | { kind: "project.delete"; id: string; baseHead: string }
  | { kind: "friends.save"; data: FriendsData; baseHead: string }
  | { kind: "navigation.save"; data: NavigationData; baseHead: string }
  | {
      kind: "config.save";
      name: ConfigName;
      data: JsonValue;
      baseHead: string;
    }
  | { kind: "trash.restore"; trashId: string; baseHead: string }
  | { kind: "trash.purge"; trashId: string; baseHead: string };

export interface UploadRequest {
  fileName: string;
  mimeType: string;
  dataBase64: string;
  originalBytes: number;
  alt?: string;
  baseHead: string;
}

export interface UploadResult {
  url: string;
  repositoryPath: string;
  format: "jpeg" | "png" | "webp" | "gif" | "svg";
  originalBytes: number;
  storedBytes: number;
  savedBytes: number;
  sha256: string;
  commitSha: string;
  newHead: string;
  message: string;
  auditQueued: boolean;
  operationId: string;
  pendingReview?: PendingReview;
}

export interface BuildStatusResult {
  state:
    | "no-workflow"
    | "queued"
    | "in_progress"
    | "success"
    | "failure"
    | "cancelled"
    | "unknown";
  label: string;
  commitSha: string;
  runId?: number;
  url?: string;
  conclusion?: string | null;
  checkedAt: string;
}

export interface AuditEvent {
  id: string;
  time: string;
  actorGitHubId: number | null;
  actorLogin: string | null;
  action: string;
  objectType: string;
  objectId: string;
  result: "success" | "failure" | "denied";
  commitSha?: string;
  requestId?: string;
  errorCode?: string;
}

export interface AuditListResult {
  events: AuditEvent[];
  branchAvailable: boolean;
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        retryable: boolean;
        requestId?: string;
        details?: string[];
      };
    };
