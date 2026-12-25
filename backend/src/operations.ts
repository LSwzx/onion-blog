import { z } from "zod";
import {
  CONFIG_NAMES,
  type AdminSnapshot,
  type ConfigName,
  type FriendsData,
  type NavigationData,
  type OperationRequest,
  type PostData,
  type ProjectData,
  type TrashKind,
  type TrashRecord,
} from "../../shared/admin-contract";
import { postFrontmatterSchema } from "../../src/modules/posts/schema";
import { projectSchema } from "../../src/modules/projects/schema";
import { friendsSchema } from "../../src/modules/friends/schema";
import { navigationSchema } from "../../src/modules/navigation/schema";
import { HttpError } from "./http";
import {
  configPath,
  parseConfigData,
  parseFriendsData,
  parseNavigationData,
  postPath,
  projectDetailPath,
  projectPath,
  serializeJson,
  serializePostFile,
  trashPath,
} from "./repository";

const headSchema = z.string().regex(/^[0-9a-f]{40}$/i, "baseHead 必须是完整的 commit SHA");
const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "只能使用小写字母、数字和连字符");
const trashIdSchema = z.string().regex(/^[A-Za-z0-9._-]{8,80}$/);
const configNameSchema = z.enum(CONFIG_NAMES);

export const operationRequestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("post.save"),
    id: slugSchema,
    data: postFrontmatterSchema,
    body: z.string().max(2_000_000),
    baseHead: headSchema,
  }),
  z.object({
    kind: z.literal("post.delete"),
    id: slugSchema,
    baseHead: headSchema,
  }),
  z.object({
    kind: z.literal("project.save"),
    id: slugSchema,
    data: projectSchema,
    detail: z.string().max(1_000_000),
    baseHead: headSchema,
  }),
  z.object({
    kind: z.literal("project.delete"),
    id: slugSchema,
    baseHead: headSchema,
  }),
  z.object({ kind: z.literal("friends.save"), data: friendsSchema, baseHead: headSchema }),
  z.object({ kind: z.literal("navigation.save"), data: navigationSchema, baseHead: headSchema }),
  z.object({
    kind: z.literal("config.save"),
    name: configNameSchema,
    data: z.unknown(),
    baseHead: headSchema,
  }),
  z.object({ kind: z.literal("trash.restore"), trashId: trashIdSchema, baseHead: headSchema }),
  z.object({ kind: z.literal("trash.purge"), trashId: trashIdSchema, baseHead: headSchema }),
]);

