import { expect } from "@playwright/test";

export async function runSuggestionScenario(page, mode) {
  const desktop = mode === "desktop";
  if (desktop) await expect(page.locator(".task-suggestions")).toHaveCount(0);
  else await expect(page.locator(".pm-rec-item")).toHaveCount(1);
  const launch = page.getByRole("button", { name: /接下来做什么/ }).first();
  await launch.click();
  const dialog = page.getByRole("dialog", { name: "行动助手" });
  const pick = dialog.getByRole("region", { name: "下一步建议" });
  await expect(pick.getByRole("heading")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "查看", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "关闭行动助手" }).click();
  await page.evaluate(() => {
    const fixture = window.__todoFixture;
    fixture.inputs = [];
    fixture.aiRequest = async (request) => {
      if (request.path === "/v1/ai/status") return { status: 200, body: { enabled: true } };
      const { id, mode, input, context } = request.body;
      fixture.inputs.push(input);
      const ask = fixture.inputs.length === 1;
      const target = context.tasks.find((t) => t.title === "没有日期的独立任务");
      return { status: 200, body: {
        id, mode, status: "ready", updatedAt: new Date().toISOString(),
        proposal: {
          summary: ask ? "先确认你想做哪类任务。" : "这项杂事现在就能开始。",
          projectName: "", outcome: "", assumptions: [], tasks: [], reward: null,
          question: ask ? "你想先做项目任务还是杂事？" : null,
          nextAction: ask ? "" : "写下第一步。",
          suggestedTaskId: ask ? null : target.id,
        },
      } };
    };
  });
  await launch.click();
  const input = dialog.getByRole("textbox", { name: "调整建议" });
  const first = await pick.getByRole("heading").innerText();
  await input.fill("我只有十分钟");
  await input.press("Enter");
  await expect(pick).toContainText("你想先做项目任务还是杂事？");
  await input.fill("先做杂事");
  await dialog.getByRole("button", { name: "发送" }).click();
  await expect(pick.getByRole("heading")).toHaveText("没有日期的独立任务");
  const inputs = await page.evaluate(() => window.__todoFixture.inputs);
  expect(inputs).toHaveLength(2);
  for (const text of [first, "我只有十分钟", "你想先做项目任务还是杂事？", "先做杂事"]) {
    expect(inputs[1]).toContain(text);
  }
  await dialog.getByRole("button", { name: "关闭行动助手" }).click();
  if (desktop) await page.getByRole("button", { name: "杂事", exact: true }).click();
  const form = desktop ? page.getByRole("form", { name: "添加独立任务" }) :
    page.getByRole("form", { name: /添加 .* 的任务/ });
  const title = form.getByRole("textbox");
  for (const dated of [true, false]) {
    const name = dated ? "指定截止的任务" : "留空截止的任务";
    await title.fill(name);
    const date = await page.evaluate(() => window.__todoFixture.today);
    if (dated) {
      await form.getByRole("button", { name: "截止日期（可选）", exact: true }).click();
      await page.locator(`[data-calendar-date="${date}"]`).click();
    }
    await form.getByRole("button", { name: "添加", exact: true }).click();
    await expect(title).toHaveValue("");
    const saved = await page.evaluate((name) =>
      window.__todoFixture.current().tasks.find((t) => t.title === name), name);
    expect(saved.deadline?.date ?? null).toBe(dated ? date : null);
  }
}
