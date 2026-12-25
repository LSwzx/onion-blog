function markBroken(image: HTMLImageElement): void {
  image.classList.add("is-broken");
  image.closest("[data-logo-frame]")?.classList.add("is-fallback");
}

function wireImage(image: HTMLImageElement): void {
  if (image.dataset.logoBound === "true") {
    return;
  }
  image.dataset.logoBound = "true";

  if (image.complete && image.naturalWidth === 0) {
    markBroken(image);
    return;
  }

  image.addEventListener("error", () => markBroken(image), { once: true });
}

document.querySelectorAll<HTMLImageElement>("img[data-logo-image]").forEach(wireImage);
