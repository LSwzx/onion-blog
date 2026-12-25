import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { profile, seo, site } from "../lib/config";
import { absoluteUrl } from "../lib/paths";
import { getPublishedPosts } from "../modules/posts/data";

export const prerender = true;

export const GET: APIRoute = async () => {
  const posts = await getPublishedPosts();
  const latestTimestamp = posts.reduce((latest, post) => {
    const timestamp = Date.parse(`${post.data.updated ?? post.data.date}T00:00:00.000Z`);
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
  }, 0);

  return rss({
    title: site.name,
    description: seo.description,
    // The channel link must include the project-site base path. Individual
    // item links are absolute URLs and already include it.
    site: absoluteUrl(""),
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: new Date(`${post.data.updated ?? post.data.date}T00:00:00.000Z`),
      link: absoluteUrl(`posts/${post.id}/`),
      categories: [post.data.category, ...post.data.tags],
      author: profile.displayName,
    })),
    customData: [
      `<language>${site.language}</language>`,
      `<lastBuildDate>${new Date(latestTimestamp || Date.now()).toUTCString()}</lastBuildDate>`,
      `<copyright>© ${new Date().getFullYear()} ${site.name}</copyright>`,
    ].join(""),
  });
};
