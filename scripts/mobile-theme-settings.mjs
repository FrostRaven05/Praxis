import { chromium, expect } from "@playwright/test";

const browser = await chromium.connectOverCDP("http://127.0.0.1:9223");
try {
  const page = browser.contexts()[0].pages()[0];
  await page.getByRole("navigation", { name: "主导航" })
    .getByRole("button", { name: "我的", exact: true }).click();
  await expect(page.getByText("软件更新", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^(主题颜色|外观)$/)).toHaveCount(0);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await expect.poll(() => page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toUpperCase()
    )).toBe("#C8BDE8");
  }
} finally {
  await browser.close();
}
