import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { initializeTheme } from "./theme-preferences";

afterEach(() => vi.unstubAllGlobals());
it("uses deep iris on startup even with a saved custom accent", () => {
  const dataset = { themeColor: "#A6D6C3" };
  vi.stubGlobal("document", { documentElement: { dataset } });
  vi.stubGlobal("localStorage", { getItem: () => "#123456" });
  initializeTheme();
  expect(dataset.themeColor).toBe("#5E4AE3");
  const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
  expect(css).toContain("--primary-light: #5e4ae3");
  expect(css).toContain("--primary-dark: #5e4ae3");
});
