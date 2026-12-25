import assert from "node:assert/strict";
import test from "node:test";
import type {
  AdminSnapshot,
  FriendsData,
  OperationRequest,
  PostRecord,
  ProjectRecord,
  TrashRecord,
} from "../../shared/admin-contract";
import { HttpError } from "../src/http";
import { parseOperationRequest, prepareOperation } from "../src/operations";

const HEAD = "a".repeat(40);
const OPERATION_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = 1001;

function post(id: string, status: "draft" | "published" = "draft", title = "测试文章"): PostRecord {
  return {
    id,
    path: `content/posts/${id}.md`,
    data: {
      title,
      date: "2026-12-20",
      description: "测试摘要",
      category: "测试",
      tags: ["测试"],
      status,
      cover: "",
      sample: false,
    },
    body: "## 原正文\n\n原内容。\n",
  };
}

function project(id: string): ProjectRecord {
  return {
    id,
    path: `content/projects/${id}.json`,
    detailPath: `content/projects/details/${id}.md`,
    data: {
      id,
      name: "测试项目",
      description: "测试项目简介",
      cover: "",
      techStack: ["Astro"],
      github: "",
      demo: "",
      featured: false,
      hasDetailPage: true,
      sortOrder: 1,
      sample: false,
    },
    detail: "## 原详情\n\n详情内容。\n",
  };
}

const friends: FriendsData = {
  demo: false,
  groups: [{ id: "group-a", name: "A 组", description: "", order: 0 }],
  items: [
    {
      id: "item-a",
      name: "友链 A",
      url: "https://example.com/a",
      description: "友链 A 的简介",
      logo: "",
      favicon: "",
      group: "group-a",
      order: 0,
    },
    {
      id: "item-b",
      name: "友链 B",
      url: "https://example.com/b",
      description: "友链 B 的简介",
      logo: "",
      favicon: "",
      group: "group-a",
      order: 1,
    },
  ],
};

function snapshot(overrides: Partial<AdminSnapshot> = {}): AdminSnapshot {
  return {
    head: HEAD,
    branch: "main",
    repository: "LSwzx/onion-blog",
    loadedAt: "2026-12-25T00:00:00.000Z",
    configs: [
      {
        name: "theme",
        path: "config/theme.json",
        data: { defaultMode: "system", decorativeEffects: true },
      },
    ],
    posts: [post("existing-post", "published", "已有文章")],
    projects: [project("existing-project")],
    friends,
    navigation: {
      demo: false,
      groups: [{ id: "nav-group", name: "导航组", description: "", order: 0 }],
      items: [
        {
          id: "nav-item",
          name: "导航条目",
          url: "https://example.com/",
          icon: "",
          description: "导航简介",
          keywords: ["docs"],
          group: "nav-group",
          order: 0,
        },
      ],
    },
    trash: [],
    ...overrides,
  };
}

function postSaveData(status: "draft" | "published", title = "新文章") {
  return {
    title,
    date: "2026-12-25",
    description: "新文章摘要",
    category: "测试",
    tags: ["后台"],
    status,
    cover: "",
    sample: false,
  };
}

test("parseOperationRequest rejects malformed payloads before reaching GitHub", () => {
  assert.throws(
    () =>
      parseOperationRequest({
        kind: "post.save",
        id: "Bad_ID",
        data: postSaveData("draft"),
        body: "",
        baseHead: "not-a-sha",
      }),
    (error: unknown) => error instanceof HttpError && error.code === "VALIDATION_FAILED",
  );
  assert.throws(
    () => parseOperationRequest({ kind: "config.save", name: "not-a-config", data: {}, baseHead: HEAD }),
    (error: unknown) => error instanceof HttpError && error.code === "VALIDATION_FAILED",
  );
});

