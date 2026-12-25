import type { ModuleDefinition } from "../types";

export const projectsModule: ModuleDefinition = {
  id: "projects",
  label: "项目",
  description: "图片卡片式的项目列表，以及可选的项目详情页。",
  basePath: "/projects/",
  navigation: [{ label: "项目", href: "/projects/", order: 20, location: "both" }],
  routes: [
    {
      id: "index",
      getStaticRoutes: () => [{ path: "projects" }],
      load: () => import("./pages/ProjectsIndex.astro"),
    },
    {
      id: "detail",
      getStaticRoutes: async () => {
        const { getProjects } = await import("./data");
        const projects = await getProjects();
        return projects
          .filter((project) => project.hasDetailPage)
          .map((project) => ({
            path: `projects/${project.id}`,
            props: { id: project.id },
          }));
      },
      load: () => import("./pages/ProjectPage.astro"),
    },
  ],
  search: {
    type: "project",
    label: "项目",
    collect: async () => (await import("./search")).collectProjectSearchRecords(),
  },
  admin: [{ resource: "projects", label: "项目", editor: "project" }],
};
