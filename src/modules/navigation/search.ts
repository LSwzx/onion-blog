import type { SearchRecord } from "../types";
import { withBase } from "../../lib/paths";
import { getNavigationView } from "./data";

export function collectNavigationSearchRecords(): SearchRecord[] {
  const view = getNavigationView();

  return view.groups.flatMap((group) =>
    group.items.map((item) => ({
      id: `navigation:${item.id}`,
      type: "navigation",
      typeLabel: "导航",
      title: item.name,
      summary: item.description,
      body: "",
      keywords: [...item.keywords],
      meta: group.name,
      url: withBase(`navigation/#nav-${item.id}`),
    })),
  );
}
