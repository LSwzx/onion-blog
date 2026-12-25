export type NavigationLocation = "header" | "footer";

export interface NavigationContribution {
  label: string;
  href: string;
  order: number;
  location: NavigationLocation | "both";
}

export interface SearchRecord {
  id: string;
  type: string;
  typeLabel: string;
  title: string;
  summary: string;
  body: string;
  keywords: string[];
  category?: string;
  meta?: string;
  url: string;
}

export interface SearchContribution {
  type: string;
  label: string;
  collect: () => Promise<SearchRecord[]>;
}

export interface StaticRoute {
  path: string;
  props?: Record<string, string>;
}

export interface RouteContribution {
  id: string;
  getStaticRoutes: () => Promise<StaticRoute[]> | StaticRoute[];
  /**
   * Loaded lazily so the registry can be imported by navigation/layout code
   * without pulling in page components and creating a circular import.
   * The exact component factory type is Astro's internal compiler type.
   */
  load: () => Promise<{ default: any }>;
}

export interface AdminResource {
  resource: string;
  label: string;
  editor: string;
}

export interface ModuleDefinition {
  id: string;
  label: string;
  description: string;
  basePath: string;
  navigation: NavigationContribution[];
  routes: RouteContribution[];
  search: SearchContribution;
  admin: AdminResource[];
}
