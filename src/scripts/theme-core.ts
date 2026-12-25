export const THEME_PREFERENCES = ["system", "dark", "light"] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = Exclude<ThemePreference, "system">;

export const THEME_STORAGE_KEY = "onion-theme";
export const EFFECTS_STORAGE_KEY = "onion-effects";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark ? "dark" : "light";
  }

  return preference;
}

export function themeLabel(preference: ThemePreference): string {
  switch (preference) {
    case "dark":
      return "深色";
    case "light":
      return "浅色";
    default:
      return "跟随系统";
  }
}
