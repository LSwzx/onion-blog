import readingConfig from "../data/reading-config.json";

export const READ_CONFIG = readingConfig;
export const REQUIRED_POSTS: string[] = readingConfig.requiredPosts;
export const READING_STORAGE_KEY = readingConfig.storageKey;
export const READING_THRESHOLD = readingConfig.threshold;

export function normalizeReadList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const required = new Set(REQUIRED_POSTS);
  return [...new Set(value.filter((item): item is string => typeof item === "string" && required.has(item)))];
}

export function parseReadStorage(raw: string | null): string[] {
  if (!raw) return [];
  try {
    return normalizeReadList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function withReadArticle(ids: string[], slug: string): { ids: string[]; changed: boolean } {
  if (!REQUIRED_POSTS.includes(slug) || ids.includes(slug)) {
    return { ids, changed: false };
  }
  return { ids: [...ids, slug], changed: true };
}

export function isFieldReady(ids: string[]): boolean {
  return REQUIRED_POSTS.every((slug) => ids.includes(slug));
}

export function pageFragmentIndex(pathname: string, base: string): number | null {
  const home = base.endsWith("/") ? base : `${base}/`;
  for (const page of readingConfig.pages) {
    const expected = page.path === "/" ? home : `${home}${page.path.replace(/^\/+/, "")}`;
    if (pathname === expected || pathname === expected.replace(/\/$/, "")) {
      return page.index;
    }
  }
  return null;
}
