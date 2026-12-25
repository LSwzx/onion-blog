import {
  EFFECTS_STORAGE_KEY,
  THEME_STORAGE_KEY,
  isThemePreference,
  resolveTheme,
  themeLabel,
  type ThemePreference,
} from "./theme-core";

const root = document.documentElement;
const menu = document.querySelector<HTMLDetailsElement>("#appearance-menu");
const themeInputs = Array.from(
  document.querySelectorAll<HTMLInputElement>('input[name="theme-preference"]'),
);
const effectsToggle = document.querySelector<HTMLInputElement>("#effects-toggle");
const announcement = document.querySelector<HTMLElement>("[data-appearance-announcement]");
const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");

function currentPreference(): ThemePreference {
  return isThemePreference(root.dataset.themePreference)
    ? root.dataset.themePreference
    : "system";
}

function writePreference(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing may reject storage; the in-page theme still works.
  }
}

function announce(message: string): void {
  if (announcement) {
    announcement.textContent = message;
  }
}

function syncUI(): void {
  const preference = currentPreference();
  const resolved = root.dataset.theme === "light" ? "light" : "dark";
  const effects = root.dataset.effects === "on" ? "on" : "off";

  for (const input of themeInputs) {
    input.checked = input.value === preference;
  }

  if (effectsToggle) {
    effectsToggle.checked = effects === "on";
  }

  document.querySelectorAll<HTMLElement>("[data-theme-status]").forEach((element) => {
    element.textContent = resolved;
  });

  document.querySelectorAll<HTMLElement>("[data-theme-preference-status]").forEach((element) => {
    element.textContent = themeLabel(preference);
  });

  document.querySelectorAll<HTMLElement>("[data-effects-status]").forEach((element) => {
    element.textContent = effects;
  });
}

function applyPreference(preference: ThemePreference, persist: boolean): void {
  const resolved = resolveTheme(preference, darkQuery.matches);

  root.dataset.themePreference = preference;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;

  if (persist) {
    writePreference(THEME_STORAGE_KEY, preference);
  }

  syncUI();
  document.dispatchEvent(new CustomEvent("onion:appearancechange"));
}

for (const input of themeInputs) {
  input.addEventListener("change", () => {
    if (input.checked && isThemePreference(input.value)) {
      applyPreference(input.value, true);
      announce(`主题已切换为${themeLabel(input.value)}`);
    }
  });
}

effectsToggle?.addEventListener("change", () => {
  const enabled = effectsToggle.checked;
  root.dataset.effects = enabled ? "on" : "off";
  writePreference(EFFECTS_STORAGE_KEY, enabled ? "on" : "off");
  syncUI();
  announce(
    enabled
      ? "已开启装饰动效；系统开启减少动态时仍会停用"
      : "已关闭装饰动效",
  );
});

document.addEventListener("onion:appearancechange", syncUI);

window.addEventListener("storage", (event) => {
  if (event.key === THEME_STORAGE_KEY && isThemePreference(event.newValue)) {
    applyPreference(event.newValue, false);
  }

  if (event.key === EFFECTS_STORAGE_KEY) {
    root.dataset.effects = event.newValue === "off" ? "off" : "on";
    syncUI();
  }
});

if (menu) {
  document.addEventListener("pointerdown", (event) => {
    if (menu.open && event.target instanceof Node && !menu.contains(event.target)) {
      menu.open = false;
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector<HTMLElement>("summary")?.focus();
    }
  });
}

syncUI();
