import { expect, it } from "vitest";
import type { WorkspaceEntity } from "@praxis/storage-mobile";
import { aiRequestSchema } from "../../api/src/ai-contract";
import {
  AI_REVIEW_PRESETS,
  buildAiReviewRequest,
  parseAiReviewProposal,
} from "./ai-review-model";

const taskEntity = (
  id: string,
  title: string,
  status: string,
  extra: Record<string, unknown> = {},
): WorkspaceEntity => ({
  id,
  kind: "task",
  version: 1,
  deleted: false,
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-05T08:00:00Z",
  data: { title, status, ...extra },
});

it("builds a schema-compliant AI review request from workspace facts", () => {
  const openId = "10000000-0000-4000-8000-000000000001";
  const doneId = "10000000-0000-4000-8000-000000000002";
  const projectId = "20000000-0000-4000-8000-000000000001";
  const entities: WorkspaceEntity[] = [
    {
      id: projectId,
      kind: "project",
      version: 1,
      deleted: false,
      createdAt: "2026-12-01T08:00:00Z",
      updatedAt: "2026-12-05T08:00:00Z",
      data: { title: "SmartFrame", status: "active" },
    },
    taskEntity(openId, "修复同步冲突", "blocked", {
      projectId,
      dueDate: "2026-12-04",
    }),
    taskEntity(doneId, "简化行动助手排版", "completed", { projectId }),
  ];

  const request = buildAiReviewRequest(
    {
      rangeKey: "week:2026-11-30:2026-12-06",
      rangeTitle: "本周",
      rangeLabel: "2026-11-30 至 2026-12-06",
      today: "2026-12-06",
      timeZone: "Asia/Shanghai",
      completedCount: 4,
      prevCompleted: 2,
      focusMinutes: 95,
      sessionCount: 4,
      peakPeriodLabel: "晚上",
      peakPct: 60,
      streakDays: 3,
      completedTitles: ["简化行动助手排版"],
      projectRows: [
        {
          id: projectId,
          name: "SmartFrame",
          done: 1,
          total: 2,
          pct: 50,
          focusMinutes: 45,
        },
      ],
      entities,
    },
    AI_REVIEW_PRESETS[0].prompt,
  );

  expect(request.mode).toBe("resume");
  expect(request.context.personal?.scope).toBe("todos");
  expect(request.context.personal?.candidateTaskIds).toEqual([openId]);
  expect(request.context.tasks).toHaveLength(2);
  expect(request.input).toContain("完成任务 4 项（上期 2 项）");
  expect(request.input).toContain("修复同步冲突（SmartFrame）");
  expect(request.input).toContain("简化行动助手排版");
  expect(request.constraints).toContain("复盘与成长");
  expect(
    (aiRequestSchema.properties.mode as { enum: string[] }).enum,
  ).toContain(request.mode);
});

it("parses AI review proposals cleanly and resolves suggested task title", () => {
  const openId = "10000000-0000-4000-8000-000000000001";
  const parsed = parseAiReviewProposal(
    {
      summary: "本周晚间推进效率高，但仍有逾期阻塞项需要收口。",
      projectName: "",
      outcome: "",
      assumptions: ["把大任务拆成 25 分钟能完成的小步", "每天上午先清 1 件逾期项"],
      question: "本周最大的干扰来源是什么？",
      nextAction: "先花 15 分钟排查同步冲突的复现条件",
      tasks: [],
      reward: null,
      suggestedTaskId: openId,
    },
    [taskEntity(openId, "修复同步冲突", "blocked")],
  );

  expect(parsed.summary).toContain("晚间推进效率高");
  expect(parsed.improvements).toHaveLength(2);
  expect(parsed.nextAction).toContain("排查同步冲突");
  expect(parsed.question).toContain("干扰来源");
  expect(parsed.suggestedTaskTitle).toBe("修复同步冲突");
});
