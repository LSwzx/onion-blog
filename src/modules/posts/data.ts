import { getCollection, type CollectionEntry } from "astro:content";

export type PostEntry = CollectionEntry<"posts">;

function comparePostsNewestFirst(a: PostEntry, b: PostEntry): number {
  return b.data.date.localeCompare(a.data.date) || a.id.localeCompare(b.id);
}

export async function getPublishedPosts(): Promise<PostEntry[]> {
  const entries = await getCollection("posts", ({ data }) => data.status === "published");
  return [...entries].sort(comparePostsNewestFirst);
}

export async function getAdjacentPosts(postId: string): Promise<{
  newer?: PostEntry;
  older?: PostEntry;
}> {
  const posts = await getPublishedPosts();
  const index = posts.findIndex((post) => post.id === postId);

  if (index === -1) {
    return {};
  }

  return {
    newer: index > 0 ? posts[index - 1] : undefined,
    older: index < posts.length - 1 ? posts[index + 1] : undefined,
  };
}

export interface PostTaxonomy {
  categories: Array<{ name: string; count: number }>;
  tags: Array<{ name: string; count: number }>;
}

export function collectPostTaxonomy(posts: PostEntry[]): PostTaxonomy {
  const categories = new Map<string, number>();
  const tags = new Map<string, number>();

  for (const post of posts) {
    categories.set(post.data.category, (categories.get(post.data.category) ?? 0) + 1);
    for (const tag of post.data.tags) {
      tags.set(tag, (tags.get(tag) ?? 0) + 1);
    }
  }

  const sortByCountThenName = (a: [string, number], b: [string, number]): number =>
    b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN");

  return {
    categories: [...categories.entries()]
      .sort(sortByCountThenName)
      .map(([name, count]) => ({ name, count })),
    tags: [...tags.entries()]
      .sort(sortByCountThenName)
      .map(([name, count]) => ({ name, count })),
  };
}
