import DOMPurify from "dompurify";
import { marked } from "marked";

marked.setOptions({ gfm: true, breaks: false });

export function renderMarkdownPreview(markdown: string, publicSiteBase: string): string {
  const raw = marked.parse(markdown, { async: false }) as string;
  const clean = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "script", "iframe", "object", "embed", "form", "input", "button", "link", "meta"],
    FORBID_ATTR: ["style", "srcdoc"],
  });
  const container = document.createElement("div");
  container.innerHTML = clean;

  for (const anchor of container.querySelectorAll("a")) {
    const href = anchor.getAttribute("href");
    if (!href) {
      continue;
    }
    if (href.startsWith("/") && !href.startsWith("//")) {
      anchor.setAttribute("href", `${publicSiteBase.replace(/\/$/, "")}${href}`);
    }
    if (/^https?:/i.test(anchor.getAttribute("href") ?? "")) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  }

  for (const image of container.querySelectorAll("img")) {
    const src = image.getAttribute("src");
    if (src && src.startsWith("/") && !src.startsWith("//")) {
      image.setAttribute("src", `/api/media?path=${encodeURIComponent(src)}`);
    }
    image.setAttribute("loading", "lazy");
    image.setAttribute("decoding", "async");
  }

  return container.innerHTML;
}
