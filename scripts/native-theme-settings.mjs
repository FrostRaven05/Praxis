import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import net from "node:net";

const root = resolve(import.meta.dirname, "..");
const exe = resolve(
  root,
  process.argv[2] ?? "apps/desktop/src-tauri/target/debug/praxis-desktop.exe",
);
const evidence = resolve(process.env.PRAXIS_UI_EVIDENCE ?? join(root, ".scratch/purple-theme"));
await mkdir(evidence, { recursive: true });
const data = await mkdtemp(join(root, ".tools/theme-settings-qa-"));
let browser, child, page;
let launchCount = 0;
const errors = [],
  checks = [];
async function start() {
  const server = net.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  child = spawn(exe, [], {
    cwd: root,
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      PRAXIS_DATA_DIR: data,
      WEBVIEW2_USER_DATA_FOLDER: join(data, "webview-" + ++launchCount),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-debugging-address=127.0.0.1`,
    },
  });
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null)
      throw new Error(`Desktop exited: ${child.exitCode}`);
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
        timeout: 1000,
      });
      break;
    } catch {
      await delay(250);
    }
  }
  if (!browser) throw new Error("Desktop did not start");
  page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.locator(".sidebar-account").waitFor();
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.emulateMedia({ colorScheme: "light" });
}
try {
  await writeFile(join(data, "appearance.json"), JSON.stringify({color: "#D1453B"}));
  await start();
  await expect(page.locator(".account-avatar svg")).toBeVisible();
  await page.getByRole("button", {name: "设置", exact: true}).click();
  await expect(page.getByRole("button", {name: "外观", exact: true})).toHaveCount(0);
  await expect(page.getByRole("button", {name: "通用", exact: true})).toBeVisible();
  await expect(page.locator('input[type="color"], [role="radio"]')).toHaveCount(0);
  for (const colorScheme of ["light","dark"]) {
    await page.emulateMedia({colorScheme});
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim().toUpperCase())).toBe("#C8BDE8");
    await page.screenshot({path:join(evidence, "theme-"+colorScheme+".png")});
  }
  checks.push("Purple accent survives legacy preferences in light and dark modes; appearance settings removed and profile icon visible.");
  expect(errors).toEqual([]);
  await writeFile(
    join(evidence, "verification.json"),
    JSON.stringify({ checks, errors }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors }, null, 2));
} catch (error) {
  if (page && !page.isClosed())
    await page
      .screenshot({ path: join(evidence, "failure.png"), fullPage: true })
      .catch(() => {});
  throw error;
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) child.kill();
}
