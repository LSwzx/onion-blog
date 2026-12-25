import MiniSearch from "minisearch";
import {
  buildSearchExcerpt,
  getHighlightTerms,
  normalizeForSearch,
  splitHighlightSegments,
  tokenizeForSearch,
} from "../lib/search-core";
import type { SearchRecord } from "../modules/types";

interface SearchDocument extends SearchRecord {
  keywordsText: string;
}

const root = document.querySelector<HTMLElement>("[data-search-root]");

if (root) {
  const indexUrl = root.dataset.searchIndexUrl ?? "";
  const input = root.querySelector<HTMLInputElement>("[data-search-input]");
  const form = root.querySelector<HTMLFormElement>(".search-form");
  const clearButton = root.querySelector<HTMLButtonElement>("[data-search-clear]");
  const typeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-search-type]"));
  const summary = root.querySelector<HTMLElement>("[data-search-summary]");
  const resultsList = root.querySelector<HTMLOListElement>("[data-search-results]");
  const emptyState = root.querySelector<HTMLElement>("[data-search-empty]");

  if (input && summary && resultsList && emptyState) {
    startSearch({
      root,
      indexUrl,
      input,
      form,
      clearButton,
      typeButtons,
      summary,
      resultsList,
      emptyState,
    });
  }
}

interface SearchElements {
  root: HTMLElement;
  indexUrl: string;
  input: HTMLInputElement;
  form: HTMLFormElement | null;
  clearButton: HTMLButtonElement | null;
  typeButtons: HTMLButtonElement[];
  summary: HTMLElement;
  resultsList: HTMLOListElement;
  emptyState: HTMLElement;
}

