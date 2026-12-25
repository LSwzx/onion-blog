const CJK_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * Search indexes plain text, not Markdown punctuation. Code text is kept so a
 * reader can still find an article by an identifier that appears in a snippet.
 */
export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n([\s\S]*?)```/g, " $1 ")
    .replace(/~~~[^\n]*\n([\s\S]*?)~~~/g, " $1 ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/[*_~]/g, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function countCjkCharacters(text: string): number {
  return text.match(CJK_PATTERN)?.length ?? 0;
}

export function countLatinWords(text: string): number {
  const withoutCjk = text.replace(CJK_PATTERN, " ");
  return withoutCjk.match(/[A-Za-z0-9][A-Za-z0-9'_-]*/g)?.length ?? 0;
}

/**
 * Deliberately simple, transparent estimate:
 * 300 CJK characters/minute and 200 Latin-script words/minute, rounded up,
 * with a one-minute floor. It is an estimate, not a measured reading speed.
 */
export function estimateReadingMinutes(markdown: string): number {
  const plain = markdownToPlainText(markdown);
  const cjk = countCjkCharacters(plain);
  const words = countLatinWords(plain);
  return Math.max(1, Math.ceil(cjk / 300 + words / 200));
}

export function formatChineseDate(date: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function formatCompactDate(date: string): string {
  return date.replaceAll("-", ".");
}
