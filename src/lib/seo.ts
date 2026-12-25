import { profile, site } from "./config";
import { absoluteUrl } from "./paths";

export interface SocialImage {
  url: string;
  alt: string;
  width?: number;
  height?: number;
  type?: string;
}

export const DEFAULT_SOCIAL_IMAGE = {
  path: "images/og-default.png",
  width: 1200,
  height: 630,
  type: "image/png",
} as const;

function isRasterImage(value: string): boolean {
  return /\.(?:jpe?g|png|webp|gif|avif)(?:$|[?#])/i.test(value);
}

export function socialImageFor(cover?: string, alt?: string): SocialImage {
  const trimmed = cover?.trim() ?? "";
  if (trimmed && isRasterImage(trimmed)) {
    return {
      url: absoluteUrl(trimmed),
      alt: alt ?? `${site.name} 内容图片`,
    };
  }

  return {
    url: absoluteUrl(DEFAULT_SOCIAL_IMAGE.path),
    alt: `${site.name}：个人技术博客与开发者作品集`,
    width: DEFAULT_SOCIAL_IMAGE.width,
    height: DEFAULT_SOCIAL_IMAGE.height,
    type: DEFAULT_SOCIAL_IMAGE.type,
  };
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function isoDateTime(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

export function websiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    url: absoluteUrl(""),
    description: site.description,
    inLanguage: site.language,
    potentialAction: {
      "@type": "SearchAction",
      target: `${absoluteUrl("search/")}?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export interface BlogPostingInput {
  id: string;
  title: string;
  description: string;
  date: string;
  updated?: string;
  category: string;
  tags: string[];
  cover?: string;
}

export function blogPostingJsonLd(post: BlogPostingInput): Record<string, unknown> {
  const url = absoluteUrl(`posts/${post.id}/`);
  const image = socialImageFor(post.cover, `${post.title} 封面`);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    inLanguage: site.language,
    datePublished: post.date,
    dateModified: post.updated ?? post.date,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    image: [image.url],
    articleSection: post.category,
    keywords: post.tags,
    author: {
      "@type": "Person",
      name: profile.displayName,
      url: absoluteUrl("about/"),
    },
    publisher: {
      "@type": "Organization",
      name: site.name,
      url: absoluteUrl(""),
    },
  };
}

export interface ProjectJsonLdInput {
  id: string;
  name: string;
  description: string;
  techStack: string[];
  github?: string;
  demo?: string;
  cover?: string;
}

export function projectJsonLd(project: ProjectJsonLdInput): Record<string, unknown> {
  const url = absoluteUrl(`projects/${project.id}/`);
  const image = socialImageFor(project.cover, `${project.name} 封面`);
  const sameAs = [project.github, project.demo].filter((value): value is string => Boolean(value));
  return {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: project.name,
    description: project.description,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    image: [image.url],
    keywords: project.techStack,
    ...(sameAs.length > 0 ? { sameAs } : {}),
    isPartOf: { "@type": "WebSite", name: site.name, url: absoluteUrl("") },
  };
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