function startSearch(elements: SearchElements): void {
  const { root, indexUrl, input, form, clearButton, typeButtons, summary, resultsList, emptyState } = elements;
  const recordsById = new Map<string, SearchRecord>();
  let index: MiniSearch<SearchDocument> | null = null;
  let indexPromise: Promise<void> | null = null;
  let indexFailed = false;
  let activeType = "all";
  let requestNumber = 0;
  let debounceTimer: number | undefined;

  const url = new URL(window.location.href);
  input.value = url.searchParams.get("q") ?? "";
  const requestedType = url.searchParams.get("type") ?? "all";
  activeType = typeButtons.some((button) => button.dataset.searchType === requestedType)
    ? requestedType
    : "all";

  function syncTypeButtons(): void {
    for (const button of typeButtons) {
      const active = (button.dataset.searchType ?? "all") === activeType;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function syncClearButton(): void {
    if (clearButton) {
      clearButton.hidden = input.value.length === 0;
    }
  }

  function writeUrl(): void {
    const next = new URL(window.location.href);
    const query = input.value.trim();

    if (query) {
      next.searchParams.set("q", query);
    } else {
      next.searchParams.delete("q");
    }
    if (activeType !== "all") {
      next.searchParams.set("type", activeType);
    } else {
      next.searchParams.delete("type");
    }
    next.searchParams.delete("focus");
    window.history.replaceState(null, "", next);
  }

  function showInitial(): void {
    resultsList.replaceChildren();
    resultsList.hidden = true;
    emptyState.hidden = true;
    summary.textContent = "输入关键词开始搜索，结果会实时更新。";
    root.removeAttribute("aria-busy");
  }

  async function ensureIndex(): Promise<void> {
    if (index) {
      return;
    }
    if (!indexPromise) {
      indexPromise = loadIndex();
    }
    await indexPromise;
  }

  async function loadIndex(): Promise<void> {
    root.setAttribute("aria-busy", "true");
    summary.textContent = "正在加载搜索索引…";

    try {
      const response = await fetch(indexUrl, { headers: { accept: "application/json" } });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const records: unknown = await response.json();
      if (!Array.isArray(records)) {
        throw new Error("搜索索引格式不正确");
      }

      const miniSearch = new MiniSearch<SearchDocument>({
        fields: ["title", "summary", "body", "keywordsText", "category"],
        storeFields: ["id", "type", "typeLabel", "title", "summary", "keywords", "category", "meta", "url"],
        tokenize: tokenizeForSearch,
        processTerm: (term) => normalizeForSearch(term) || null,
        searchOptions: {
          boost: { title: 4, summary: 2.2, keywordsText: 2, category: 1.3 },
          prefix: (term: string) => term.length >= 2,
        },
      });

      const documents = records.map((record, position) => {
        if (
          typeof record !== "object" ||
          record === null ||
          !("id" in record) ||
          !("title" in record) ||
          !("type" in record) ||
          !("url" in record)
        ) {
          throw new Error(`搜索索引第 ${position + 1} 条记录不完整`);
        }

        const valid = record as SearchRecord;
        recordsById.set(valid.id, valid);
        return {
          ...valid,
          keywordsText: valid.keywords.join(" "),
        } satisfies SearchDocument;
      });

      miniSearch.addAll(documents);
      index = miniSearch;
    } catch (error) {
      indexFailed = true;
      summary.textContent = "搜索索引加载失败，请刷新页面后重试。";
      root.removeAttribute("aria-busy");
      console.error("Search index failed to load", error);
    }
  }

  function appendHighlighted(element: HTMLElement, text: string, terms: string[]): void {
    for (const segment of splitHighlightSegments(text, terms)) {
      if (segment.match) {
        const mark = document.createElement("mark");
        mark.textContent = segment.text;
        element.append(mark);
      } else {
        element.append(document.createTextNode(segment.text));
      }
    }
  }

  function createResult(record: SearchRecord, terms: string[]): HTMLLIElement {
    const item = document.createElement("li");
    item.className = "search-result";
    item.dataset.contentType = record.type;

    const meta = document.createElement("div");
    meta.className = "search-result__meta";

    const type = document.createElement("span");
    type.className = "search-result__type";
    type.textContent = record.typeLabel;
    meta.append(type);

    if (record.meta) {
      const detail = document.createElement("span");
      detail.className = "search-result__detail";
      detail.textContent = record.meta;
      meta.append(detail);
    }

    const heading = document.createElement("h2");
    heading.className = "search-result__heading";
    const link = document.createElement("a");
    link.className = "search-result__link";
    link.href = record.url;
    appendHighlighted(link, record.title, terms);
    heading.append(link);

    const excerpt = document.createElement("p");
    excerpt.className = "search-result__excerpt";
    appendHighlighted(excerpt, buildSearchExcerpt(record, terms), terms);

    item.append(meta, heading, excerpt);
    return item;
  }

  function renderResults(query: string): void {
    if (!index) {
      return;
    }

    const terms = getHighlightTerms(query);
    const filter = (result: unknown) =>
      activeType === "all" || (result as { type?: string }).type === activeType;
    // Prefer all query terms, then fall back to OR for looser natural-language
    // queries. This keeps "主题系统" from ranking a page that only says
    // "类型系统" while still returning partial matches when nothing is strict.
    let matches = index.search(query, { filter, combineWith: "AND" });
    if (matches.length === 0) {
      matches = index.search(query, { filter, combineWith: "OR" });
    }

    resultsList.replaceChildren();
    root.removeAttribute("aria-busy");

    if (matches.length === 0) {
      resultsList.hidden = true;
      emptyState.hidden = false;
      summary.textContent = `没有找到与“${query}”相关的内容。`;
      return;
    }

    for (const match of matches) {
      const record = recordsById.get(String(match.id));
      if (record) {
        resultsList.append(createResult(record, terms));
      }
    }

    emptyState.hidden = true;
    resultsList.hidden = false;
    summary.textContent = `找到 ${matches.length} 条与“${query}”相关的内容。`;
  }

  async function runSearch(): Promise<void> {
    const current = ++requestNumber;
    const query = input.value.trim();
    writeUrl();

    if (!query) {
      showInitial();
      return;
    }
    if (indexFailed) {
      return;
    }

    await ensureIndex();
    if (current !== requestNumber || !index || indexFailed) {
      return;
    }
    renderResults(query);
  }

  function scheduleSearch(): void {
    if (debounceTimer) {
      window.clearTimeout(debounceTimer);
    }
    debounceTimer = window.setTimeout(() => {
      void runSearch();
    }, 90);
  }

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    void runSearch();
  });

  input.addEventListener("input", () => {
    syncClearButton();
    scheduleSearch();
  });

  clearButton?.addEventListener("click", () => {
    input.value = "";
    syncClearButton();
    void runSearch();
    input.focus();
  });

  for (const button of typeButtons) {
    button.addEventListener("click", () => {
      activeType = button.dataset.searchType ?? "all";
      syncTypeButtons();
      void runSearch();
    });
  }

  syncTypeButtons();
  syncClearButton();

  if (url.searchParams.get("focus") === "1") {
    input.focus();
    input.select();
    writeUrl();
  }

  if (input.value.trim()) {
    void runSearch();
  } else {
    showInitial();
  }
}
