import type { StageBundle } from "../lib/vault";
import { READING_STORAGE_KEY } from "../lib/reading-state";

// The intended pace is 0.5 logical units per tick (20 ticks/s).
// At the default 3x scale that is 30 CSS pixels per second here.
const SCROLL_SPEED = 30;
const CREDITS_HOLD_MS = 9000;
const FADE_MS = 1200;

export function startStage(root: HTMLElement, bundle: StageBundle, homeUrl: string): void {
  const viewport = root.querySelector<HTMLElement>("[data-stage-viewport]");
  const track = root.querySelector<HTMLElement>("[data-stage-track]");
  const credits = root.querySelector<HTMLElement>("[data-stage-credits]");
  if (!viewport || !track || !credits) return;

  track.replaceChildren();
  for (const pair of bundle.pairs) {
    const block = document.createElement("div");
    block.className = `stage__pair stage__pair--${pair.speaker === 0 ? "cyan" : "green"}`;
    const en = document.createElement("p");
    en.className = "stage__pair-en";
    en.textContent = pair.en;
    const zh = document.createElement("p");
    zh.className = "stage__pair-zh";
    zh.textContent = pair.zh;
    block.append(en, zh);
    track.append(block);
  }

  credits.replaceChildren();
  const made = document.createElement("p");
  made.className = "stage__credit-author";
  made.textContent = `原作 ${bundle.meta.originalAuthor}`;
  const translated = document.createElement("p");
  translated.textContent = `译文来自 ${bundle.meta.translationSource}`;
  const links = document.createElement("p");
  links.className = "stage__credit-links";
  const sourceLink = document.createElement("a");
  sourceLink.href = bundle.meta.source;
  sourceLink.target = "_blank";
  sourceLink.rel = "noreferrer";
  sourceLink.textContent = bundle.meta.sourceLabel ?? "来源页面";
  const separator = document.createTextNode(" · ");
  const licenseLink = document.createElement("a");
  licenseLink.href = bundle.meta.licenseUrl;
  licenseLink.target = "_blank";
  licenseLink.rel = "noreferrer";
  licenseLink.textContent = bundle.meta.licenseLabel ?? bundle.meta.license;
  links.append(sourceLink, separator, licenseLink);
  credits.append(made, translated, links);

  viewport.hidden = false;
  credits.hidden = true;
  root.classList.remove("stage--leaving");
  root.hidden = false;
  document.documentElement.classList.add("stage-open");
  viewport.scrollTop = 0;

  let phase: "reading" | "credits" | "leaving" = "reading";
  let frameId = 0;
  let holdTimer = 0;
  let fadeTimer = 0;
  let lastTime = 0;
  let position = 0;
  let textComplete = false;

  const leave = (): void => {
    if (phase === "leaving") return;
    phase = "leaving";
    window.cancelAnimationFrame(frameId);
    window.clearTimeout(holdTimer);
    if (textComplete) {
      try {
        window.localStorage.removeItem(READING_STORAGE_KEY);
      } catch {
        // The page still returns home if storage is unavailable.
      }
    }
    root.classList.add("stage--leaving");
    fadeTimer = window.setTimeout(() => {
      window.location.replace(homeUrl);
    }, FADE_MS);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && phase !== "leaving") {
      event.preventDefault();
      leave();
    }
  };

  const showCredits = (): void => {
    if (phase !== "reading") return;
    phase = "credits";
    textComplete = true;
    window.cancelAnimationFrame(frameId);
    viewport.hidden = true;
    credits.hidden = false;
    holdTimer = window.setTimeout(leave, CREDITS_HOLD_MS);
  };

  const frame = (now: number): void => {
    if (phase !== "reading") return;
    if (lastTime === 0) lastTime = now;
    const deltaSeconds = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    position += deltaSeconds * SCROLL_SPEED;
    const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    viewport.scrollTop = Math.min(position, maxScroll);
    if (position >= maxScroll) {
      showCredits();
      return;
    }
    frameId = window.requestAnimationFrame(frame);
  };

  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pagehide", () => window.clearTimeout(fadeTimer), { once: true });
  window.requestAnimationFrame(() => {
    frameId = window.requestAnimationFrame(frame);
  });
}
