import fieldRecord from "../generated/field.json";
import { FIELD_RECORD_PASSPHRASE } from "../lib/field-passphrase";
import {
  READ_CONFIG,
  READING_STORAGE_KEY,
  isFieldReady,
  pageFragmentIndex,
  parseReadStorage,
  withReadArticle,
} from "../lib/reading-state";
import { decryptRecord, type FieldBundle, type SealedRecord } from "../lib/vault";

function readIds(): string[] {
  try {
    return parseReadStorage(localStorage.getItem(READING_STORAGE_KEY));
  } catch {
    return [];
  }
}

function saveIds(ids: string[]): void {
  try {
    localStorage.setItem(READING_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Storage can be unavailable in private contexts; the page still works.
  }
}

let fieldPromise: Promise<FieldBundle | null> | null = null;
let renderedPiece: number | null = null;

function loadField(): Promise<FieldBundle | null> {
  fieldPromise ??= decryptRecord<FieldBundle>(fieldRecord as unknown as SealedRecord, FIELD_RECORD_PASSPHRASE);
  return fieldPromise;
}

async function applyFieldState(): Promise<void> {
  const ready = isFieldReady(readIds());
  const hint = document.querySelector<HTMLElement>("[data-field-hint]");
  if (hint) hint.hidden = !ready;

  const layer = document.querySelector<HTMLElement>("[data-field-layer]");
  if (!layer) return;
  if (!ready) {
    layer.replaceChildren();
    layer.classList.remove("is-visible", "is-revealed");
    renderedPiece = null;
    return;
  }

  const index = pageFragmentIndex(window.location.pathname, import.meta.env.BASE_URL);
  if (index === null || renderedPiece === index) return;
  const bundle = await loadField();
  const piece = bundle?.pieces?.[index];
  if (!piece) return;
  layer.innerHTML = piece;
  layer.dataset.piece = String(index);
  layer.classList.add("is-visible");
  renderedPiece = index;
  window.requestAnimationFrame(() => layer.classList.add("is-revealed"));
}

function setupReadingProgress(): void {
  const article = document.querySelector<HTMLElement>("[data-entry-id]");
  if (!article) return;
  const slug = article.dataset.entryId;
  const content = article.querySelector<HTMLElement>("[data-post-content]");
  if (!slug || !content) return;

  let marked = false;
  let scheduled = false;
  const update = (): void => {
    scheduled = false;
    if (marked) return;
    const rect = content.getBoundingClientRect();
    const consumed = Math.min(Math.max(window.innerHeight - rect.top, 0), rect.height);
    const ratio = rect.height > 0 ? Math.min(1, Math.max(0, consumed / rect.height)) : 0;
    if (ratio < READ_CONFIG.threshold) return;
    marked = true;
    const result = withReadArticle(readIds(), slug);
    if (result.changed) saveIds(result.ids);
    void applyFieldState();
  };
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  window.addEventListener("load", schedule, { once: true });
  for (const image of content.querySelectorAll("img")) {
    if (!image.complete) image.addEventListener("load", schedule, { once: true });
  }
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(schedule).observe(content);
  }
  update();
}

window.addEventListener("storage", (event) => {
  if (event.key === READING_STORAGE_KEY) void applyFieldState();
});

setupReadingProgress();
void applyFieldState();
