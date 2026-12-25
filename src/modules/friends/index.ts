import type { ModuleDefinition } from "../types";

export const friendsModule: ModuleDefinition = {
  id: "friends",
  label: "友链",
  description: "按分组与排序展示的 Logo 墙，包含失败占位。",
  basePath: "/friends/",
  navigation: [{ label: "友链", href: "/friends/", order: 30, location: "both" }],
  routes: [
    {
      id: "index",
      getStaticRoutes: () => [{ path: "friends" }],
      load: () => import("./pages/FriendsPage.astro"),
    },
  ],
  search: {
    type: "friend",
    label: "友链",
    collect: async () => (await import("./search")).collectFriendSearchRecords(),
  },
  admin: [{ resource: "friends", label: "友链", editor: "collection" }],
};
