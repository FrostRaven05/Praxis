import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { initializeTheme } from "./theme-preferences";

afterEach(() => vi.unstubAllGlobals());
it("uses purple on startup even with a saved custom accent", () => {
  const dataset = { themeColor: "#A6D6C3" };
  vi.stubGlobal("document", { documentElement: { dataset } });
  vi.stubGlobal("localStorage", { getItem: () => "#123456" });
  initializeTheme();
  expect(dataset.themeColor).toBe("#C8BDE8");
  const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
  expect(css).toContain("--primary-light: #c8bde8");
  expect(css).toContain("--primary-dark: #c8bde8");
});
