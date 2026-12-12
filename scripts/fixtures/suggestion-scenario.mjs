import { expect } from "@playwright/test";

export async function runSuggestionScenario(page, mode, evidence) {
  const desktop = mode === "desktop";
  if (!desktop) {
    await expect(page.locator(".pm-bottom button")).toHaveText([
      "今日",
      "杂事",
      "项目",
      "我的",
    ]);
    const nav = page.getByRole("navigation", { name: "主导航" });
    const mine = nav.getByRole("button", { name: "我的" });
    await mine.click();
    await expect(mine).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".pm-top-heading")).toHaveText("我的");
    await expect(page.locator(".mobile-extras")).toBeVisible();
    await nav.getByRole("button", { name: "今日" }).click();
  }
  if (desktop) {
    await expect(page.locator(".today-content")).toContainText(
      "项目甲逾期任务",
    );
    await expect(page.getByRole("region", { name: "建议任务" })).toHaveCount(0);
    await page.evaluate(() => {
      window.__todoFixture.current().tasks[0].plan = null;
      window.dispatchEvent(new Event("praxis-lan-sync"));
    });
    await expect(page.getByRole("button", { name: "更多日程工具" })).toHaveCount(0);
    const sidebar = page.locator(".sidebar");
    const trash = sidebar.getByRole("button", { name: "回收站", exact: true });
    await trash.click();
    await expect(trash).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "回收站", exact: true })).toBeVisible();
    await page.screenshot({ path: evidence + "/desktop-trash.png" });
    await sidebar.getByRole("button", { name: /^今日/ }).click();
  }
  await expect(page.getByRole("region", { name: "建议任务" })).toBeVisible();
  await expect(page.locator(".day-periods, .pm-periods")).toHaveCount(0);
  await page.screenshot({ path: evidence + "/" + mode + "-today.png" });
  const launch = page.getByRole("button", { name: /现在做什么/ }).first();
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "行动助手" });
  const pick = dialog.getByRole("region", { name: "下一步建议" });
  await expect(pick.locator(".pa-next-title")).toHaveCount(1);
  await expect(
    dialog.getByRole("button", { name: "查看", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "关闭行动助手" }).click();
  await page.evaluate(() => {
    const fixture = window.__todoFixture;
    fixture.inputs = [];
    fixture.aiRequest = async (request) => {
      if (request.path === "/v1/ai/status")
        return { status: 200, body: { enabled: true } };
      const { id, mode, input, context } = request.body;
      fixture.inputs.push(input);
      fixture.lastContext = context;
      if (mode === "decompose")
        return {
          status: 200,
          body: {
            id,
            mode,
            status: "ready",
            updatedAt: new Date().toISOString(),
            proposal: {
              summary: "两件杂事",
              projectName: "",
              outcome: "",
              assumptions: [],
              question: null,
              nextAction: "",
              suggestedTaskId: null,
              reward: null,
              tasks: ["取快递", "买牛奶"].map((title, index) => ({
                key: "s" + (index + 1),
                title,
                criteria: title + "完成",
                estimatedMinutes: null,
                dependsOn: [],
              })),
            },
          },
        };
      const ask = fixture.inputs.length === 1;
      const target = context.tasks.find(
        (t) => t.title === "没有日期的独立任务",
      );
      return {
        status: 200,
        body: {
          id,
          mode,
          status: "ready",
          updatedAt: new Date().toISOString(),
          proposal: {
            summary: ask ? "先确认你想做哪类任务。" : "这项杂事现在就能开始。",
            projectName: "",
            outcome: "",
            assumptions: [],
            tasks: [],
            reward: null,
            question: ask ? "你想先做项目任务还是杂事？" : null,
            nextAction: ask ? "" : "写下第一步。",
            suggestedTaskId: ask ? null : target.id,
          },
        },
      };
    };
  });
  await launch.click();
  const input = dialog.getByRole("textbox", { name: "调整建议" });
  const first = await pick.locator(".pa-next-title").innerText();
  await dialog.getByRole("button", { name: "只有 10 分钟" }).click();
  await expect(pick).toContainText("你想先做项目任务还是杂事？");
  await input.fill("先做杂事");
  await dialog.getByRole("button", { name: "发送" }).click();
  await expect(pick.locator(".pa-next-title")).toHaveText("没有日期的独立任务");
  const inputs = await page.evaluate(() => window.__todoFixture.inputs);
  expect(inputs).toHaveLength(2);
  for (const text of [
    first,
    "我只有 10 分钟",
    "你想先做项目任务还是杂事？",
    "先做杂事",
  ]) {
    expect(inputs[1]).toContain(text);
  }
  await dialog.getByRole("button", { name: "关闭行动助手" }).click();
  if (desktop) await page.getByRole("button", { name: /^杂事/ }).click();
  else {
    await page.getByRole("button", { name: "下一周" }).click();
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "杂事" })
      .click();
  }
  await launch.click();
  await expect(dialog.getByRole("heading", { name: "杂事助手" })).toBeVisible();
  await expect(dialog.locator(".pa-candidate-list")).toBeHidden();
  await expect(
    dialog.getByRole("button", { name: "帮我开个头" }),
  ).toBeVisible();
  await page.screenshot({ path: evidence + "/" + mode + "-assistant.png" });
  await dialog.getByRole("button", { name: "帮我开个头" }).click();
  await expect(pick.locator(".pa-next-title")).toHaveText("没有日期的独立任务");
  const misc = await page.evaluate(() => window.__todoFixture.lastContext);
  expect(misc.tasks.some((t) => t.title.includes("项目"))).toBe(false);
  await dialog.getByRole("tab", { name: "整理杂事" }).click();
  await dialog.getByRole("textbox", { name: "杂事内容" }).fill("取快递 买牛奶");
  await dialog.getByRole("button", { name: "生成杂事草稿" }).click();
  await expect(
    dialog.getByRole("checkbox", { name: "归入新建项目" }),
  ).not.toBeChecked();
  await expect(
    dialog.getByRole("button", { name: /确认创建 2 项任务/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.__todoFixture.commands)).toHaveLength(
    0,
  );
  await dialog.getByRole("button", { name: "关闭行动助手" }).click();
  if (!desktop) {
    const quick = page.getByRole("form", { name: "记下杂事" });
    await quick.getByRole("textbox").fill("今天取快递");
    await quick.getByRole("button", { name: "展开可选字段" }).click();
    await page.getByRole("checkbox", { name: /同时加入今日/ }).check();
    await quick.getByRole("button", { name: "添加" }).click();
    await expect(quick.getByRole("textbox")).toHaveValue("");
    const stored = await page.evaluate(() => {
      const f = window.__todoFixture;
      return [f.commands.at(-1).changes[0].data.executionDate, f.today];
    });
    expect(stored[0]).toBe(stored[1]);
    await page
      .getByRole("navigation", { name: "主导航" })
      .getByRole("button", { name: "今日" })
      .click();
    await page.getByRole("button", { name: "下一周" }).click();
  }
  const form = desktop
    ? page.getByRole("form", { name: "添加独立任务" })
    : page.getByRole("form", { name: /添加 .* 的任务/ });
  const title = form.getByRole("textbox");
  for (const dated of [true, false]) {
    const name = dated ? "指定截止的任务" : "留空截止的任务";
    await title.fill(name);
    const date = await page.evaluate(() => window.__todoFixture.today);
    if (dated) {
      await form
        .getByRole("button", { name: "截止日期（可选）", exact: true })
        .click();
      await page.locator(`[data-calendar-date="${date}"]`).click();
    }
    await form.getByRole("button", { name: "添加", exact: true }).click();
    await expect(title).toHaveValue("");
    const saved = await page.evaluate(
      (name) =>
        window.__todoFixture.current().tasks.find((t) => t.title === name),
      name,
    );
    expect(saved.deadline?.date ?? null).toBe(dated ? date : null);
  }
  if (!desktop) {
    await page.getByRole("button", { name: "项目", exact: true }).click();
  }
  await page.getByText("个人项目甲", { exact: true }).first().click();
  await expect(launch).toBeEnabled();
  await page.screenshot({ path: evidence + "/" + mode + "-project.png" });
  if (!desktop) {
    const form = page.getByRole("form", { name: "添加项目任务" });
    await form.getByRole("textbox").fill("今天处理的项目任务");
    await form.getByRole("button", { name: "展开排期选项" }).click();
    await page.getByRole("checkbox", { name: /同时加入今日/ }).check();
    await form.getByRole("button", { name: "添加" }).click();
    await expect(form.getByRole("textbox")).toHaveValue("");
    expect(
      await page.evaluate(() => {
        const f = window.__todoFixture;
        const row = f.commands.at(-1).changes[0].data;
        return (
          row.executionDate === f.today &&
          row.projectId === f.projectA &&
          !row.dueDate
        );
      }),
    ).toBe(true);
  }
  const join = page
    .locator(desktop ? ".row-join-today" : ".m-join-today-btn")
    .first();
  await expect(join).toBeVisible();
  expect((await join.boundingBox()).height).toBeGreaterThanOrEqual(
    desktop ? 36 : 44,
  );
  await launch.click();
  await expect(dialog.locator(".pa-next-title")).toContainText(
    desktop ? "项目甲" : "今天处理的项目任务",
  );
  await dialog.getByRole("tab", { name: "拆成步骤" }).click();
  await expect(dialog.getByRole("textbox", { name: "项目目标" })).toHaveValue(
    "个人项目甲",
  );
  await dialog.getByRole("tab", { name: "现在做什么" }).click();
  const start = dialog.getByRole("button", { name: "开始专注" });
  await expect(start).toHaveText("");
  await expect(start.locator("svg")).toBeVisible();
  await expect(start).toHaveCSS("border-radius", "50%");
  const bounds = await start.boundingBox();
  expect(bounds.width).toBe(bounds.height);
  await start.click();
  await expect(dialog).toHaveCount(0);
  if (!desktop) await page.setViewportSize({ width: 360, height: 740 });
  const timer = page.locator(".focus-bar");
  await expect(timer).toBeVisible();
  await page.screenshot({ path: evidence + "/" + mode + "-focus.png" });
  for (const name of ["暂停", "继续", "结束"]) {
    const button = timer.getByRole("button", { name });
    await expect(button).toBeInViewport();
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await button.click();
  }
  await expect(timer).toHaveCount(0);
  await expect(join).toBeVisible();
}
