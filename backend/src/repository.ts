import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import {
  commentsSchema,
  footerSchema,
  homepageSchema,
  profileSchema,
  seoSchema,
  siteSchema,
  socialSchema,
  themeSchema,
} from "../../src/lib/schemas";
import { postFrontmatterSchema } from "../../src/modules/posts/schema";
import { projectSchema } from "../../src/modules/projects/schema";
import { friendsSchema } from "../../src/modules/friends/schema";
import { navigationSchema } from "../../src/modules/navigation/schema";
import {
  CONFIG_NAMES,
  type AdminConfigFile,
  type AdminSnapshot,
  type ConfigName,
  type FriendsData,
  type NavigationData,
  type PostData,
  type PostRecord,
  type ProjectData,
  type ProjectRecord,
  type TrashRecord,
} from "../../shared/admin-contract";
import { GitHubClient } from "./github";

export class RepositoryDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RepositoryDataError";
  }
}

export const CONFIG_SCHEMAS = {
  site: siteSchema,
  profile: profileSchema,
  homepage: homepageSchema,
  theme: themeSchema,
  social: socialSchema,
  footer: footerSchema,
  seo: seoSchema,
  comments: commentsSchema,
} satisfies Record<ConfigName, z.ZodType>;

export const trashRecordSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9._-]{8,80}$/, "回收站 id 格式无效"),
  kind: z.enum([
    "post",
    "project",
    "friend-group",
    "friend-item",
    "navigation-group",
    "navigation-item",
  ]),
  module: z.enum(["posts", "projects", "friends", "navigation"]),
  title: z.string().min(1),
  originalPath: z.string().min(1),
  deletedAt: z.string().datetime(),
  deletedBy: z.number().int(),
  payload: z.unknown(),
});

export const POST_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const POST_PATH_PATTERN = /^content\/posts\/([^/]+)\.md$/;
const PROJECT_PATH_PATTERN = /^content\/projects\/([^/]+)\.json$/;
const PROJECT_DETAIL_PATH_PATTERN = /^content\/projects\/details\/([^/]+)\.md$/;
const TRASH_PATH_PATTERN = /^content\/\.trash\/([^/]+)\.json$/;

export function postPath(id: string): string {
  return `content/posts/${id}.md`;
}

export function projectPath(id: string): string {
  return `content/projects/${id}.json`;
}

export function projectDetailPath(id: string): string {
  return `content/projects/details/${id}.md`;
}

export function trashPath(id: string): string {
  return `content/.trash/${id}.json`;
}

export function configPath(name: ConfigName): string {
  return `config/${name}.json`;
}

export function formatZodIssues(error: z.ZodError, source: string): string[] {
  return error.issues.map(
    (issue) => `${source}${issue.path.length ? `.${issue.path.map(String).join(".")}` : ""}: ${issue.message}`,
  );
}

export function assertValid<S extends z.ZodType>(
  schema: S,
  value: unknown,
  source: string,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(formatZodIssues(result.error, source).join("\n"));
  }
  return result.data;
}

export function parsePostFile(text: string, source: string): PostRecord {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/.exec(normalized);
  if (!match) {
    throw new RepositoryDataError(`${source} 缺少有效的 YAML Front Matter`);
  }

  let frontmatter: unknown;
  try {
    frontmatter = parseYaml(match[1] ?? "");
  } catch {
    throw new RepositoryDataError(`${source} 的 YAML Front Matter 无法解析`);
  }

  const result = postFrontmatterSchema.safeParse(frontmatter);
  if (!result.success) {
    throw new RepositoryDataError(
      `${source} 校验失败：\n${formatZodIssues(result.error, source).join("\n")}`,
    );
  }

  const idMatch = POST_PATH_PATTERN.exec(source);
  const id = idMatch?.[1];
  if (!id || !POST_ID_PATTERN.test(id)) {
    throw new RepositoryDataError(`${source} 不是合法的文章路径`);
  }

  return {
    id,
    path: source,
    data: result.data as PostData,
    body: (match[2] ?? "").replace(/^\n/, ""),
  };
}

