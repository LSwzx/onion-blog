import assert from "node:assert/strict";
import test from "node:test";
import { friendsSchema } from "../src/modules/friends/schema.ts";
import { navigationSchema } from "../src/modules/navigation/schema.ts";
import { postFrontmatterSchema } from "../src/modules/posts/schema.ts";
import { projectSchema, projectsFileSchema } from "../src/modules/projects/schema.ts";

const validPost = {
  title: "示例文章",
  date: "2026-12-24",
  description: "摘要",
  category: "工程实践",
  tags: ["Astro", "搜索"],
  status: "published",
  cover: "/images/posts/cover.svg",
};

test("post front matter accepts published and draft documents", () => {
  assert.equal(postFrontmatterSchema.safeParse(validPost).success, true);
  assert.equal(
    postFrontmatterSchema.safeParse({ ...validPost, status: "draft", cover: "" }).success,
    true,
  );
});

test("post front matter enforces the status, date, tag and asset rules", () => {
  const invalidValues = [
    { ...validPost, status: "archived" },
    { ...validPost, date: "2026-02-30" },
    { ...validPost, date: "2026/12/24" },
    { ...validPost, updated: "2026-12-01" },
    { ...validPost, tags: ["Astro", "Astro"] },
    { ...validPost, cover: "https://example.com/cover.png" },
    { ...validPost, cover: "/images/../secret.svg" },
    { ...validPost, title: "   " },
  ];

  for (const value of invalidValues) {
    assert.equal(postFrontmatterSchema.safeParse(value).success, false);
  }
});

const validProject = {
  id: "onion-blog",
  name: "Onion Blog",
  description: "一个项目",
  techStack: ["Astro"],
  github: "https://github.com/LSwzx/onion-blog",
  demo: "",
  featured: true,
  hasDetailPage: true,
  sortOrder: 0,
};

test("project schema accepts valid projects and rejects bad ids or URLs", () => {
  assert.equal(projectSchema.safeParse(validProject).success, true);
  assert.equal(projectSchema.safeParse({ ...validProject, id: "Has Space" }).success, false);
  assert.equal(projectSchema.safeParse({ ...validProject, github: "javascript:alert(1)" }).success, false);
  assert.equal(projectSchema.safeParse({ ...validProject, cover: "//evil.example/a.png" }).success, false);
});

test("projects list rejects duplicate ids", () => {
  assert.equal(projectsFileSchema.safeParse([validProject, validProject]).success, false);
});

const validFriends = {
  demo: true,
  groups: [{ id: "docs", name: "文档", order: 10 }],
  items: [
    {
      id: "example",
      name: "示例",
      url: "https://example.com/",
      description: "示例友链",
      logo: "/images/friends/a.svg",
      favicon: "",
      group: "docs",
      order: 10,
    },
  ],
};

test("friends schema validates URLs, group references and duplicate ids", () => {
  assert.equal(friendsSchema.safeParse(validFriends).success, true);
  assert.equal(
    friendsSchema.safeParse({
      ...validFriends,
      items: [{ ...validFriends.items[0], group: "missing" }],
    }).success,
    false,
  );
  assert.equal(
    friendsSchema.safeParse({
      ...validFriends,
      items: [validFriends.items[0], validFriends.items[0]],
    }).success,
    false,
  );
  assert.equal(
    friendsSchema.safeParse({
      ...validFriends,
      items: [{ ...validFriends.items[0], url: "ftp://example.com/" }],
    }).success,
    false,
  );
});

const validNavigation = {
  groups: [{ id: "docs", name: "文档", order: 10 }],
  items: [
    {
      id: "astro",
      name: "Astro Docs",
      url: "https://docs.astro.build/",
      icon: "",
      description: "官方文档",
      keywords: ["Astro", "SSG"],
      group: "docs",
      order: 10,
    },
  ],
};

test("navigation schema allows icon fallback and validates keywords and groups", () => {
  assert.equal(navigationSchema.safeParse(validNavigation).success, true);
  assert.equal(
    navigationSchema.safeParse({
      ...validNavigation,
      items: [{ ...validNavigation.items[0], keywords: ["Astro", "Astro"] }],
    }).success,
    false,
  );
  assert.equal(
    navigationSchema.safeParse({
      ...validNavigation,
      groups: [],
    }).success,
    false,
  );
  assert.equal(
    navigationSchema.safeParse({
      ...validNavigation,
      items: [{ ...validNavigation.items[0], group: "tools" }],
    }).success,
    false,
  );
});
