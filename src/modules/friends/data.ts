import rawFriends from "../../../content/friends.json";
import { parseContent } from "../../lib/content-schema";
import { friendsSchema, type FriendGroup, type FriendItem } from "./schema";

export interface FriendGroupWithItems extends FriendGroup {
  items: FriendItem[];
}

export interface FriendsView {
  demo: boolean;
  groups: FriendGroupWithItems[];
}

function sortByOrderThenName<T extends { order: number; name: string }>(items: T[]): T[] {
  return [...items].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name, "zh-CN"),
  );
}

export function getFriendsView(): FriendsView {
  const file = parseContent(friendsSchema, rawFriends, "content/friends.json");

  const groups = sortByOrderThenName([...file.groups]).map((group) => ({
    ...group,
    items: sortByOrderThenName(file.items.filter((item) => item.group === group.id)),
  }));

  return { demo: file.demo, groups: groups.filter((group) => group.items.length > 0) };
}