export function serializePostFile(data: PostData, body: string): string {
  const frontmatter: Record<string, unknown> = {
    title: data.title,
    date: data.date,
    ...(data.updated ? { updated: data.updated } : {}),
    description: data.description,
    category: data.category,
    tags: data.tags,
    status: data.status,
    cover: data.cover,
    ...(data.seoTitle ? { seoTitle: data.seoTitle } : {}),
    ...(data.seoDescription ? { seoDescription: data.seoDescription } : {}),
    ...(data.sample ? { sample: true } : {}),
  };
  const yaml = stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n\n${body.trimEnd()}\n`;
}

export function serializeJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function parseConfigData(name: ConfigName, value: unknown): unknown {
  return assertValid(CONFIG_SCHEMAS[name], value, configPath(name));
}

export function parseProjectJson(value: unknown, source: string): ProjectData {
  const project = assertValid(projectSchema, value, source) as ProjectData;
  const idMatch = PROJECT_PATH_PATTERN.exec(source);
  if (project.id !== idMatch?.[1]) {
    throw new RepositoryDataError(`${source}: 项目 id 与文件名不一致`);
  }
  return project;
}

export function parseFriendsData(value: unknown): FriendsData {
  return assertValid(friendsSchema, value, "content/friends.json") as FriendsData;
}

export function parseNavigationData(value: unknown): NavigationData {
  return assertValid(navigationSchema, value, "content/navigation.json") as NavigationData;
}

function sortPostRecords(posts: PostRecord[]): PostRecord[] {
  return [...posts].sort((a, b) => b.data.date.localeCompare(a.data.date) || a.id.localeCompare(b.id));
}

function sortProjects(projects: ProjectRecord[]): ProjectRecord[] {
  return [...projects].sort(
    (a, b) => a.data.sortOrder - b.data.sortOrder || a.data.name.localeCompare(b.data.name, "zh-CN"),
  );
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index] as T);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()));
  return results;
}

export async function loadSnapshot(github: GitHubClient, branch = github.branch): Promise<AdminSnapshot> {
  const head = await github.getBranchHead(branch);
  const commit = await github.getCommit(head);
  const tree = await github.getTree(commit.tree.sha);

  if (tree.truncated) {
    throw new RepositoryDataError("仓库文件树被 GitHub 截断，无法安全读取全部内容");
  }

  const entries = new Map(tree.tree.filter((entry) => entry.type === "blob").map((entry) => [entry.path, entry.sha]));
  const readText = async (filePath: string): Promise<string> => {
    const sha = entries.get(filePath);
    if (!sha) {
      throw new RepositoryDataError(`仓库中缺少 ${filePath}`);
    }
    return github.getBlobText(sha);
  };

  const configPaths = CONFIG_NAMES.map(configPath);
  const postPaths = [...entries.keys()].filter((filePath) => POST_PATH_PATTERN.test(filePath));
  const projectPaths = [...entries.keys()].filter((filePath) => PROJECT_PATH_PATTERN.test(filePath));
  const projectDetailPaths = [...entries.keys()].filter((filePath) =>
    PROJECT_DETAIL_PATH_PATTERN.test(filePath),
  );
  const trashPaths = [...entries.keys()].filter((filePath) => TRASH_PATH_PATTERN.test(filePath));
  const fixedFiles = ["content/friends.json", "content/navigation.json", ...configPaths];
  const allTextPaths = [
    ...new Set([...fixedFiles, ...postPaths, ...projectPaths, ...projectDetailPaths, ...trashPaths]),
  ];

  const textEntries = await mapPool(allTextPaths, 8, async (filePath) => {
    return [filePath, await readText(filePath)] as const;
  });
  const files = new Map(textEntries);

  const configs: AdminConfigFile[] = CONFIG_NAMES.map((name) => ({
    name,
    path: configPath(name),
    data: parseConfigData(name, JSON.parse(files.get(configPath(name)) ?? "null")) as AdminConfigFile["data"],
  }));

  const posts = sortPostRecords(
    postPaths.map((filePath) => parsePostFile(files.get(filePath) ?? "", filePath)),
  );

  const details = new Map<string, string>();
  for (const detailPath of projectDetailPaths) {
    const match = PROJECT_DETAIL_PATH_PATTERN.exec(detailPath);
    if (match?.[1]) {
      details.set(match[1], files.get(detailPath) ?? "");
    }
  }

  const projects = sortProjects(
    projectPaths.map((filePath) => {
      const data = parseProjectJson(JSON.parse(files.get(filePath) ?? "null"), filePath);
      const detail = details.get(data.id) ?? "";
      if (data.hasDetailPage && !detail.trim()) {
        throw new RepositoryDataError(`${filePath}: hasDetailPage 为 true，但缺少 ${projectDetailPath(data.id)}`);
      }
      return {
        id: data.id,
        path: filePath,
        detailPath: data.hasDetailPage ? projectDetailPath(data.id) : null,
        data,
        detail,
      } satisfies ProjectRecord;
    }),
  );

  const trash = trashPaths
    .map((filePath) => {
      try {
        return assertValid(
          trashRecordSchema,
          JSON.parse(files.get(filePath) ?? "null"),
          filePath,
        ) as unknown as TrashRecord;
      } catch (error) {
        throw new RepositoryDataError(`${filePath} 的回收站记录无效：${error instanceof Error ? error.message : "未知错误"}`);
      }
    })
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));

  return {
    head,
    branch,
    repository: github.repositoryPublicName,
    loadedAt: new Date().toISOString(),
    configs,
    posts,
    projects,
    friends: parseFriendsData(JSON.parse(files.get("content/friends.json") ?? "null")),
    navigation: parseNavigationData(JSON.parse(files.get("content/navigation.json") ?? "null")),
    trash,
  };
}
