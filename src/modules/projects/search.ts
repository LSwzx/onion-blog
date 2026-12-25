import type { SearchRecord } from "../types";
import { withBase } from "../../lib/paths";
import { markdownToPlainText } from "../../lib/text";
import { getProjects } from "./data";
import type { ProjectDetailEntry } from "./data";
import { getCollection } from "astro:content";

export async function collectProjectSearchRecords(): Promise<SearchRecord[]> {
  const projects = await getProjects();
  const details = await getCollection("projectDetails");
  const detailById = new Map<string, ProjectDetailEntry>(
    details.map((entry) => [entry.id, entry]),
  );

  return projects.map((project) => {
    const detail = project.hasDetailPage ? detailById.get(project.id) : undefined;
    return {
      id: `project:${project.id}`,
      type: "project",
      typeLabel: "项目",
      title: project.name,
      summary: project.description,
      body: detail ? markdownToPlainText(detail.body ?? "") : "",
      keywords: [...project.techStack],
      meta: project.techStack.join(" · "),
      url: withBase(project.hasDetailPage ? `projects/${project.id}/` : `projects/#project-${project.id}`),
    };
  });
}
