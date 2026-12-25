const article = document.querySelector<HTMLElement>("[data-article]");

if (article) {
  setupReadingExperience(article);
  setupCodeCopy(article);
  setupImageLightbox(article);
}

function setupReadingExperience(root: HTMLElement): void {
  const content = root.querySelector<HTMLElement>("[data-post-content]");
  const progress = root.querySelector<HTMLElement>("[data-reading-progress]");
  const tocLinks = Array.from(root.querySelectorAll<HTMLAnchorElement>("[data-toc-link]"));

  if (!content) {
    return;
  }
  const contentElement = content;

  const headings: Array<{ link: HTMLAnchorElement; heading: HTMLElement }> = [];
  for (const link of tocLinks) {
    let id = link.hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Keep the raw fragment if it is not valid percent-encoding.
    }

    const heading = id ? document.getElementById(id) : null;
    if (heading) {
      headings.push({ link, heading });
    }
  }

  let scheduled = false;

  function update(): void {
    scheduled = false;

    const rect = contentElement.getBoundingClientRect();
    const consumed = Math.min(Math.max(window.innerHeight - rect.top, 0), rect.height);
    const ratio = rect.height > 0 ? Math.min(1, Math.max(0, consumed / rect.height)) : 0;

    if (progress) {
      progress.style.transform = `scaleX(${ratio.toFixed(4)})`;
    }

    let activeId = "";
    for (const item of headings) {
      if (item.heading.getBoundingClientRect().top <= 150) {
        activeId = item.heading.id;
      }
    }

    for (const item of headings) {
      const active = item.heading.id === activeId;
      item.link.classList.toggle("is-active", active);
      if (active) {
        item.link.setAttribute("aria-current", "location");
      } else {
        item.link.removeAttribute("aria-current");
      }
    }
  }

  function schedule(): void {
    if (!scheduled) {
      scheduled = true;
      window.requestAnimationFrame(update);
    }
  }

  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  update();
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path when permissions deny the async API.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    const legacyDocument = document as unknown as {
      execCommand?: (commandId: string) => boolean;
    };
    copied = legacyDocument.execCommand?.("copy") ?? false;
  } catch {
    copied = false;
  }
  textarea.remove();
  return copied;
}

function setupCodeCopy(root: HTMLElement): void {
  const blocks = root.querySelectorAll<HTMLElement>(".prose pre");

  for (const pre of blocks) {
    if (pre.closest(".code-block")) {
      continue;
    }

    const wrapper = document.createElement("div");
    wrapper.className = "code-block";
    pre.parentNode?.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy";
    button.textContent = "复制";
    button.setAttribute("aria-label", "复制代码");

    let resetTimer: number | undefined;
    button.addEventListener("click", async () => {
      const copied = await copyText(pre.innerText);
      button.dataset.state = copied ? "copied" : "error";
      button.textContent = copied ? "已复制" : "复制失败";
      if (resetTimer) {
        window.clearTimeout(resetTimer);
      }
      resetTimer = window.setTimeout(() => {
        button.dataset.state = "";
        button.textContent = "复制";
      }, 2200);
    });

    wrapper.appendChild(button);
  }
}

function setupImageLightbox(root: HTMLElement): void {
  const dialog = root.querySelector<HTMLDialogElement>("[data-lightbox]");
  const dialogImage = dialog?.querySelector<HTMLImageElement>("[data-lightbox-image]");
  const caption = dialog?.querySelector<HTMLElement>("[data-lightbox-caption]");

  if (!dialog || !dialogImage || !caption || typeof dialog.showModal !== "function") {
    return;
  }

  let lastTrigger: HTMLElement | null = null;

  function open(image: HTMLImageElement, trigger: HTMLElement): void {
    lastTrigger = trigger;
    dialogImage!.src = image.currentSrc || image.src;
    dialogImage!.alt = image.alt;
    caption!.textContent = image.alt || "文章图片";
    dialog!.showModal();
  }

  for (const image of root.querySelectorAll<HTMLImageElement>(".prose img")) {
    if (image.closest("a")) {
      continue;
    }

    image.classList.add("zoomable");
    image.tabIndex = 0;
    image.setAttribute("role", "button");
    image.setAttribute("aria-label", image.alt ? `放大查看图片：${image.alt}` : "放大查看图片");
    image.addEventListener("click", () => open(image, image));
    image.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open(image, image);
      }
    });
  }

  dialog.querySelector("[data-lightbox-close]")?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
  dialog.addEventListener("close", () => {
    dialogImage.removeAttribute("src");
    dialogImage.alt = "";
    lastTrigger?.focus();
  });
}
