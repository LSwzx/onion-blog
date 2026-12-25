const trigger = document.querySelector<HTMLAnchorElement>("[data-search-trigger]");

document.addEventListener("keydown", (event) => {
  if (
    event.altKey ||
    !(event.ctrlKey || event.metaKey) ||
    event.key.toLowerCase() !== "k"
  ) {
    return;
  }

  event.preventDefault();

  const input = document.querySelector<HTMLInputElement>("[data-search-input]");
  if (input) {
    input.focus();
    input.select();
    return;
  }

  if (trigger) {
    const url = new URL(trigger.href, window.location.href);
    url.searchParams.set("focus", "1");
    window.location.assign(url.href);
  }
});
