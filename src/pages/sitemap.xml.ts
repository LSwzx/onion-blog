import type { APIRoute } from "astro";
import { absoluteUrl } from "../lib/paths";
import { renderSitemapXml, type SitemapUrl } from "../lib/sitemap";
import { getPublishedPosts } from "../modules/posts/data";
import { getProjects } from "../modules/projects/data";

export const prerender = true;

export const GET: APIRoute = async () => {
  const [posts, projects] = await Promise.all([getPublishedPosts(), getProjects()]);
  const latestPostDate = posts.reduce(
    (latest, post) => {
      const value = post.data.updated ?? post.data.date;
      return value > latest ? value : latest;
    },
    "",
  );

  const entries: SitemapUrl[] = [
    { loc: absoluteUrl(""), ...(latestPostDate ? { lastmod: latestPostDate } : {}) },
    { loc: absoluteUrl("about/") },
    { loc: absoluteUrl("posts/"), ...(latestPostDate ? { lastmod: latestPostDate } : {}) },
    { loc: absoluteUrl("projects/") },
    { loc: absoluteUrl("friends/") },
    { loc: absoluteUrl("navigation/") },
    { loc: absoluteUrl("privacy/") },
    ...posts.map((post) => ({
      loc: absoluteUrl(`posts/${post.id}/`),
      lastmod: post.data.updated ?? post.data.date,
    })),
    ...projects
      .filter((project) => project.hasDetailPage)
      .map((project) => ({ loc: absoluteUrl(`projects/${project.id}/`) })),
  ];

  const uniqueEntries = [...new Map(entries.map((entry) => [entry.loc, entry])).values()];
  return new Response(renderSitemapXml(uniqueEntries), {
    headers: {
      "content-type": "application/xml; charset=utf-8",
    },
  });
};