test("post save generates draft and publish messages, and refuses a stale base", () => {
  const draftOperation: OperationRequest = {
    kind: "post.save",
    id: "new-post",
    data: postSaveData("draft"),
    body: "## 第一节\n\n正文。\n",
    baseHead: HEAD,
  };
  const draft = prepareOperation(draftOperation, snapshot(), ACTOR_ID, OPERATION_ID);
  assert.equal(draft.message, 'content: save draft "新文章"');
  assert.equal(draft.auditAction, "post.draft.save");
  assert.deepEqual(draft.changes.map((change) => change.path), ["content/posts/new-post.md"]);
  const markdown = draft.changes[0]!.content;
  assert.equal(typeof markdown, "string");
  assert.match(markdown as string, /^---\n/);
  assert.match(markdown as string, /\nstatus: draft\n/);
  assert.match(markdown as string, /## 第一节/);

  const publish = prepareOperation(
    { ...draftOperation, data: postSaveData("published") },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(publish.message, 'content: publish article "新文章"');
  assert.equal(publish.auditAction, "post.publish");

  const update = prepareOperation(
    {
      kind: "post.save",
      id: "existing-post",
      data: {
        ...postSaveData("published", "已有文章"),
        date: "2026-12-20",
        description: "测试摘要",
        category: "测试",
        tags: ["测试"],
      },
      body: "修改后的正文。",
      baseHead: HEAD,
    },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(update.message, 'content: update article "已有文章"');
  assert.equal(update.auditAction, "post.update");

  assert.throws(
    () => prepareOperation(draftOperation, snapshot({ head: "b".repeat(40) }), ACTOR_ID, OPERATION_ID),
    (error: unknown) => error instanceof HttpError && error.status === 409 && error.code === "CONFLICT",
  );
});

test("deleting a post is a soft delete with a restorable record and deterministic id", () => {
  const deleted = prepareOperation(
    { kind: "post.delete", id: "existing-post", baseHead: HEAD },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(deleted.auditAction, "post.delete");
  assert.equal(deleted.changes.length, 2);
  assert.equal(deleted.changes[0]!.content, null);
  const trashChange = deleted.changes[1]!;
  assert.equal(trashChange.path, `content/.trash/trash-${OPERATION_ID}-01.json`);
  const record = JSON.parse(trashChange.content as string) as TrashRecord;
  assert.equal(record.id, `trash-${OPERATION_ID}-01`);
  assert.equal(record.kind, "post");
  assert.equal(record.deletedBy, ACTOR_ID);
  assert.equal((record.payload as { data: { title: string } }).data.title, "已有文章");

  const afterDelete = snapshot({ posts: [], trash: [record] });
  const restored = prepareOperation(
    { kind: "trash.restore", trashId: record.id, baseHead: HEAD },
    afterDelete,
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.deepEqual(restored.changes.map((change) => change.path), [
    `content/.trash/${record.id}.json`,
    "content/posts/existing-post.md",
  ]);
  assert.equal(restored.changes[0]!.content, null);
  assert.match(restored.changes[1]!.content as string, /title: 已有文章/);
  assert.equal(restored.auditAction, "trash.restore");

  const purged = prepareOperation(
    { kind: "trash.purge", trashId: record.id, baseHead: HEAD },
    afterDelete,
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(purged.changes[0]!.content, null);
  assert.equal(purged.auditAction, "trash.purge");
  assert.equal(purged.changes[0]!.path, `content/.trash/${record.id}.json`);
});

test("project save removes a detail file only when the detail page is disabled", () => {
  const existing = project("existing-project");
  const disabled = prepareOperation(
    {
      kind: "project.save",
      id: "existing-project",
      data: { ...existing.data, hasDetailPage: false },
      detail: "",
      baseHead: HEAD,
    },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.deepEqual(
    disabled.changes.map((change) => [change.path, change.content === null]),
    [
      ["content/projects/existing-project.json", false],
      ["content/projects/details/existing-project.md", true],
    ],
  );

  const withDetail = prepareOperation(
    {
      kind: "project.save",
      id: "new-project",
      data: { ...existing.data, id: "new-project", hasDetailPage: true, name: "新项目" },
      detail: "## 新详情\n\n正文。",
      baseHead: HEAD,
    },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.deepEqual(
    withDetail.changes.map((change) => change.path),
    ["content/projects/new-project.json", "content/projects/details/new-project.md"],
  );
  assert.equal(withDetail.message, 'project: create "新项目"');

  assert.throws(
    () =>
      prepareOperation(
        {
          kind: "project.save",
          id: "new-project",
          data: { ...existing.data, id: "new-project", hasDetailPage: true },
          detail: "   ",
          baseHead: HEAD,
        },
        snapshot(),
        ACTOR_ID,
        OPERATION_ID,
      ),
    (error: unknown) => error instanceof HttpError && error.code === "VALIDATION_FAILED",
  );
});

test("friends save trashes removed items and blocks invalid references", () => {
  const next: FriendsData = {
    ...friends,
    items: [{ ...friends.items[0]!, name: "友链 A（改）" }],
  };
  const prepared = prepareOperation(
    { kind: "friends.save", data: next, baseHead: HEAD },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(prepared.message, "friends: update links");
  assert.equal(prepared.changes[0]!.path, "content/friends.json");
  const trashChanges = prepared.changes.slice(1);
  assert.equal(trashChanges.length, 1);
  const record = JSON.parse(trashChanges[0]!.content as string) as TrashRecord;
  assert.equal(record.kind, "friend-item");
  assert.equal(record.title, "友链 B");
  assert.equal((record.payload as { item: { id: string } }).item.id, "item-b");

  const invalid: FriendsData = {
    ...friends,
    items: [{ ...friends.items[0]!, group: "missing-group" }],
  };
  assert.throws(
    () => prepareOperation({ kind: "friends.save", data: invalid, baseHead: HEAD }, snapshot(), ACTOR_ID, OPERATION_ID),
    (error: unknown) => error instanceof HttpError && error.code === "VALIDATION_FAILED",
  );

  assert.throws(
    () => prepareOperation({ kind: "friends.save", data: friends, baseHead: HEAD }, snapshot(), ACTOR_ID, OPERATION_ID),
    (error: unknown) => error instanceof HttpError && error.code === "NO_CHANGES",
  );
});

test("config save validates with the real schema and allows only changed configs", () => {
  const saved = prepareOperation(
    {
      kind: "config.save",
      name: "theme",
      data: { defaultMode: "dark", decorativeEffects: false },
      baseHead: HEAD,
    },
    snapshot(),
    ACTOR_ID,
    OPERATION_ID,
  );
  assert.equal(saved.message, "config: update theme settings");
  assert.equal(saved.objectType, "config");
  assert.deepEqual(saved.changes.map((change) => change.path), ["config/theme.json"]);
  assert.deepEqual(JSON.parse(saved.changes[0]!.content as string), {
    defaultMode: "dark",
    decorativeEffects: false,
  });

  assert.throws(
    () =>
      prepareOperation(
        { kind: "config.save", name: "theme", data: { defaultMode: "blue", decorativeEffects: false }, baseHead: HEAD },
        snapshot(),
        ACTOR_ID,
        OPERATION_ID,
      ),
    (error: unknown) => error instanceof HttpError && error.code === "VALIDATION_FAILED",
  );
});

test("repository path guard blocks traversal and disallowed paths", () => {
  const schema = parseOperationRequest({
    kind: "trash.restore",
    trashId: "trash-12345678",
    baseHead: HEAD,
  });
  assert.equal(schema.kind, "trash.restore");

  // A corrupted trash payload must not be able to escape allowed paths.
  const badTrash: TrashRecord = {
    id: "trash-bad",
    kind: "post",
    module: "posts",
    title: "bad",
    originalPath: "content/posts/../.github/workflows/x.md",
    deletedAt: "2026-12-25T00:00:00.000Z",
    deletedBy: ACTOR_ID,
    payload: {
      data: postSaveData("draft"),
      body: "x",
    },
  };
  assert.throws(
    () =>
      prepareOperation(
        { kind: "trash.restore", trashId: "trash-bad", baseHead: HEAD },
        snapshot({ posts: [], trash: [badTrash] }),
        ACTOR_ID,
        OPERATION_ID,
      ),
    (error: unknown) => error instanceof HttpError && error.code === "INVALID_PATH",
  );
});

test("operations with more than 32 changed paths are rejected before GitHub writes", () => {
  const many: FriendsData = {
    ...friends,
    items: Array.from({ length: 33 }, (_, index) => ({
      id: `item-${index}`,
      name: `友链 ${index}`,
      url: `https://example.com/${index}`,
      description: `第 ${index} 个条目`,
      logo: "",
      favicon: "",
      group: "group-a",
      order: index,
    })),
  };
  assert.throws(
    () =>
      prepareOperation(
        { kind: "friends.save", data: { ...many, items: [] }, baseHead: HEAD },
        snapshot({ friends: many }),
        ACTOR_ID,
        OPERATION_ID,
      ),
    (error: unknown) => error instanceof HttpError && error.code === "TOO_MANY_CHANGES",
  );
});
