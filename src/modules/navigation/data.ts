import rawNavigation from "../../../content/navigation.json";
import { parseContent } from "../../lib/content-schema";
import { navigationSchema, type NavigationGroup, type NavigationItem } from "./schema";

export interface NavigationGroupWithItems extends NavigationGroup {
  items: NavigationItem[];
}

export interface NavigationView {
  demo: boolean;
  groups: NavigationGroupWithItems[];
}

function sortByOrderThenName<T extends { order: number; name: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name, "zh-CN"),
  );
}

export function getNavigationView(): NavigationView {
  const file = parseContent(navigationSchema, rawNavigation, "content/navigation.json");

  const groups = sortByOrderThenName([...file.groups]).map((group) => ({
    ...group,
    items: sortByOrderThenName(file.items.filter((item) => item.group === group.id)),
  }));

  return { demo: file.demo, groups: groups.filter((group) => group.items.length > 0) };
}
