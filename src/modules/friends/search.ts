import type { SearchRecord } from "../types";
import { withBase } from "../../lib/paths";
import { getFriendsView } from "./data";

export function collectFriendSearchRecords(): SearchRecord[] {
  const view = getFriendsView();

  return view.groups.flatMap((group) =>
    group.items.map((item) => ({
      id: `friend:${item.id}`,
      type: "friend",
      typeLabel: "友链",
      title: item.name,
      summary: item.description,
      body: "",
      keywords: [group.name],
      meta: group.name,
      url: withBase(`friends/#friend-${item.id}`),
    })),
  );
}
