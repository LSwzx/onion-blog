import { getCollection, getEntry, type CollectionEntry } from "astro:content";
import { parseContent } from "../../lib/content-schema";
import { projectSchema, type Project } from "./schema";

const projectFiles = import.meta.glob("../../../content/projects/*.json", {
  eager: true,
  import: "default",
}) as Record<string, unknown>;

export type ProjectDetailEntry = CollectionEntry<"projectDetails">;

function fileBaseName(path: string): string {
  return path.split("/").pop()?.replace(/\.json$/, "") ?? path;
}

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"));
}

export async function getProjects(): Promise<Project[]> {
  const details = await getCollection("projectDetails");
  const detailIds = new Set(details.map((entry) => entry.id));
  const seen = new Set<string>();

  const projects = Object.entries(projectFiles).map(([path, value]) => {
    const project = parseContent(projectSchema, value, path);
    const expectedId = fileBaseName(path);

    if (project.id !== expectedId) {
      throw new Error(`项目数据校验失败（${path}）：id "${project.id}" 与文件名 "${expectedId}" 不一致`);
    }
    if (seen.has(project.id)) {
      throw new Error(`项目数据校验失败（${path}）：项目 id "${project.id}" 重复`);
    }
    seen.add(project.id);

    if (project.hasDetailPage && !detailIds.has(project.id)) {
      throw new Error(
        `项目数据校验失败（${path}）：hasDetailPage 为 true，但缺少 content/projects/details/${project.id}.md`,
      );
    }

    return project;
  });

  return sortProjects(projects);
}

export async function getProjectDetailEntry(id: string): Promise<ProjectDetailEntry | undefined> {
  return getEntry("projectDetails", id);
}

export async function getProjectById(id: string): Promise<Project | undefined> {
  return (await getProjects()).find((project) => project.id === id);
}
