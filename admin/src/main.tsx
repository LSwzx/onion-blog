import { createRoot } from "react-dom/client";
import "../../src/styles/tokens.css";
import "./styles.css";
import { App } from "./App";

function applyStoredTheme(): void {
  const root = document.documentElement;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("onion-theme");
  } catch {
    saved = null;
  }
  const preference = saved === "dark" || saved === "light" || saved === "system" ? saved : "system";
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  const resolve = (): "dark" | "light" =>
    preference === "system" ? (dark.matches ? "dark" : "light") : preference;
  root.dataset.themePreference = preference;
  root.dataset.theme = resolve();
  root.dataset.effects = "off";
  root.style.colorScheme = resolve();
  dark.addEventListener("change", () => {
    if (root.dataset.themePreference === "system") {
      root.dataset.theme = resolve();
      root.style.colorScheme = resolve();
    }
  });
}

applyStoredTheme();

const root = document.getElementById("root");
if (!root) {
  throw new Error("Admin root element is missing");
}
createRoot(root).render(<App />);
