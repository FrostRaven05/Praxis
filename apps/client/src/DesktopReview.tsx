import { useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceEntity } from "@praxis/storage-mobile";
import type { SyncedEntity } from "./LanSyncStatus";
import { invoke } from "./native-recovery";
import { feedbackMessage } from "./feedback-message";
import { RetriableCommands } from "../../../packages/application/src/retriable-commands";
import {
  dayMetrics,
  finitePositive,
  shiftDay,
  timestampDay,
} from "./mobile/mobile-dashboard-model";
import { ProjectIcon, projectSwatchColor } from "./ProjectIcon";
import { ReviewView } from "./ReviewView";
import "./reviews.css";

type RangeMode = "yesterday" | "week" | "month";
type ReflectionNotes = { win: string; stuck: string; next: string };
type ArchiveCommand = {
  operationId: string;
  occurredAt: string;
  action: Record<string, unknown>;
};

const notesStoragePrefix = "praxis.review.notes.v1";
const archiveRetries = new RetriableCommands<ArchiveCommand>();
const weekdayLabels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function readSavedNotes(key: string): ReflectionNotes {
  try {
    const raw = localStorage.getItem(`${notesStoragePrefix}:${key}`);
    if (!raw) return { win: "", stuck: "", next: "" };
    const parsed = JSON.parse(raw) as Partial<ReflectionNotes>;
    return {
      win: typeof parsed.win === "string" ? parsed.win : "",
      stuck: typeof parsed.stuck === "string" ? parsed.stuck : "",
      next: typeof parsed.next === "string" ? parsed.next : "",
    };
  } catch {
    return { win: "", stuck: "", next: "" };
  }
}

function writeSavedNotes(key: string, notes: ReflectionNotes) {
  try {
    localStorage.setItem(`${notesStoragePrefix}:${key}`, JSON.stringify(notes));
  } catch {
    /* 隐私模式写不进本地缓存时保留当前输入状态。 */
  }
}

function localHourInZone(value: unknown, timeZone: string): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).formatToParts(date);
    const hourText = parts.find((p) => p.type === "hour")?.value;
    if (!hourText) return null;
    const hour = Number(hourText);
    return Number.isFinite(hour) ? hour % 24 : null;
  } catch {
    return date.getUTCHours();
  }
}

function periodForHour(hour: number): "morning" | "afternoon" | "evening" {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

function formatFocusDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  if (mins >= 60) return `${(mins / 60).toFixed(1)} 小时`;
  return `${mins} 分钟`;
}

function openProject(id: string) {
  window.dispatchEvent(new CustomEvent("praxis-work-project", { detail: id }));
}

