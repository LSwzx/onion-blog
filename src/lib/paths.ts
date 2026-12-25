import { site } from "./config";

function normalizedBase(): string {
  // `import.meta.env` is injected by Astro/Vite. Falling back to the validated
  // site config keeps pure SEO helpers importable by Node unit tests too.
  const base = import.meta.env?.BASE_URL || site.base || "/";
  const withLeadingSlash = base.startsWith("/") ? base : `/${base}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

export function isExternalHref(href: string): boolean {
  return /^(?:https?:)?\/\//i.test(href) || href.startsWith("mailto:") || href.startsWith("tel:");
}

/**
 * GitHub Pages 项目站部署在子路径下，所有站内 URL 都必须经过这里。
 * 外链、mailto 与纯锚点保持原样。
 */
export function withBase(href = ""): string {
  if (href === "") {
    return normalizedBase();
  }

  if (isExternalHref(href) || href.startsWith("#")) {
    return href;
  }

  const match = /^([^?#]*)(.*)$/.exec(href);
  const pathname = match?.[1] ?? href;
  const suffix = match?.[2] ?? "";

  return `${normalizedBase()}${pathname.replace(/^\/+/, "")}${suffix}`;
}

export function resolveHref(href: string, external?: boolean): string {
  return external || isExternalHref(href) ? href : withBase(href);
}

export function absoluteUrl(href = ""): string {
  return new URL(withBase(href), site.url).toString();
}

export function isActivePath(currentPathname: string, targetHref: string): boolean {
  const target = withBase(targetHref);
  const home = withBase("/");

  if (target === home) {
    return currentPathname === home || currentPathname === home.replace(/\/$/, "");
  }

  return currentPathname === target || currentPathname.startsWith(target);
}
