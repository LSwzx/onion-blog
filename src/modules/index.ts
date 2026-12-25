import type {
  AdminResource,
  ModuleDefinition,
  NavigationContribution,
  NavigationLocation,
  SearchContribution,
  SearchRecord,
  StaticRoute,
} from "./types";
import { friendsModule } from "./friends";
import { navigationModule } from "./navigation";
import { postsModule } from "./posts";
import { projectsModule } from "./projects";

export const modules: readonly ModuleDefinition[] = [
  postsModule,
  projectsModule,
  friendsModule,
  navigationModule,
];

const moduleIds = new Set<string>();
for (const module of modules) {
  if (moduleIds.has(module.id)) {
    throw new Error(`模块注册失败：模块 id "${module.id}" 重复`);
  }
  moduleIds.add(module.id);
}

const coreNavigation: NavigationContribution[] = [
  { label: "首页", href: "/", order: 0, location: "both" },
  { label: "关于", href: "/about/", order: 1000, location: "both" },
];

export interface NavigationLink extends NavigationContribution {
  id: string;
}

export function getNavigation(location: NavigationLocation): NavigationLink[] {
  const all: NavigationLink[] = [
    ...coreNavigation.map((item) => ({ ...item, id: "core" })),
    ...modules.flatMap((module) =>
      module.navigation.map((item) => ({ ...item, id: module.id })),
    ),
  ];

  return all
    .filter((item) => item.location === "both" || item.location === location)
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "zh-CN"));
}

export interface SearchFilter {
  type: string;
  label: string;
}

export function getSearchFilters(): SearchFilter[] {
  return modules.map(({ search }) => ({ type: search.type, label: search.label }));
}

export async function collectSearchRecords(): Promise<SearchRecord[]> {
  const collected = await Promise.all(
    modules.map((module) => module.search.collect()),
  );
  const records = collected.flat();
  const seen = new Set<string>();

  for (const record of records) {
    if (seen.has(record.id)) {
      throw new Error(`搜索索引构建失败：记录 id "${record.id}" 重复`);
    }
    seen.add(record.id);
  }

  return records;
}

export interface RegisteredRoute {
  moduleId: string;
  routeId: string;
  getStaticRoutes: () => Promise<StaticRoute[]> | StaticRoute[];
  load: () => Promise<{ default: any }>;
}

export function getRegisteredRoutes(): RegisteredRoute[] {
  return modules.flatMap((module) =>
    module.routes.map((route) => ({
      moduleId: module.id,
      routeId: route.id,
      getStaticRoutes: route.getStaticRoutes,
      load: route.load,
    })),
  );
}

export function getRouteLoader(moduleId: string, routeId: string): (() => Promise<{ default: any }>) | undefined {
  return modules.find((module) => module.id === moduleId)?.routes.find((route) => route.id === routeId)?.load;
}

export function getAdminResources(): Array<AdminResource & { moduleId: string }> {
  return modules.flatMap((module) =>
    module.admin.map((resource) => ({ ...resource, moduleId: module.id })),
  );
}

export function getSearchContribution(type: string): SearchContribution | undefined {
  return modules.find((module) => module.search.type === type)?.search;
}