export function DesktopReview({
  today,
  timeZone,
  onBusyChange,
}: {
  today: string;
  timeZone: string;
  onBusyChange: (busy: boolean) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState("");
  const [archiveStatus, setArchiveStatus] = useState("");
  const archiveLock = useRef(false);

  const [range, setRange] = useState<RangeMode>("week");
  const [entities, setEntities] = useState<WorkspaceEntity[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  const yesterday = shiftDay(today, -1);
  const weekOffset = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = shiftDay(today, -weekOffset);
  const weekEnd = shiftDay(weekStart, 6);
  const monthStart = shiftDay(today, -29);

  const rangeStart =
    range === "yesterday"
      ? yesterday
      : range === "week"
        ? weekStart
        : monthStart;
  const rangeEnd =
    range === "yesterday" ? yesterday : range === "week" ? weekEnd : today;
  const notesKey = `${range}:${rangeStart}:${rangeEnd}`;

  const [notes, setNotes] = useState<ReflectionNotes>(() =>
    readSavedNotes(notesKey),
  );
  const [autoSavedAt, setAutoSavedAt] = useState(false);

  useEffect(() => {
    setNotes(readSavedNotes(notesKey));
    setAutoSavedAt(false);
    setArchiveStatus("");
    setArchiveError("");
  }, [notesKey]);

  useEffect(() => {
    onBusyChange(reviewBusy || archiveBusy);
    return () => onBusyChange(false);
  }, [reviewBusy, archiveBusy, onBusyChange]);

  useEffect(() => {
    if (writing) return;
    let active = true;
    let revision = 0;
    const read = async () => {
      const request = ++revision;
      try {
        const rows = await invoke<SyncedEntity[]>("lan_entity_snapshot");
        if (active && request === revision) {
          setEntities(
            rows.filter(
              (e): e is WorkspaceEntity =>
                e.kind === "task" ||
                e.kind === "focus" ||
                e.kind === "project",
            ),
          );
          setError("");
        }
      } catch (e) {
        if (active && request === revision) setError(feedbackMessage(e));
      }
    };
    void read();
    window.addEventListener("praxis-lan-sync", read);
    return () => {
      active = false;
      window.removeEventListener("praxis-lan-sync", read);
    };
  }, [retry, writing]);

  const bento = useMemo(() => {
    const source = entities ?? [];
    const rangeDates =
      range === "yesterday"
        ? [yesterday]
        : range === "week"
          ? Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i))
          : Array.from({ length: 30 }, (_, i) => shiftDay(monthStart, i));

    const prevDates =
      range === "yesterday"
        ? [shiftDay(yesterday, -1)]
        : range === "week"
          ? Array.from({ length: 7 }, (_, i) =>
              shiftDay(shiftDay(weekStart, -7), i),
            )
          : Array.from({ length: 30 }, (_, i) =>
              shiftDay(shiftDay(monthStart, -30), i),
            );

    let completedCount = 0;
    let focusSeconds = 0;
    let estimatedMinutes = 0;
    let sessionCount = 0;
    const periodCounts = { morning: 0, afternoon: 0, evening: 0 };

    for (const date of rangeDates) {
      const m = dayMetrics(source, date, timeZone);
      completedCount += m.completed;
      focusSeconds += m.focusSeconds;
      estimatedMinutes += m.estimatedMinutes;
      sessionCount += m.sessions;
      for (const t of m.tasks) {
        const h = localHourInZone(t.data.completedAt, timeZone);
        if (h !== null) periodCounts[periodForHour(h)] += 1;
      }
    }

    const focusInRange = source.filter(
      (e) =>
        !e.deleted &&
        e.kind === "focus" &&
        !!e.data.endedAt &&
        rangeDates.includes(timestampDay(e.data.startedAt, timeZone) || ""),
    );
    for (const session of focusInRange) {
      const h = localHourInZone(session.data.startedAt, timeZone);
      if (h !== null) periodCounts[periodForHour(h)] += 1;
    }

    let prevCompleted = 0;
    for (const date of prevDates) {
      prevCompleted += dayMetrics(source, date, timeZone).completed;
    }
    const delta = completedCount - prevCompleted;

    const totalEvents =
      periodCounts.morning + periodCounts.afternoon + periodCounts.evening;
    const periodEntries = [
      ["morning", "早上", periodCounts.morning],
      ["afternoon", "中午", periodCounts.afternoon],
      ["evening", "晚上", periodCounts.evening],
    ] as const;
    const topPeriod = periodEntries.reduce((best, item) =>
      item[2] > best[2] ? item : best,
    );
    const peakPeriodLabel = totalEvents > 0 ? topPeriod[1] : "暂无";
    const peakPct =
      totalEvents > 0 ? Math.round((topPeriod[2] / totalEvents) * 100) : 0;

    // Streak calculation (consecutive days ending at today or yesterday)
    const isDayActive = (date: string) => {
      const m = dayMetrics(source, date, timeZone);
      return m.completed > 0 || m.sessions > 0;
    };
    const todayActive = isDayActive(today);
    let streakDays = 0;
    const startCursor = todayActive ? today : yesterday;
    if (isDayActive(startCursor)) {
      for (let i = 0; i < 120; i++) {
        if (isDayActive(shiftDay(startCursor, -i))) streakDays += 1;
        else break;
      }
    }

    // 7-bar daily rhythm chart
    const bars: {
      label: string;
      value: number;
      isPeak: boolean;
      title: string;
    }[] = [];
    if (range === "month") {
      const counts = [0, 0, 0, 0, 0, 0, 0];
      for (const date of rangeDates) {
        const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
        counts[wd] = (counts[wd] ?? 0) + dayMetrics(source, date, timeZone).completed;
      }
      const max = Math.max(...counts);
      const peakIndex = max > 0 ? counts.indexOf(max) : -1;
      for (let i = 0; i < 7; i++) {
        bars.push({
          label: weekdayLabels[i]!,
          value: counts[i]!,
          isPeak: i === peakIndex,
          title: `${weekdayLabels[i]}：完成 ${counts[i]} 项`,
        });
      }
    } else {
      const chartStart =
        range === "yesterday" ? shiftDay(yesterday, -6) : weekStart;
      const chartDates = Array.from({ length: 7 }, (_, i) =>
        shiftDay(chartStart, i),
      );
      const counts = chartDates.map(
        (date) => dayMetrics(source, date, timeZone).completed,
      );
      const max = Math.max(...counts);
      const peakIndex = max > 0 ? counts.indexOf(max) : -1;
      for (let i = 0; i < 7; i++) {
        const date = chartDates[i]!;
        const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
        const label =
          range === "yesterday" ? date.slice(5) : weekdayLabels[wd]!;
        bars.push({
          label,
          value: counts[i]!,
          isPeak: i === peakIndex,
          title: `${date}：完成 ${counts[i]} 项`,
        });
      }
    }
    const maxBar = Math.max(0, ...bars.map((b) => b.value));
    const peakBar = bars.find((b) => b.isPeak);

    // Project progress & focus breakdown
    const allTasks = source.filter(
      (e) =>
        !e.deleted &&
        e.kind === "task" &&
        !e.data.archivedAt &&
        e.data.status !== "cancelled" &&
        !e.data.parentId,
    );
    const taskProjectMap = new Map<string, string>();
    for (const t of source) {
      if (
        !t.deleted &&
        t.kind === "task" &&
        typeof t.data.projectId === "string"
      ) {
        taskProjectMap.set(t.id, t.data.projectId);
      }
    }
    const activeProjects = source.filter(
      (e) =>
        !e.deleted &&
        e.kind === "project" &&
        !e.data.archivedAt &&
        e.data.status !== "archived",
    );
    const projectIds = activeProjects.map((p) => p.id);
    const projectRows = activeProjects
      .map((project) => {
        const pTasks = allTasks.filter((t) => t.data.projectId === project.id);
        const done = pTasks.filter((t) => t.data.status === "completed").length;
        const total = pTasks.length;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        const projFocusSec = focusInRange
          .filter((f) => {
            const directProj =
              typeof f.data.projectId === "string" ? f.data.projectId : null;
            const taskProj =
              typeof f.data.taskId === "string"
                ? taskProjectMap.get(f.data.taskId)
                : null;
            return (directProj ?? taskProj) === project.id;
          })
          .reduce((sum, f) => sum + finitePositive(f.data.durationSeconds), 0);
        return {
          id: project.id,
          name: String(project.data.title ?? "未命名项目"),
          colorVar: projectSwatchColor(project.id, projectIds),
          done,
          total,
          pct,
          focusMinutes: Math.round(projFocusSec / 60),
        };
      })
      .sort(
        (a, b) =>
          b.focusMinutes - a.focusMinutes ||
          b.done - a.done ||
          b.total - a.total,
      )
      .slice(0, 5);

    const topProject = projectRows[0];
    const insightText =
      completedCount === 0 && sessionCount === 0
        ? "当前时间段暂无已完成任务或专注记录。建议先挑出 1 件具体小事启动番茄钟，积累稳定推进节律。"
        : [
            totalEvents > 0
              ? `你在${peakPeriodLabel}保持了最高推进密度（${peakPct}%）`
              : `本阶段已完成 ${completedCount} 项任务`,
            sessionCount > 0
              ? `累计专注 ${formatFocusDuration(focusSeconds)}`
              : "",
            topProject && topProject.total > 0
              ? `「${topProject.name}」当前进度 ${topProject.done}/${topProject.total}（${topProject.pct}%）`
              : "",
          ]
            .filter(Boolean)
            .join("，") + "。";

    return {
      completedCount,
      prevCompleted,
      delta,
      estimatedMinutes,
      focusSeconds,
      sessionCount,
      peakPeriodLabel,
      peakPct,
      streakDays,
      todayActive,
      bars,
      maxBar,
      peakBarLabel: peakBar?.label ?? "",
      projectRows,
      insightText,
    };
  }, [entities, monthStart, range, timeZone, today, weekStart, yesterday]);

  function updateNotes(patch: Partial<ReflectionNotes>) {
    setNotes((prev) => {
      const next = { ...prev, ...patch };
      writeSavedNotes(notesKey, next);
      return next;
    });
    setAutoSavedAt(true);
    setArchiveStatus("");
  }

  async function archiveNotesToReview() {
    if (archiveLock.current) return;
    if (!notes.win.trim() && !notes.stuck.trim() && !notes.next.trim()) {
      setArchiveError("请先填写至少一项复盘内容，再归档保存。");
      return;
    }
    archiveLock.current = true;
    setArchiveBusy(true);
    setArchiveError("");
    setArchiveStatus("");
    try {
      const action = {
        type: "save",
        id: crypto.randomUUID(),
        expectedVersion: null,
        start: rangeStart,
        end: rangeEnd,
        achievements: notes.win.trim(),
        blockers: notes.stuck.trim(),
        stopPause: "",
        nextFocus: notes.next.trim(),
        projectIds: [],
      };
      const key = `${notesKey}:${action.achievements}:${action.blockers}:${action.nextFocus}`;
      await archiveRetries.execute(
        key,
        (c) => JSON.stringify(c.action) === JSON.stringify(action),
        () => ({
          operationId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          action,
        }),
        (c) => invoke("review_command", { command: c }),
      );
      setArchiveStatus("已归档保存到周回顾记录");
    } catch (e) {
      setArchiveError(feedbackMessage(e));
    } finally {
      archiveLock.current = false;
      setArchiveBusy(false);
    }
  }

  const rangeLabel =
    range === "yesterday" ? rangeStart : `${rangeStart} 至 ${rangeEnd}`;

  return (
    <section className="today desktop-review" aria-label="复盘">
      <div className="today-content focus-measure wide focus-measure-wide">
        {writing ? (
          <>
            <div className="page-header review-bento-header">
              <div className="title-wrap">
                <h1 className="page-title">项目检查与周回顾</h1>
              </div>
              <button
                type="button"
                className="btn-ghost"
                disabled={reviewBusy}
                onClick={() => setWriting(false)}
              >
                返回数据复盘
              </button>
            </div>
            <ReviewView onBusyChange={setReviewBusy} />
          </>
        ) : (
          <>
            <header className="page-header review-bento-header">
              <div className="title-wrap">
                <h1 className="page-title">复盘与成长</h1>
                <span className="ring-meta num">{rangeLabel}</span>
              </div>
              <div className="review-header-actions">
                <div
                  className="seg"
                  role="tablist"
                  aria-label="复盘时间范围"
                >
                  {(
                    [
                      ["yesterday", "昨日"],
                      ["week", "本周"],
                      ["month", "近30天"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      type="button"
                      key={key}
                      role="tab"
                      aria-selected={range === key}
                      className={range === key ? "active" : undefined}
                      onClick={() => setRange(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setWriting(true)}
                >
                  项目检查与周回顾
                </button>
              </div>
            </header>

            {error && (
              <div className="review-error-banner" role="alert">
                <span>{error}</span>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setRetry((n) => n + 1)}
                >
                  重试
                </button>
              </div>
            )}

            {!entities && !error ? (
              <p className="review-loading" role="status">
                正在读取复盘数据…
              </p>
            ) : (
              <>
                <div className="kpi-grid">
                  <article className="kpi-card">
                    <div className="kpi-label">完成任务</div>
                    <div className="kpi-val num">{bento.completedCount} 项</div>
                    {bento.delta > 0 ? (
                      <span className="tag-pill green num">
                        较上期 +{bento.delta}
                      </span>
                    ) : (
                      <div className="kpi-sub num">
                        {bento.estimatedMinutes > 0
                          ? `合计预估 ${bento.estimatedMinutes} 分钟`
                          : bento.prevCompleted > 0
                            ? `上期完成 ${bento.prevCompleted} 项`
                            : "完成任务后显示对比"}
                      </div>
                    )}
                  </article>

                  <article className="kpi-card">
                    <div className="kpi-label">专注时长</div>
                    <div className="kpi-val num">
                      {formatFocusDuration(bento.focusSeconds)}
                    </div>
                    <div className="kpi-sub num">
                      共完成 {bento.sessionCount} 次专注
                    </div>
                  </article>

                  <article className="kpi-card">
                    <div className="kpi-label">最高效时段</div>
                    <div className="kpi-val">{bento.peakPeriodLabel}</div>
                    <div className="kpi-sub num">
                      {bento.peakPct > 0
                        ? `${bento.peakPct}% 的推进在此完成`
                        : "完成任务或专注后显示分布"}
                    </div>
                  </article>

                  <article className="kpi-card">
                    <div className="kpi-label">连续推进</div>
                    <div className="kpi-val num">{bento.streakDays} 天</div>
                    <div className="kpi-sub">
                      {bento.todayActive
                        ? "今日推进已记录"
                        : bento.streakDays > 0
                          ? "今日完成 1 项可延续"
                          : "完成任务即可开启记录"}
                    </div>
                  </article>
                </div>

                <div className="bento-split">
                  <div className="bento-col">
                    <article className="bento-card">
                      <div className="section-label">
                        <span>
                          {range === "month"
                            ? "近30天星期分布"
                            : "每日推进节律"}
                        </span>
                        <span className="tag-pill iris">
                          {bento.maxBar > 0
                            ? `峰值 ${bento.peakBarLabel}`
                            : "暂无记录"}
                        </span>
                      </div>
                      <div
                        className="bar-chart"
                        role="img"
                        aria-label={bento.bars
                          .map((b) => `${b.label} ${b.value} 项`)
                          .join("，")}
                      >
                        {bento.bars.map((bar, index) => (
                          <div
                            key={`${bar.label}-${index}`}
                            className={`bar-col${bar.isPeak ? " peak" : ""}${bar.value === 0 ? " is-empty" : ""}`}
                            title={bar.title}
                          >
                            <span className="bar-val num">{bar.value}</span>
                            <div
                              className="bar-stick"
                              style={{
                                height: `${
                                  bar.value > 0 && bento.maxBar > 0
                                    ? Math.max(
                                        14,
                                        Math.round(
                                          (bar.value / bento.maxBar) * 84,
                                        ) + 10,
                                      )
                                    : 6
                                }px`,
                              }}
                            />
                            <span className="bar-lbl num">{bar.label}</span>
                          </div>
                        ))}
                      </div>
                    </article>

                    <article className="bento-card">
                      <div className="section-label">
                        <span>项目推进进度</span>
                        <span className="num">
                          {bento.projectRows.length
                            ? `${bento.projectRows.length} 个活跃项目`
                            : "暂无活跃项目"}
                        </span>
                      </div>
                      {bento.projectRows.length === 0 ? (
                        <p className="review-muted-copy">
                          在侧栏新建项目并完成任务后，这里会展示各项目的推进比例。
                        </p>
                      ) : (
                        <div className="review-project-tracks">
                          {bento.projectRows.map((row) => (
                            <div
                              key={row.id}
                              className="review-project-track-row"
                            >
                              <div className="review-project-track-head">
                                <button
                                  type="button"
                                  className="review-project-link"
                                  onClick={() => openProject(row.id)}
                                >
                                  <span
                                    className="proj-swatch"
                                    style={{ background: row.colorVar }}
                                    aria-hidden="true"
                                  />
                                  <span>{row.name}</span>
                                </button>
                                <span className="num review-project-stat">
                                  {row.total > 0
                                    ? `${row.done}/${row.total} (${row.pct}%)`
                                    : "0 任务"}
                                  {row.focusMinutes > 0
                                    ? ` 专注 ${row.focusMinutes}m`
                                    : ""}
                                </span>
                              </div>
                              <div className="progress-track">
                                <div
                                  className="progress-fill"
                                  style={{
                                    width: `${row.pct}%`,
                                    background: row.colorVar,
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  </div>

                  <div className="bento-col">
                    <article className="ai-well review-insight-well">
                      <div className="ai-card-head">
                        <span className="ai-head-label">
                          <ProjectIcon name="spark" />
                          <span>
                            {range === "yesterday"
                              ? "昨日节奏洞察"
                              : range === "month"
                                ? "近30天节奏洞察"
                                : "本周节奏洞察"}
                          </span>
                        </span>
                      </div>
                      <p className="ai-reason">{bento.insightText}</p>
                    </article>

                    <article className="bento-card">
                      <div className="section-label">
                        <span>
                          {range === "yesterday"
                            ? "昨日复盘笔记"
                            : range === "month"
                              ? "阶段复盘笔记"
                              : "本周复盘笔记"}
                        </span>
                        <span className="tag-pill green">
                          {autoSavedAt ? "已自动保存" : "自动保存已开启"}
                        </span>
                      </div>
                      <label className="field-label" htmlFor="rev-win">
                        最满意的推进
                      </label>
                      <textarea
                        id="rev-win"
                        className="review-note-input"
                        rows={2}
                        placeholder="写下这段时间完成得最好的一项进展…"
                        value={notes.win}
                        onChange={(e) => updateNotes({ win: e.target.value })}
                      />
                      <label className="field-label" htmlFor="rev-stuck">
                        卡住或消耗精力的环节
                      </label>
                      <textarea
                        id="rev-stuck"
                        className="review-note-input"
                        rows={2}
                        placeholder="记录遇到阻碍或耗时的地方…"
                        value={notes.stuck}
                        onChange={(e) => updateNotes({ stuck: e.target.value })}
                      />
                      <label className="field-label" htmlFor="rev-next">
                        下一步最优先的 1 件事
                      </label>
                      <textarea
                        id="rev-next"
                        className="review-note-input"
                        rows={2}
                        placeholder="明确接下来首先要推进的一步…"
                        value={notes.next}
                        onChange={(e) => updateNotes({ next: e.target.value })}
                      />
                      {archiveError && (
                        <p className="review-note-error" role="alert">
                          {archiveError}
                        </p>
                      )}
                      {archiveStatus && (
                        <p className="review-note-status" role="status">
                          {archiveStatus}
                        </p>
                      )}
                      <button
                        type="button"
                        className="btn-primary review-archive-btn"
                        disabled={archiveBusy}
                        onClick={() => void archiveNotesToReview()}
                      >
                        {archiveBusy ? "正在归档…" : "归档保存复盘"}
                      </button>
                    </article>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
