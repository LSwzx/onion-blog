import type { SearchRecord } from "../modules/types";

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORD = /[\p{L}\p{N}]+/gu;

export function normalizeForSearch(value: string): string {
  return value.normalize("NFKC").toLowerCase();
}

/**
 * Spaces are not reliable word boundaries in CJK text. Index unigrams and
 * bigrams for CJK runs so a two-character query such as "站点" matches even
 * when the available word segmenter splits the source differently.
 */
export function tokenizeForSearch(value: string): string[] {
  const normalized = normalizeForSearch(value);
  const tokens = new Set<string>();

  const flushCjk = (run: string): void => {
    if (!run) {
      return;
    }
    const characters = [...run];
    for (let index = 0; index < characters.length; index += 1) {
      tokens.add(characters[index]!);
      if (index > 0) {
        tokens.add(characters[index - 1]! + characters[index]!);
      }
    }
  };

  for (const match of normalized.matchAll(WORD)) {
    let cjkRun = "";
    let otherRun = "";

    const flushOther = (): void => {
      if (otherRun) {
        tokens.add(otherRun);
      }
      otherRun = "";
    };

    for (const character of match[0]) {
      if (CJK_CHAR.test(character)) {
        flushOther();
        cjkRun += character;
      } else {
        flushCjk(cjkRun);
        cjkRun = "";
        otherRun += character;
      }
    }

    flushOther();
    flushCjk(cjkRun);
  }

  return [...tokens];
}

export function getHighlightTerms(query: string): string[] {
  const tokens = tokenizeForSearch(query);
  const multiCharacter = tokens.filter((token) => token.length >= 2);
  const selected = multiCharacter.length > 0 ? multiCharacter : tokens;

  return [...new Set(selected)].sort((a, b) => b.length - a.length);
}

function firstMatchIndex(text: string, terms: string[]): number {
  const lower = text.toLowerCase();
  let earliest = -1;

  for (const term of terms) {
    const index = lower.indexOf(term.toLowerCase());
    if (index !== -1 && (earliest === -1 || index < earliest)) {
      earliest = index;
    }
  }

  return earliest;
}

export function buildSearchExcerpt(record: SearchRecord, terms: string[]): string {
  const body = record.body.replace(/\s+/g, " ").trim();
  const index = body ? firstMatchIndex(body, terms) : -1;

  if (index !== -1) {
    const start = Math.max(0, index - 56);
    const end = Math.min(body.length, index + 160);
    return `${start > 0 ? "…" : ""}${body.slice(start, end)}${end < body.length ? "…" : ""}`;
  }

  return record.summary.replace(/\s+/g, " ").trim();
}

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function splitHighlightSegments(text: string, terms: string[]): HighlightSegment[] {
  if (!text) {
    return [];
  }

  const lower = text.toLowerCase();
  const intervals: Array<[number, number]> = [];

  for (const term of terms) {
    const needle = term.toLowerCase();
    if (!needle) {
      continue;
    }

    let from = 0;
    while (from <= lower.length - needle.length) {
      const index = lower.indexOf(needle, from);
      if (index === -1) {
        break;
      }
      intervals.push([index, index + needle.length]);
      from = index + Math.max(1, needle.length);
    }
  }

  if (intervals.length === 0) {
    return [{ text, match: false }];
  }

  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];

  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1]) {
      last[1] = Math.max(last[1], interval[1]);
    } else {
      merged.push([...interval]);
    }
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), match: false });
    }
    segments.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }

  return segments;
}
