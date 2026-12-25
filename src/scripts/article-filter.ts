const archive = document.querySelector<HTMLElement>("[data-article-archive]");

if (archive) {
  const rows = Array.from(archive.querySelectorAll<HTMLElement>("[data-post-row]"));
  const chips = Array.from(archive.querySelectorAll<HTMLButtonElement>("[data-filter]"));
  const status = archive.querySelector<HTMLElement>("[data-archive-status]");
  const empty = archive.querySelector<HTMLElement>("[data-archive-empty]");
  const clearButton = archive.querySelector<HTMLButtonElement>("[data-archive-clear]");
  const total = rows.length;
  const selection = { category: "", tag: "" };

  const valuesFor = (filter: string): string[] =>
    chips
      .filter((chip) => chip.dataset.filter === filter)
      .map((chip) => chip.dataset.value ?? "");

  const normalize = (filter: "category" | "tag", value: string): string =>
    valuesFor(filter).includes(value) ? value : "";

  const initial = new URL(window.location.href).searchParams;
  selection.category = normalize("category", initial.get("category") ?? "");
  selection.tag = normalize("tag", initial.get("tag") ?? "");

  function tagsOf(row: HTMLElement): string[] {
    try {
      const parsed: unknown = JSON.parse(row.dataset.tags ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
    } catch {
      return [];
    }
  }

  function writeUrl(): void {
    const url = new URL(window.location.href);
    if (selection.category) {
      url.searchParams.set("category", selection.category);
    } else {
      url.searchParams.delete("category");
    }
    if (selection.tag) {
      url.searchParams.set("tag", selection.tag);
    } else {
      url.searchParams.delete("tag");
    }
    window.history.replaceState(null, "", url);
  }

  function applyFilters(updateUrl = true): void {
    let visible = 0;

    for (const row of rows) {
      const matchesCategory =
        !selection.category || row.dataset.category === selection.category;
      const matchesTag = !selection.tag || tagsOf(row).includes(selection.tag);
      const show = matchesCategory && matchesTag;
      row.hidden = !show;
      if (show) {
        visible += 1;
      }
    }

    for (const chip of chips) {
      const filter = chip.dataset.filter === "tag" ? "tag" : "category";
      const active = (chip.dataset.value ?? "") === selection[filter];
      chip.classList.toggle("is-active", active);
      chip.setAttribute("aria-pressed", String(active));
    }

    if (status) {
      if (visible === 0) {
        status.textContent = "没有匹配的文章";
      } else if (selection.category || selection.tag) {
        status.textContent = `显示 ${visible} / ${total} 篇文章`;
      } else {
        status.textContent = `共 ${total} 篇文章`;
      }
    }

    if (empty) {
      empty.hidden = visible !== 0;
    }

    if (updateUrl) {
      writeUrl();
    }
  }

  for (const chip of chips) {
    chip.addEventListener("click", () => {
      const filter = chip.dataset.filter === "tag" ? "tag" : "category";
      selection[filter] = chip.dataset.value ?? "";
      applyFilters();
    });
  }

  clearButton?.addEventListener("click", () => {
    selection.category = "";
    selection.tag = "";
    applyFilters();
  });

  applyFilters(false);
}
