import type { WorkspaceEntity } from "@praxis/storage-mobile";
import type {
  AiContextTask,
  AiGenerateRequest,
  AiProposal,
} from "../../api/src/ai-contract";
import { cleanAiProse } from "./ai-prose";

export interface ReviewProjectStat {
  id: string;
  name: string;
  done: number;
  total: number;
  pct: number;
  focusMinutes: number;
}

export interface ReviewFacts {
  rangeKey: string;
  rangeTitle: string;
  rangeLabel: string;
  today: string;
  timeZone: string;
  completedCount: number;
  prevCompleted?: number;
  focusMinutes: number;
  sessionCount: number;
  peakPeriodLabel?: string;
  peakPct?: number;
  streakDays?: number;
  completedTitles: string[];
  projectRows?: ReviewProjectStat[];
  entities: WorkspaceEntity[];
}

export interface AiReviewTurn {
  role: "user" | "assistant";
  text: string;
}

export interface ParsedAiReview {
  summary: string;
  improvements: string[];
  nextAction: string;
  question: string;
  suggestedTaskTitle: string | null;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_STATUSES = new Set([
  "todo",
  "in_progress",
  "blocked",
  "waiting",
  "completed",
  "cancelled",
]);

export const AI_REVIEW_CONSTRAINTS =
  "本次是个人「复盘与成长」AI 深度复盘，只做分析与改进建议，不新建或修改任务。请在 summary 用 2 至 3 句自然具体的中文总结本阶段推进亮点、节奏特征与主要瓶颈；在 assumptions 数组中给出 2 至 4 条具体可落地的优化与改进建议（每条不超过 45 字）；在 nextAction 中写出下一阶段最优先推进的 1 项具体行动；如有启发意义可在 question 提 1 个简短反思问题，否则填 null。严禁出现任务 ID、UUID 或系统术语。";

export const AI_REVIEW_PRESETS = [
  {
    key: "overview",
    label: "全面复盘",
    prompt: "请结合本阶段完成情况、专注记录和未完成积压，做一次全面的复盘与成长建议。",
  },
  {
    key: "bottleneck",
    label: "诊断卡点",
    prompt: "请帮我诊断本阶段的瓶颈、拖延或精力消耗点，并给出 2-3 条直接可落地的改进方法。",
  },
  {
    key: "next",
    label: "下阶段规划",
    prompt: "基于当前项目进度与待办积压，帮我梳理下一阶段最值得优先推进的重点和节奏调整建议。",
  },
] as const;

export function buildAiReviewRequest(
  facts: ReviewFacts,
  userFocus: string,
  history: AiReviewTurn[] = [],
): AiGenerateRequest {
  const projectNames = new Map<string, string>();
  for (const e of facts.entities) {
    if (!e.deleted && e.kind === "project") {
      projectNames.set(e.id, String(e.data.title ?? "").trim() || "未命名项目");
    }
  }

  const liveTasks = facts.entities.filter(
    (e) =>
      !e.deleted &&
      e.kind === "task" &&
      !e.data.archivedAt &&
      UUID_RE.test(e.id),
  );

  const openTasks = liveTasks.filter((t) => {
    const status = String(t.data.status ?? "todo");
    return status !== "completed" && status !== "cancelled";
  });

  const overdueTitles: string[] = [];
  const blockedOrWaitingTitles: string[] = [];
  const openSampleTitles: string[] = [];

  for (const t of openTasks) {
    if (t.data.parentId) continue;
    const title = String(t.data.title ?? "").trim();
    if (!title) continue;
    const projId =
      typeof t.data.projectId === "string" ? t.data.projectId : "";
    const projName = projId ? projectNames.get(projId) : "";
    const label = projName ? `${title}（${projName}）` : title;
    const due = typeof t.data.dueDate === "string" ? t.data.dueDate : "";
    const status = String(t.data.status ?? "todo");
    if (due && DAY_RE.test(due) && due < facts.today && overdueTitles.length < 10) {
      overdueTitles.push(`${label} 截止${due}`);
    }
    if (
      (status === "blocked" || status === "waiting" || t.data.waiting === true) &&
      blockedOrWaitingTitles.length < 8
    ) {
      blockedOrWaitingTitles.push(label);
    }
    if (openSampleTitles.length < 12) {
      openSampleTitles.push(label);
    }
  }

  const contextTasks: AiContextTask[] = [];
  const candidateTaskIds: string[] = [];
  const prioritized = [
    ...openTasks.filter((t) => !t.data.parentId),
    ...liveTasks.filter(
      (t) => String(t.data.status ?? "") === "completed" && !t.data.parentId,
    ),
  ].slice(0, 60);

  for (const t of prioritized) {
    const title = String(t.data.title ?? "").trim().slice(0, 500);
    if (!title) continue;
    const rawStatus = String(t.data.status ?? "todo");
    const status = VALID_STATUSES.has(rawStatus) ? rawStatus : "todo";
    const execDate =
      typeof t.data.executionDate === "string" && DAY_RE.test(t.data.executionDate)
        ? t.data.executionDate
        : null;
    const dueDate =
      typeof t.data.dueDate === "string" && DAY_RE.test(t.data.dueDate)
        ? t.data.dueDate
        : null;
    contextTasks.push({
      id: t.id,
      title,
      status,
      version: Math.max(0, Math.floor(Number(t.version) || 0)),
      parentId: null,
      dependencies: [],
      estimatedMinutes: null,
      executionDate: execDate,
      deadlineDate: dueDate,
    });
    if (status !== "completed" && status !== "cancelled") {
      candidateTaskIds.push(t.id);
    }
  }

  const lines: string[] = [
    `复盘周期：${facts.rangeTitle}（${facts.rangeLabel}），今日日期 ${facts.today}`,
    `核心数据：完成任务 ${facts.completedCount} 项${
      typeof facts.prevCompleted === "number"
        ? `（上期 ${facts.prevCompleted} 项）`
        : ""
    }；专注时长 ${facts.focusMinutes} 分钟（共 ${facts.sessionCount} 次）${
      facts.peakPeriodLabel && facts.peakPct
        ? `；最高效时段 ${facts.peakPeriodLabel}（${facts.peakPct}%）`
        : ""
    }${
      typeof facts.streakDays === "number"
        ? `；连续推进 ${facts.streakDays} 天`
        : ""
    }。`,
  ];

  if (facts.completedTitles.length > 0) {
    lines.push(
      `本阶段已完成（共 ${facts.completedTitles.length} 项，节选）：${facts.completedTitles
        .slice(0, 15)
        .join("、")}`,
    );
  } else {
    lines.push("本阶段暂无已完成任务。");
  }

  if (facts.projectRows && facts.projectRows.length > 0) {
    lines.push(
      `活跃项目进度：${facts.projectRows
        .slice(0, 6)
        .map(
          (p) =>
            `${p.name} ${p.done}/${p.total}(${p.pct}%)${p.focusMinutes > 0 ? ` 专注${p.focusMinutes}m` : ""}`,
        )
        .join("；")}`,
    );
  }

  if (overdueTitles.length > 0) {
    lines.push(`当前逾期未完成：${overdueTitles.join("、")}`);
  }
  if (blockedOrWaitingTitles.length > 0) {
    lines.push(`当前阻塞或等待中：${blockedOrWaitingTitles.join("、")}`);
  }
  if (openSampleTitles.length > 0) {
    lines.push(
      `当前未完成顶层任务（共 ${openTasks.filter((t) => !t.data.parentId).length} 项，节选）：${openSampleTitles.join("、")}`,
    );
  }

  if (history.length > 0) {
    const recent = history.slice(-4);
    lines.push(
      "先前复盘对话：\n" +
        recent
          .map((turn) =>
            turn.role === "user"
              ? `用户追问：${turn.text}`
              : `上轮复盘：${turn.text}`,
          )
          .join("\n"),
    );
  }

  lines.push(`本次复盘要求：${userFocus.trim() || AI_REVIEW_PRESETS[0].prompt}`);

  const input = lines.join("\n").slice(0, 7800);

  return {
    id: crypto.randomUUID(),
    mode: "resume",
    input,
    constraints: AI_REVIEW_CONSTRAINTS,
    context: {
      date: DAY_RE.test(facts.today) ? facts.today : new Date().toISOString().slice(0, 10),
      timeZone: facts.timeZone || "Asia/Shanghai",
      project: null,
      tasks: contextTasks,
      source: null,
      personal: {
        scope: "todos",
        readAt: new Date().toISOString(),
        candidateTaskIds: candidateTaskIds.slice(0, 50),
      },
    },
  };
}

export function parseAiReviewProposal(
  proposal: AiProposal,
  entities: WorkspaceEntity[],
): ParsedAiReview {
  const summary = cleanAiProse(proposal.summary ?? "");
  const improvements = (proposal.assumptions ?? [])
    .map((item) => cleanAiProse(item))
    .filter(Boolean)
    .slice(0, 5);
  const nextAction = cleanAiProse(proposal.nextAction ?? "");
  const question = cleanAiProse(proposal.question ?? "");
  const matchedTask = proposal.suggestedTaskId
    ? entities.find((e) => !e.deleted && e.kind === "task" && e.id === proposal.suggestedTaskId)
    : undefined;
  const suggestedTaskTitle = matchedTask
    ? String(matchedTask.data.title ?? "").trim() || null
    : null;
  return {
    summary,
    improvements,
    nextAction,
    question,
    suggestedTaskTitle,
  };
}