export function parseOperationRequest(value: unknown): OperationRequest {
  const result = operationRequestSchema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      422,
      "VALIDATION_FAILED",
      "操作请求没有通过校验",
      { details: result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`) },
    );
  }
  return result.data as unknown as OperationRequest;
}

export interface PreparedChange {
  path: string;
  content: string | Uint8Array | null;
}

export interface PreparedOperation {
  message: string;
  summary: string;
  changes: PreparedChange[];
  auditAction: string;
  objectType: string;
  objectId: string;
}

const ALLOWED_REPO_PATH = /^(content\/(?:(?:posts|projects|\.trash)\/[A-Za-z0-9._/@-]+|friends\.json|navigation\.json)|config\/[a-z]+\.json|public\/uploads\/\d{4}\/\d{2}\/[A-Za-z0-9._-]+)$/u;

export function assertAllowedRepoPath(filePath: string): void {
  if (
    !ALLOWED_REPO_PATH.test(filePath) ||
    filePath.includes("..") ||
    filePath.startsWith("/") ||
    filePath.includes("\\") ||
    filePath.includes("\0")
  ) {
    throw new HttpError(422, "INVALID_PATH", "操作包含不允许写入的仓库路径");
  }
}

function assertBase(snapshot: AdminSnapshot, baseHead: string): void {
  if (snapshot.head !== baseHead) {
    throw new HttpError(
      409,
      "CONFLICT",
      "main 已有新的提交。请重新加载最新内容后再保存；你的本地编辑仍保留在编辑器中。",
      { retryable: false, details: [`remoteHead=${snapshot.head}`, `baseHead=${baseHead}`] },
    );
  }
}

function quote(value: string): string {
  return JSON.stringify(value.replace(/\s+/g, " ").trim());
}

function trashIdFor(operationId: string, index: number): string {
  return `trash-${operationId}-${String(index + 1).padStart(2, "0")}`;
}

function jsonValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeTrashRecord(
  operationId: string,
  index: number,
  kind: TrashKind,
  module: TrashRecord["module"],
  title: string,
  originalPath: string,
  deletedBy: number,
  payload: unknown,
): { record: TrashRecord; change: PreparedChange } {
  const id = trashIdFor(operationId, index);
  const record: TrashRecord = {
    id,
    kind,
    module,
    title,
    originalPath,
    deletedAt: new Date().toISOString(),
    deletedBy,
    payload: jsonValue(payload) as TrashRecord["payload"],
  };
  return {
    record,
    change: { path: trashPath(id), content: serializeJson(record) },
  };
}

function findTrash(snapshot: AdminSnapshot, trashId: string): TrashRecord {
  const record = snapshot.trash.find((item) => item.id === trashId);
  if (!record) {
    throw new HttpError(404, "TRASH_NOT_FOUND", "回收站里没有这个条目，可能已经被恢复或永久删除");
  }
  return record;
}

function buildChangesOrThrow(operation: OperationRequest, snapshot: AdminSnapshot, actorId: number, operationId: string): PreparedOperation {
  assertBase(snapshot, operation.baseHead);

  if (operation.kind === "post.save") {
    const existing = snapshot.posts.find((post) => post.id === operation.id);

    const data = operation.data as PostData;
    const wasPublished = existing?.data.status === "published";
    const willPublish = data.status === "published";
    let message: string;
    let summary: string;
    if (willPublish) {
      message = wasPublished
        ? `content: update article ${quote(data.title)}`
        : `content: publish article ${quote(data.title)}`;
      summary = wasPublished ? "更新已发布文章" : "发布文章";
    } else {
      message = wasPublished
        ? `content: move article to draft ${quote(data.title)}`
        : `content: save draft ${quote(data.title)}`;
      summary = wasPublished ? "把文章移回草稿" : existing ? "保存文章草稿" : "新建文章草稿";
    }

    return {
      message,
      summary,
      changes: [
        {
          path: postPath(operation.id),
          content: serializePostFile(data, operation.body),
        },
      ],
      auditAction: willPublish
        ? wasPublished
          ? "post.update"
          : "post.publish"
        : "post.draft.save",
      objectType: "post",
      objectId: operation.id,
    };
  }

  if (operation.kind === "post.delete") {
    const existing = snapshot.posts.find((post) => post.id === operation.id);
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "要删除的文章不存在");
    }
    const trash = makeTrashRecord(
      operationId,
      0,
      "post",
      "posts",
      existing.data.title,
      existing.path,
      actorId,
      { data: existing.data, body: existing.body },
    );
    return {
      message: `content: delete article ${quote(existing.data.title)}`,
      summary: "把文章移入回收站",
      changes: [
        { path: existing.path, content: null },
        trash.change,
      ],
      auditAction: "post.delete",
      objectType: "post",
      objectId: existing.id,
    };
  }

  if (operation.kind === "project.save") {
    if (operation.data.id !== operation.id) {
      throw new HttpError(422, "VALIDATION_FAILED", "项目 id 与路径参数不一致");
    }
    const existing = snapshot.projects.find((project) => project.id === operation.id);
    const detail = operation.detail;
    if (operation.data.hasDetailPage && !detail.trim()) {
      throw new HttpError(422, "VALIDATION_FAILED", "启用项目详情页时必须填写 Markdown 详情");
    }
    const changes: PreparedChange[] = [
      { path: projectPath(operation.id), content: serializeJson(operation.data) },
    ];
    if (operation.data.hasDetailPage) {
      changes.push({
        path: projectDetailPath(operation.id),
        content: `${detail.trimEnd()}\n`,
      });
    } else if (existing?.detailPath) {
      changes.push({ path: existing.detailPath, content: null });
    }

    return {
      message: existing
        ? `project: update ${quote(operation.data.name)}`
        : `project: create ${quote(operation.data.name)}`,
      summary: existing ? "更新项目" : "新建项目",
      changes,
      auditAction: existing ? "project.update" : "project.create",
      objectType: "project",
      objectId: operation.id,
    };
  }

  if (operation.kind === "project.delete") {
    const existing = snapshot.projects.find((project) => project.id === operation.id);
    if (!existing) {
      throw new HttpError(404, "NOT_FOUND", "要删除的项目不存在");
    }
    const trash = makeTrashRecord(
      operationId,
      0,
      "project",
      "projects",
      existing.data.name,
      existing.path,
      actorId,
      { data: existing.data, detail: existing.detail },
    );
    const changes: PreparedChange[] = [
      { path: existing.path, content: null },
      trash.change,
    ];
    if (existing.detailPath) {
      changes.push({ path: existing.detailPath, content: null });
    }
    return {
      message: `project: delete ${quote(existing.data.name)}`,
      summary: "把项目移入回收站",
      changes,
      auditAction: "project.delete",
      objectType: "project",
      objectId: existing.id,
    };
  }

  if (operation.kind === "friends.save") {
    const current = snapshot.friends;
    const next = parseFriendsData(operation.data);
    if (serializeJson(current) === serializeJson(next)) {
      throw new HttpError(422, "NO_CHANGES", "友链没有可提交的修改");
    }
    const changes: PreparedChange[] = [
      { path: "content/friends.json", content: serializeJson(next) },
    ];
    let trashIndex = 0;
    const oldGroupById = new Map(current.groups.map((group) => [group.id, group]));
    for (const group of current.groups) {
      if (!next.groups.some((candidate) => candidate.id === group.id)) {
        const trash = makeTrashRecord(
          operationId,
          trashIndex,
          "friend-group",
          "friends",
          group.name,
          "content/friends.json",
          actorId,
          { group },
        );
        changes.push(trash.change);
        trashIndex += 1;
      }
    }
    for (const item of current.items) {
      if (!next.items.some((candidate) => candidate.id === item.id)) {
        const group = oldGroupById.get(item.group);
        const trash = makeTrashRecord(
          operationId,
          trashIndex,
          "friend-item",
          "friends",
          item.name,
          "content/friends.json",
          actorId,
          { item, group: group ?? null },
        );
        changes.push(trash.change);
        trashIndex += 1;
      }
    }
    return {
      message: "friends: update links",
      summary: "更新友链",
      changes,
      auditAction: "friends.update",
      objectType: "friends",
      objectId: "content/friends.json",
    };
  }

  if (operation.kind === "navigation.save") {
    const current = snapshot.navigation;
    const next = parseNavigationData(operation.data);
    if (serializeJson(current) === serializeJson(next)) {
      throw new HttpError(422, "NO_CHANGES", "导航没有可提交的修改");
    }
    const changes: PreparedChange[] = [
      { path: "content/navigation.json", content: serializeJson(next) },
    ];
    let trashIndex = 0;
    const oldGroupById = new Map(current.groups.map((group) => [group.id, group]));
    for (const group of current.groups) {
      if (!next.groups.some((candidate) => candidate.id === group.id)) {
        const trash = makeTrashRecord(
          operationId,
          trashIndex,
          "navigation-group",
          "navigation",
          group.name,
          "content/navigation.json",
          actorId,
          { group },
        );
        changes.push(trash.change);
        trashIndex += 1;
      }
    }
    for (const item of current.items) {
      if (!next.items.some((candidate) => candidate.id === item.id)) {
        const group = oldGroupById.get(item.group);
        const trash = makeTrashRecord(
          operationId,
          trashIndex,
          "navigation-item",
          "navigation",
          item.name,
          "content/navigation.json",
          actorId,
          { item, group: group ?? null },
        );
        changes.push(trash.change);
        trashIndex += 1;
      }
    }
    return {
      message: "navigation: update sites",
      summary: "更新导航",
      changes,
      auditAction: "navigation.update",
      objectType: "navigation",
      objectId: "content/navigation.json",
    };
  }

  if (operation.kind === "config.save") {
    const current = snapshot.configs.find((file) => file.name === operation.name);
    if (!current) {
      throw new HttpError(404, "NOT_FOUND", `配置 ${operation.name} 不存在`);
    }
    const validated = parseConfigData(operation.name as ConfigName, operation.data);
    if (serializeJson(validated) === serializeJson(current.data)) {
      throw new HttpError(422, "NO_CHANGES", "配置没有可提交的修改");
    }
    return {
      message: `config: update ${operation.name} settings`,
      summary: `更新 ${operation.name} 配置`,
      changes: [{ path: configPath(operation.name), content: serializeJson(validated) }],
      auditAction: "config.update",
      objectType: "config",
      objectId: operation.name,
    };
  }

  if (operation.kind === "trash.purge") {
    const record = findTrash(snapshot, operation.trashId);
    return {
      message: `trash: permanently delete ${quote(record.title)}`,
      summary: "永久删除回收站条目",
      changes: [{ path: trashPath(record.id), content: null }],
      auditAction: "trash.purge",
      objectType: record.kind,
      objectId: record.id,
    };
  }

  if (operation.kind === "trash.restore") {
    const record = findTrash(snapshot, operation.trashId);
    const changes: PreparedChange[] = [
      { path: trashPath(record.id), content: null },
    ];
    let summary = "恢复回收站条目";

    if (record.kind === "post") {
      const payload = z
        .object({ data: postFrontmatterSchema, body: z.string() })
        .safeParse(record.payload);
      if (!payload.success) {
        throw new HttpError(500, "TRASH_CORRUPT", "回收站文章内容无效，无法恢复");
      }
      if (snapshot.posts.some((post) => post.id === record.originalPath.replace(/^content\/posts\/(.+)\.md$/, "$1"))) {
        throw new HttpError(409, "CONFLICT", "目标文章已存在，无法直接恢复");
      }
      const targetPath = record.originalPath;
      assertAllowedRepoPath(targetPath);
      changes.push({
        path: targetPath,
        content: serializePostFile(payload.data.data as PostData, payload.data.body),
      });
      summary = "恢复文章";
    } else if (record.kind === "project") {
      const payload = z
        .object({ data: projectSchema, detail: z.string() })
        .safeParse(record.payload);
      if (!payload.success) {
        throw new HttpError(500, "TRASH_CORRUPT", "回收站项目内容无效，无法恢复");
      }
      if (snapshot.projects.some((project) => project.id === payload.data.data.id)) {
        throw new HttpError(409, "CONFLICT", "目标项目已存在，无法直接恢复");
      }
      const targetPath = projectPath(payload.data.data.id);
      changes.push({ path: targetPath, content: serializeJson(payload.data.data) });
      if (payload.data.data.hasDetailPage) {
        if (!payload.data.detail.trim()) {
          throw new HttpError(500, "TRASH_CORRUPT", "回收站项目缺少详情 Markdown，无法恢复");
        }
        changes.push({
          path: projectDetailPath(payload.data.data.id),
          content: `${payload.data.detail.trimEnd()}\n`,
        });
      }
      summary = "恢复项目";
    } else if (record.kind === "friend-group" || record.kind === "navigation-group") {
      const isFriend = record.kind === "friend-group";
      const schema = isFriend ? friendsSchema : navigationSchema;
      const groupSchema = z.object({
        id: slugSchema,
        name: z.string().min(1),
        description: z.string(),
        order: z.number().int(),
      });
      const payload = z.object({ group: groupSchema }).safeParse(record.payload);
      if (!payload.success) {
        throw new HttpError(500, "TRASH_CORRUPT", "回收站分组内容无效，无法恢复");
      }
      const collection = isFriend ? snapshot.friends : snapshot.navigation;
      if (collection.groups.some((group) => group.id === payload.data.group.id)) {
        throw new HttpError(409, "CONFLICT", "目标分组已存在，无法直接恢复");
      }
      const next = {
        ...collection,
        groups: [...collection.groups, payload.data.group],
      };
      const validated = assertSchema(schema, next);
      changes.push({
        path: isFriend ? "content/friends.json" : "content/navigation.json",
        content: serializeJson(validated),
      });
      summary = isFriend ? "恢复友链分组" : "恢复导航分类";
    } else {
      const isFriend = record.kind === "friend-item";
      const itemSchema = isFriend
        ? z.object({
            id: slugSchema,
            name: z.string().min(1),
            url: z.string().url(),
            description: z.string().min(1),
            logo: z.string(),
            favicon: z.string(),
            group: slugSchema,
            order: z.number().int(),
          })
        : z.object({
            id: slugSchema,
            name: z.string().min(1),
            url: z.string().url(),
            icon: z.string(),
            description: z.string().min(1),
            keywords: z.array(z.string()).default([]),
            group: slugSchema,
            order: z.number().int(),
          });
      const payload = z.object({ item: itemSchema, group: z.unknown().nullable() }).safeParse(record.payload);
      if (!payload.success) {
        throw new HttpError(500, "TRASH_CORRUPT", "回收站条目内容无效，无法恢复");
      }
      const collection = (isFriend ? snapshot.friends : snapshot.navigation) as FriendsData | NavigationData;
      if (collection.items.some((item) => item.id === payload.data.item.id)) {
        throw new HttpError(409, "CONFLICT", "目标条目已存在，无法直接恢复");
      }
      if (!collection.groups.some((group) => group.id === payload.data.item.group)) {
        throw new HttpError(409, "CONFLICT", "原分组不存在，请先恢复对应分组");
      }
      const next = {
        ...collection,
        items: [...collection.items, payload.data.item],
      };
      const validated = assertSchema(isFriend ? friendsSchema : navigationSchema, next);
      changes.push({
        path: isFriend ? "content/friends.json" : "content/navigation.json",
        content: serializeJson(validated),
      });
      summary = isFriend ? "恢复友链条目" : "恢复导航站点";
    }

    return {
      message: `trash: restore ${quote(record.title)}`,
      summary,
      changes,
      auditAction: "trash.restore",
      objectType: record.kind,
      objectId: record.id,
    };
  }

  throw new HttpError(422, "UNSUPPORTED_OPERATION", "不支持的操作");
}

function assertSchema(schema: z.ZodType, value: unknown): unknown {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      422,
      "VALIDATION_FAILED",
      "修改后的数据没有通过 Schema 校验",
      { details: result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) },
    );
  }
  return result.data;
}

export function prepareOperation(
  operation: OperationRequest,
  snapshot: AdminSnapshot,
  actorId: number,
  operationId: string,
): PreparedOperation {
  let prepared: PreparedOperation;
  try {
    prepared = buildChangesOrThrow(operation, snapshot, actorId, operationId);
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    if (error instanceof Error) {
      throw new HttpError(422, "VALIDATION_FAILED", "提交的内容没有通过校验", {
        details: error.message.split("\n").slice(0, 20),
      });
    }
    throw error;
  }
  const seen = new Set<string>();
  for (const change of prepared.changes) {
    assertAllowedRepoPath(change.path);
    if (seen.has(change.path)) {
      throw new HttpError(422, "DUPLICATE_PATH", `同一次提交里出现重复路径：${change.path}`);
    }
    seen.add(change.path);
  }
  if (prepared.changes.length > 32) {
    throw new HttpError(
      422,
      "TOO_MANY_CHANGES",
      "单次提交最多包含 32 个变化路径，请分批保存，避免超出 Worker 的子请求预算。",
    );
  }
  return prepared;
}
