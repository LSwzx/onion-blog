export interface GiscusSettings {
  repo: string;
  repoId: string;
  category: string;
  categoryId: string;
  mapping: string;
  strict: "0" | "1";
  reactionsEnabled: "0" | "1";
  emitMetadata: "0" | "1";
  inputPosition: "top" | "bottom";
  theme: string;
  lang: string;
}

export interface GiscusConfigLike extends GiscusSettings {
  enabled: boolean;
}

/**
 * Returns the minimal configuration needed by the Giscus client script.
 * An enabled flag alone is not enough: incomplete IDs would create a broken
 * third-party embed, so the component stays off until all required values exist.
 */
export function getGiscusSettings(config: GiscusConfigLike): GiscusSettings | null {
  if (!config.enabled) {
    return null;
  }

  const repo = config.repo.trim();
  const repoId = config.repoId.trim();
  const category = config.category.trim();
  const categoryId = config.categoryId.trim();
  if (!repo || !repoId || !category || !categoryId) {
    return null;
  }

  return {
    repo,
    repoId,
    category,
    categoryId,
    mapping: config.mapping,
    strict: config.strict,
    reactionsEnabled: config.reactionsEnabled,
    emitMetadata: config.emitMetadata,
    inputPosition: config.inputPosition,
    theme: config.theme,
    lang: config.lang,
  };
}

export function giscusScriptAttributes(settings: GiscusSettings): Record<string, string> {
  return {
    "data-repo": settings.repo,
    "data-repo-id": settings.repoId,
    "data-category": settings.category,
    "data-category-id": settings.categoryId,
    "data-mapping": settings.mapping,
    "data-strict": settings.strict,
    "data-reactions-enabled": settings.reactionsEnabled,
    "data-emit-metadata": settings.emitMetadata,
    "data-input-position": settings.inputPosition,
    "data-theme": settings.theme,
    "data-lang": settings.lang,
    "data-loading": "lazy",
  };
}
