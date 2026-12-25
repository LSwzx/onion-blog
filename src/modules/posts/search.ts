import type { SearchRecord } from "../types";
import { withBase } from "../../lib/paths";
import { markdownToPlainText } from "../../lib/text";
import { getPublishedPosts } from "./data";

export async function collectPostSearchRecords(): Promise<SearchRecord[]> {
  const posts = await getPublishedPosts();

  return posts.map((post) => ({
    id: `post:${post.id}`,
    type: "post",
    typeLabel: "文章",
    title: post.data.title,
    summary: post.data.description,
    body: markdownToPlainText(post.body ?? ""),
    keywords: [...post.data.tags, post.data.category],
    category: post.data.category,
    meta: post.data.category,
    url: withBase(`posts/${post.id}/`),
  }));
}
