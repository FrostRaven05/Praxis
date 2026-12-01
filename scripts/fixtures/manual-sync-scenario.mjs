import { expect } from "@playwright/test";

export async function runSyncScenario(page, mode) {
  if (mode === "desktop") {
    await expect(page.locator(".today-content")).toBeVisible();
    const counts = await page.evaluate(() => window.__todoFixture.nativeReads);
    expect(counts.productivity_snapshot).toBe(1);
    expect(counts.trash_snapshot ?? 0).toBe(0);
  }
  await page.getByRole("button", { name: "杂事", exact: true }).first().click();
  await expect(
    page.getByText("没有日期的独立任务", { exact: true }).first(),
  ).toBeVisible();
  await page.evaluate((mode) => {
    const fixture = window.__todoFixture;
    const applyRemote = () => {
      const task = fixture
        .current()
        .tasks.find((t) => t.title === "没有日期的独立任务");
      if (task) {
        task.title = "另一台设备更新的任务";
        task.version++;
      }
    };
    fixture.syncCalls = 0;
    const waitForSync = async () => {
      fixture.syncCalls++;
      if (fixture.syncCalls === 1)
        await new Promise((resolve) => {
          fixture.releaseSync = resolve;
        });
    };
    if (mode === "desktop") {
      const original = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (name, args) => {
        if (name !== "lan_sync_now") return original(name, args);
        await waitForSync();
        applyRemote();
        return { state: "online", entityConflicts: 0, entityPending: 0 };
      };
    } else {
      fixture.mobileStorage.lanBind = async () => {};
      fixture.mobileStorage.entityState = async () => ({
        active: true,
        cursor: 0,
        generation: "fixture",
        conflicts: [],
        rejected: null,
      });
      fixture.mobileStorage.entityPull = async () => applyRemote();
      fixture.queued = Array.from({ length: 12 }, () => ({
        operationId: crypto.randomUUID(),
      }));
      fixture.mobileStorage.entityPrepare = async () =>
        fixture.queued[0] ?? null;
      fixture.mobileStorage.entityAck = async (command, entities) => {
        if (
          fixture.queued[0]?.operationId !== command.operationId ||
          !Array.isArray(entities)
        )
          throw Error("测试批次确认不一致");
        fixture.queued.shift();
      };
      fixture.syncPlugin = {
        status: async () => ({ configured: true, databaseName: "praxis" }),
        request: async ({ method }) => {
          await waitForSync();
          if (method === "POST")
            return {
              status: 200,
              body: { generation: "fixture", entities: [] },
            };
          return {
            status: 200,
            body: {
              generation: "fixture",
              changes: [],
              hasMore: false,
              cursor: 0,
            },
          };
        },
      };
    }
  }, mode);
  const sync = page.getByRole("button", { name: /同步并刷新/ });
  await expect(sync).toBeVisible({ timeout: 3000 });
  await sync.click();
  await expect
    .poll(() => page.evaluate(() => window.__todoFixture.syncCalls))
    .toBe(1);
  await expect(sync).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.evaluate(() => window.__todoFixture.releaseSync());
  await expect(
    page.getByText("另一台设备更新的任务", { exact: true }).first(),
  ).toBeVisible();
  await expect(sync).toBeEnabled();
  if (mode === "desktop") {
    const list = page.getByRole("navigation", { name: "项目列表" });
    await expect(list.getByText("个人项目甲", { exact: true })).toBeVisible();
    await page.evaluate(() => {
      const f = window.__todoFixture;
      const invoke = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (name, args) => {
        if (name === "lan_sync_now") {
          f.current().projects[0].name = "慢速读取后的项目";
          return { state: "online", entityConflicts: 1 };
        }
        if (name === "list_projects")
          await new Promise((r) => setTimeout(r, 1600));
        return invoke(name, args);
      };
    });
    await sync.click();
    await expect(
      list.getByText("慢速读取后的项目", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } else {
    expect(await page.evaluate(() => window.__todoFixture.queued.length)).toBe(
      0,
    );
    await page.evaluate(() => {
      const f = window.__todoFixture;
      let pass = 0,
        reads = 0;
      f.mobileStorage.lanBind = async () => {
        pass++;
        reads = 0;
      };
      f.syncPlugin.request = async () => {
        if (pass === 1 && ++reads === 2)
          await new Promise((resolve) => {
            f.finishBackground = resolve;
          });
        return {
          status: 200,
          body: {
            generation: "fixture",
            changes: [],
            hasMore: false,
            cursor: 0,
          },
        };
      };
      f.mobileStorage.entityPull = async () => {
        const t = f
          .current()
          .tasks.find((t) => t.title === "另一台设备更新的任务");
        if (pass === 2 && t) {
          t.title = "点击后重新拉取的任务";
          t.version++;
        }
      };
      window.dispatchEvent(new Event("online"));
    });
    await page.waitForFunction(() => !!window.__todoFixture.finishBackground);
    await sync.click();
    await expect(sync).toBeDisabled();
    await page.evaluate(() => window.__todoFixture.finishBackground());
    await expect(
      page.getByText("点击后重新拉取的任务", { exact: true }).first(),
    ).toBeVisible();
    await expect(sync).toBeEnabled();
    // The first pull committed, then the service went offline before the final pull.
    await page.evaluate(() => {
      const f = window.__todoFixture;
      let reads = 0;
      f.syncPlugin.request = async () => ({
        status: ++reads === 1 ? 200 : 503,
        body: { generation: "fixture", changes: [], hasMore: false, cursor: 0 },
      });
      f.mobileStorage.entityPull = async () => {
        const task = f
          .current()
          .tasks.find((t) => t.title === "点击后重新拉取的任务");
        if (task) {
          task.title = "断网前已收到的任务";
          task.version++;
        }
      };
    });
    await sync.click();
    await expect(
      page.getByText("断网前已收到的任务", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: /503/ }),
    ).toBeVisible();
  }
  if (mode === "desktop") {
    await page.evaluate(() => {
      const original = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = (name, args) => {
        if (name === "lan_sync_status")
          return Promise.resolve({ entityConflicts: 1, message: "UNIQUE constraint failed: daily_plan_items.owner_id, daily_plan_items.task_id, daily_plan_items.execution_date" });
        if (name === "lan_entity_conflicts")
          return Promise.resolve([{
            operationId: "a", token: "snapshot-a",
            bases: { t: { title: "旧名", notes: "原备注", priority: 1, tags: ["旧标签"] } },
            local: [{ id:"t", kind:"task", data:{title:"本机名",notes:"本机备注",priority:2,tags:["本机标签"]},deleted:false }],
            remote: [{ id:"t", kind:"task", data:{title:"云端名",notes:"云端备注",priority:1,tags:["旧标签","云端标签"]},deleted:false }],
          }]);
        if (name === "lan_entity_resolve") {
          window.__todoFixture.resolution = args;
          return Promise.resolve();
        }
        return original(name, args);
      };
    });
    const repair = page.getByRole("button", { name: "处理冲突" });
    await repair.click();
    const dialog = page.getByRole("dialog", { name: "处理同步冲突" });
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate(el => el.matches(":modal"))).toBe(true);
    await expect(dialog).toContainText("同一任务在同一天有重复安排");
    await expect(dialog.getByRole("radio")).toHaveCount(4);
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    const save = dialog.getByRole("button",{name:"保存合并结果"});
    await expect(save).toBeDisabled();
    await dialog.getByRole("radio",{name:"标题 · 云端"}).check();
    await dialog.getByRole("radio",{name:"备注 · 本机"}).check();
    await save.click();
    await expect.poll(() => page.evaluate(() => window.__todoFixture.resolution?.merged[0].data)).toEqual({
      title:"云端名", notes:"本机备注", priority:2, tags:["云端标签","本机标签"]
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(repair).toBeFocused();
  }
}
