import type { ModuleDefinition } from "../types";

export const postsModule: ModuleDefinition = {
  id: "posts",
  label: "文章",
  description: "Markdown 驱动的文章：列表、筛选、详情与阅读体验。",
  basePath: "/posts/",
  navigation: [{ label: "文章", href: "/posts/", order: 10, location: "both" }],
  routes: [
    {
      id: "index",
      getStaticRoutes: () => [{ path: "posts" }],
      load: () => import("./pages/PostsIndex.astro"),
    },
    {
      id: "detail",
      getStaticRoutes: async () => {
        const { getPublishedPosts } = await import("./data");
        const posts = await getPublishedPosts();
        return posts.map((post) => ({
          path: `posts/${post.id}`,
          props: { slug: post.id },
        }));
      },
      load: () => import("./pages/PostPage.astro"),
    },
  ],
  search: {
    type: "post",
    label: "文章",
    collect: async () => (await import("./search")).collectPostSearchRecords(),
  },
  admin: [{ resource: "posts", label: "文章", editor: "markdown" }],
};
