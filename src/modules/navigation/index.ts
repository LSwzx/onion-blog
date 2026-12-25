import type { ModuleDefinition } from "../types";

export const navigationModule: ModuleDefinition = {
  id: "navigation",
  label: "导航",
  description: "按分类卡片组织的实用网站导航。",
  basePath: "/navigation/",
  navigation: [{ label: "导航", href: "/navigation/", order: 40, location: "both" }],
  routes: [
    {
      id: "index",
      getStaticRoutes: () => [{ path: "navigation" }],
      load: () => import("./pages/NavigationPage.astro"),
    },
  ],
  search: {
    type: "navigation",
    label: "导航",
    collect: async () => (await import("./search")).collectNavigationSearchRecords(),
  },
  admin: [{ resource: "navigation", label: "导航", editor: "collection" }],
};
