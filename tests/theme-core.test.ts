import assert from "node:assert/strict";
import test from "node:test";
import {
  isThemePreference,
  resolveTheme,
  themeLabel,
  THEME_PREFERENCES,
} from "../src/scripts/theme-core.ts";

test("accepts only the three supported theme preferences", () => {
  for (const preference of THEME_PREFERENCES) {
    assert.equal(isThemePreference(preference), true);
  }

  for (const value of ["", "auto", "DARK", null, undefined, 1, {}]) {
    assert.equal(isThemePreference(value), false);
  }
});

test("resolves manual themes without consulting the system", () => {
  assert.equal(resolveTheme("dark", false), "dark");
  assert.equal(resolveTheme("dark", true), "dark");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("light", false), "light");
});

test("system theme follows the current color-scheme preference", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
});

test("provides Chinese labels for the appearance UI", () => {
  assert.equal(themeLabel("system"), "跟随系统");
  assert.equal(themeLabel("dark"), "深色");
  assert.equal(themeLabel("light"), "浅色");
});
