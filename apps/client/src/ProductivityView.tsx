import { feedbackMessage } from "./feedback-message";
import { useLanRefresh } from "./useLanRefresh";
import { prepareDailyTasks } from "./daily-preparation";
import { TrashView } from "./TrashView";
import { ReviewView } from "./ReviewView";
import { RepeatView } from "./RepeatView";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { TaskPanelIcon } from "./TaskPanelIcon";
import { DatePicker } from "./DatePicker";
import { shiftCalendarDate } from "./calendar-controls";
import { invoke } from "./native-recovery";
import { personalTasks, readPersonalWork } from "./personal-task-storage";
import {
  calendarDate,
  deadlineToLocal,
  deadlineFromLocal,
  dayRows,
  defaultPeriodForDate,
  taskPeriod,
  timeDay,
  timeLabel,
  subtree,
  terminal,
  type WorkSnapshot,
  type WorkTask,
  type WorkProject,
  type TimeValue,
} from "@praxis/application";
import { desktopAvailable, planning, taskStorage } from "./storage";
import { createDayPlanRequest, saveDayPlan } from "./day-planning";
import { RetriableCommands } from "../../../packages/application/src/retriable-commands";
import { PraxisIcon } from "./PersonalTaskComposer";
import { reminderLabel, specificDateLabel } from "./TaskPanelFields";
import { TaskDescription, TaskSubtitle } from "./TaskDescription";
import { TaskProjectControl } from "./TaskProjectControl";
import { TaskSubtasks } from "./TaskSubtasks";
import { TaskPanelActions } from "./TaskPanelActions";
import { assignPomodoroTask, readPomodoroState, writePomodoroState } from "./pomodoro";
import "./productivity.css";
import "./task-editor.css";
type Action = Record<string, unknown> & { type: string };
type Command = { operationId: string; occurredAt: string; action: Action };
const retry = new RetriableCommands<Command>();
export const readWork = async () => {
  await prepareDailyTasks();
  return readPersonalWork();
};
export async function sendWorkAction(action: Action) {
  await prepareDailyTasks();
  await retry.execute(
    action.type,
    (c) => JSON.stringify(c.action) === JSON.stringify(action),
    () => ({
      operationId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      action,
    }),
    (command) => invoke("productivity_command", { command }),
  );
}
const statuses: Record<string, string> = {
  todo: "待办",
  in_progress: "进行中",
  blocked: "阻塞",
  waiting: "等待",
  completed: "已完成",
  cancelled: "已取消",
};
const projectStatuses: Record<string, string> = {
  active: "活跃",
  paused: "暂停",
  completed: "已完成",
  cancelled: "已取消",
  draft: "草稿",
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type EditorGuard = (scope: string, dirty: boolean) => void;
// A draft keeps the version that supplied its fields. Clean forms follow refreshed data.
function useGuardedDraft<T>(
  value: T,
  scope: string,
  onDirtyChange: EditorGuard,
) {
  const [base, setBase] = useState(value);
  const [draft, setDraft] = useState(value);
  const dirty = JSON.stringify(base) !== JSON.stringify(draft);
  const valueKey = JSON.stringify(value);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    if (!dirty) {
      setBase(latest.current);
      setDraft(latest.current);
    }
  }, [valueKey, dirty]);
  useEffect(() => {
    onDirtyChange(scope, dirty);
    return () => onDirtyChange(scope, false);
  }, [scope, dirty, onDirtyChange]);
  return {
    draft,
    setDraft,
    base,
    dirty,
    accept: () => setBase(draft),
    discard: () => {
      setBase(latest.current);
      setDraft(latest.current);
    },
  };
}
export function openWorkTask(id: string) {
  window.dispatchEvent(new CustomEvent("praxis-work-task", { detail: id }));
}
export interface TodayContent {
  data: WorkSnapshot;
  now: Date;
  zone: string;
  renderTask: (task: WorkTask, reasons?: string[]) => ReactNode;
}
export function ProductivityView({
  initialTab = "today",
  initialTaskId,
  initialProjectId,
  initialReviewId,
  tabRevision,
  onChanged,
  onBusyChange,
  renderToday,
  onSnapshot,
  dailyNavigation,
  dailyDate,
  externalBusy = false,
  onTabChange,
  dailyRevision,
  onZoneChange,
  editorOnly = false,
  settingsOnly = false,
  allowFocus = true,
  onEditorClosed,
  onTaskCreated,
}: {
  initialTab?: "today" | "trash" | "repeat";
  initialTaskId?: string | null;
  initialProjectId?: string | null;
  initialReviewId?: string | null;
  tabRevision?: number;
  onChanged: () => void;
  onBusyChange: (v: boolean) => void;
  onSnapshot?: (snapshot: WorkSnapshot) => void;
  renderToday?: (content: TodayContent) => ReactNode;
  dailyNavigation?: ReactNode;
  dailyDate?: string;
  externalBusy?: boolean;
  onTabChange?: (tab: string) => void;
  dailyRevision?: string | undefined;
  onZoneChange?: (zone: string) => void;
  editorOnly?: boolean;
  settingsOnly?: boolean;
  allowFocus?: boolean;
  onEditorClosed?: () => void;
  onTaskCreated?: (title: string, plan: TimeValue | null) => void;
}) {
  const [data, setData] = useState<WorkSnapshot | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [childBusy, setChildBusy] = useState(false),
    [tab, setTab] = useState("today"),
    [selectedDate, setDate] = useState(""),
    [edit, setEdit] = useState<WorkTask | "new" | null>(null),
    [project, setProject] = useState<string | null>(null),
    [confirm, setConfirm] = useState<{
      action: Action;
      description: string;
    } | null>(null),
    [clock, setClock] = useState(() => new Date());
  const [readFailure, setReadFailure] = useState("");
  const shownError = error || readFailure;
  const savingRef = useRef(false);
  const overlayCloseRef = useRef<(() => Promise<void>) | null>(null);
  const [confirmedAction, setConfirmedAction] = useState<Action | null>(null);
  const [dirtyEditors, setDirtyEditors] = useState<Set<string>>(
    () => new Set(),
  );
  const setEditorDirty = useCallback<EditorGuard>((scope, dirty) => {
    setDirtyEditors((old) => {
      if (old.has(scope) === dirty) return old;
      const next = new Set(old);
      if (dirty) next.add(scope);
      else next.delete(scope);
      return next;
    });
    if (dirty && scope.startsWith("day:"))
      setDate((old) => old || scope.slice(4));
  }, []);
  const hasDraft = dirtyEditors.size > 0;
  const locked =
    busy || childBusy || !!edit || !!confirm || hasDraft || externalBusy;
  useEffect(() => {
    onTabChange?.(tab);
  }, [tab, onTabChange]);
  const automaticBlocked = useRef(false);
  automaticBlocked.current = locked;
  const readGeneration = useRef(0);
  const hasSnapshot = useRef(false);
  const acceptSnapshot = useCallback((snapshot: WorkSnapshot) => {
    hasSnapshot.current = true;
    onSnapshot?.(snapshot);
    setData(snapshot);
    setReadFailure("");
  }, [onSnapshot]);
  useLanRefresh(readWork, acceptSnapshot, locked);
  const openedId = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTaskId && !initialProjectId && !initialReviewId)
      setTab(initialTab);
  }, [
    initialTab,
    tabRevision,
    initialTaskId,
    initialProjectId,
    initialReviewId,
  ]);
  useEffect(() => {
    if (initialReviewId) setTab("review");
  }, [initialReviewId]);
  useEffect(() => {
    if (initialProjectId) {
      setProject(initialProjectId);
      setTab("projects");
    }
  }, [initialProjectId]);
  const refresh = async (automatic = false) => {
    const generation = ++readGeneration.current;
    try {
      const s = await readWork();
      if (generation === readGeneration.current && (!automatic || !automaticBlocked.current || !hasSnapshot.current)) {
        acceptSnapshot(s);
      }
      return s;
    } catch (failure) {
      if (generation === readGeneration.current && (!automatic || !automaticBlocked.current || !hasSnapshot.current))
        setReadFailure(errorText(failure));
      throw failure;
    }
  };
  useEffect(() => {
    // A StrictMode remount can cancel this read before it reaches native storage.
    let active = true;
    queueMicrotask(() => {
      if (active && (!hasSnapshot.current || !automaticBlocked.current))
        void refresh(true).catch(() => {});
    });
    return () => { active = false; };
  }, [tab, externalBusy]);
  const previousRevision = useRef(dailyRevision);
  useEffect(() => {
    const previous = previousRevision.current;
    previousRevision.current = dailyRevision;
    // The first list_day response and the initial snapshot share daily preparation.
    if (previous !== undefined && previous !== dailyRevision && !automaticBlocked.current)
      void refresh(true).catch(() => {});
  }, [dailyRevision]);
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 15000);
    const onFocus = () => {
      if (!automaticBlocked.current)
        void refresh(true).catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  useEffect(() => {
    onBusyChange(
      busy || childBusy || edit !== null || confirm !== null || hasDraft,
    );
    return () => onBusyChange(false);
  }, [busy, childBusy, edit, confirm, hasDraft, onBusyChange]);
  useEffect(() => {
    if (initialTaskId && data && openedId.current !== initialTaskId) {
      openedId.current = initialTaskId;
      setEdit(data.tasks.find((t) => t.id === initialTaskId) ?? null);
    }
  }, [initialTaskId, data]);
  async function save(action: Action) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setBusy(true);
    setError("");
    try {
      await sendWorkAction(action);
      await refresh().catch(() => setReadFailure("已保存，列表暂未更新。"));
      onChanged();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }
  const zone =
      data?.settings[0]?.timeZone ??
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    today = calendarDate(clock, zone),
    date = tab === "today" && dailyDate ? dailyDate : selectedDate || today;
  useEffect(() => {
    onZoneChange?.(zone);
  }, [zone, onZoneChange]);
  function changeStatus(t: WorkTask, status: string) {
    if (!data || locked) return;
    const related = subtree(data.tasks, t.id).filter((t) => !terminal(t));
    const parents: WorkTask[] = [];
    let p = data.tasks.find((x) => x.id === t.parentId);
    while (p) {
      parents.push(p);
      p = data.tasks.find((x) => x.id === p!.parentId);
    }
    const proj = data.projects.find((p) => p.id === t.projectId);
    setConfirm({
      action: {
        type: "status",
        id: t.id,
        expectedVersion: t.version,
        status,
        confirmRelated: true,
        expectedTasks: data.tasks.map((t) => [t.id, t.version]),
      },
      description: `将「${t.title}」设为${statuses[status]}。${
        ["completed", "cancelled"].includes(status)
          ? `会一并处理未结束子任务：${
              related
                .filter((x) => x.id !== t.id)
                .map((x) => x.title)
                .join("、") || "无"
            }。`
          : `若父任务已结束，将一并重开：${
              parents
                .filter(terminal)
                .map((x) => x.title)
                .join("、") || "无"
            }。${proj && (["completed", "cancelled", "archived"].includes(proj.status) || proj.archivedAt) ? `同时重开项目「${proj.name}」并取消归档。` : ""}`
      }`,
    });
  }
  function row(t: WorkTask, reasons: string[] = []) {
    const p = data?.projects.find((p) => p.id === t.projectId);
    const done = terminal(t);
    return (
      <article className={`work-row${done ? " is-done" : ""}`} key={t.id}>
        {renderToday && (
          <span className="work-row-icon">
            <TaskPanelIcon name={t.plan ? "clock" : "work"} />
          </span>
        )}
        <div className="work-row-main">
          <button
            className="work-title"
            disabled={locked}
            onClick={() => setEdit(t)}
          >
            {t.title}
          </button>
          <div className="work-badges">
            <span>P{t.priority}</span>
            <span>{statuses[t.status]}</span>
            {t.important === 1 && <span>重要</span>}
            {p && <span>{p.name}</span>}
            {p && p.status !== "active" && (
              <span>{projectStatuses[p.status]}</span>
            )}
            {reasons.map((r) => (
              <span key={r}>{r}</span>
            ))}
            {t.labels.map((id) => (
              <span key={id}>
                #{data?.labels.find((l) => l.id === id)?.name}
              </span>
            ))}
          </div>
          {(t.plan || t.deadline || t.followUp) && (
            <small className="work-times">
              {t.plan && <span>计划 {timeLabel(t.plan, zone)}</span>}
              {t.deadline && <span>截止 {timeLabel(t.deadline, zone)}</span>}
              {t.followUp && <span>跟进 {timeLabel(t.followUp, zone)}</span>}
            </small>
          )}
          {t.status === "waiting" && (
            <p>
              等待 {t.waitingFor || "未指定对象"}：
              {t.waitingNote || "未填写说明"}
            </p>
          )}
        </div>
        <div className="work-row-actions">
          {!done && allowFocus && tab === "today" && (
            <button
              type="button"
              className="focus-whisper-btn"
              title="专注此任务"
              aria-label={`专注此任务：${t.title}`}
              onClick={() =>
                writePomodoroState(
                  assignPomodoroTask(
                    readPomodoroState(),
                    { id: t.id, title: t.title },
                    Date.now(),
                  ),
                )
              }
            >
              <PraxisIcon name="play" size={13} />
            </button>
          )}
          <select
            disabled={locked}
            aria-label={`${t.title} 状态`}
            value={t.status}
            onChange={(e) => changeStatus(t, e.target.value)}
          >
            {Object.entries(statuses).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </article>
    );
  }
  function closeEditor() {
    setEdit(null);
    onEditorClosed?.();
  }
  if (!data)
    return (
      <section className={editorOnly ? "work-overlay" : "work-view"}>
        <p role={shownError ? "alert" : "status"}>{shownError ? feedbackMessage(shownError) : "正在读取本地工作空间…"}</p>
        {shownError && (
          <button onClick={() => {
            setReadFailure("");
            void refresh().catch(() => {});
          }}>
            重新加载
          </button>
        )}
        {editorOnly && <button onClick={closeEditor}>关闭任务编辑</button>}
      </section>
    );
  const currentEditTask =
    edit && edit !== "new"
      ? (data.tasks.find((t) => t.id === edit.id) ?? edit)
      : null;
  const overlays = (
    <>
      {edit && (
        <div
          className={`work-overlay task-editor-overlay ${edit === "new" ? "quick-task-overlay" : "task-properties-overlay"}`}
          role="dialog"
          aria-modal="true"
          aria-label={edit === "new" ? "添加任务" : "任务详情"}
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              void (overlayCloseRef.current?.() ?? Promise.resolve(closeEditor()));
            }
          }}
        >
          <TaskEditor
            key={edit === "new" ? "new" : edit.id}
            task={currentEditTask}
            allowFocus={allowFocus && (editorOnly || tab === "today")}
            closeRequestRef={overlayCloseRef}
            initialPlan={
              renderToday && tab === "today"
                ? { kind: "date", date }
                : null
            }
            error={shownError}
            onCreated={onTaskCreated}
            data={data}
            zone={zone}
            save={save}
            onRefreshed={async () => {
              await refresh();
              onChanged();
            }}
            close={closeEditor}
          />
        </div>
      )}
      {confirm && (
        <div
          className="work-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="确认影响"
        >
          <div className="work-dialog">
            <h2>确认影响</h2>
            {shownError && <p role="alert">{feedbackMessage(shownError)}</p>}
            <p>{confirm.description}</p>
            <button
              disabled={busy}
              onClick={async () => {
                if (await save(confirm.action)) {
                  setConfirmedAction(confirm.action);
                  setConfirm(null);
                  closeEditor();
                }
              }}
            >
              确认执行
            </button>
            <button disabled={busy} onClick={() => setConfirm(null)}>
              返回检查
            </button>
          </div>
        </div>
      )}
    </>
  );
  if (editorOnly) return overlays;
  if (settingsOnly)
    return (
      <div className="workspace-advanced-settings">
        {shownError && <p role="alert">{feedbackMessage(shownError)}</p>}
        <ZoneEditor data={data} save={save} onDirtyChange={setEditorDirty} />
        <LabelEditor data={data} save={save} onDirtyChange={setEditorDirty} />
      </div>
    );
  const showingDailySchedule = tab === "today" && !!renderToday;
  const subTabs: Array<{ key: "today" | "repeat" | "trash"; label: string }> = [
    { key: "today", label: "今日" },
    { key: "repeat", label: "重复" },
    { key: "trash", label: "回收站" },
  ];
  return (
    <section
      className={
        showingDailySchedule
          ? "today reference-day unified-timeline"
          : "work-view"
      }
    >
      {!showingDailySchedule && (
        <div className="focus-measure">
          <header className="page-header page-heading">
            <div className="title-wrap">
              <h1 className="page-title">
                {{
                  all: "全部任务",
                  projects: "项目与分区",
                  settings: "时区与标签",
                  repeat: "重复任务",
                  trash: "回收站",
                  review: "项目回顾",
                }[tab] ?? "日程"}
              </h1>
              {!renderToday && (
                <span className="ring-meta">
                  {data.settings[0]?.timeZone ?? "待确认"}
                </span>
              )}
            </div>
            <div className="seg" role="tablist" aria-label="视图切换">
              {subTabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  className={tab === item.key ? "active" : ""}
                  aria-selected={tab === item.key}
                  disabled={locked}
                  onClick={() => setTab(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </header>
        </div>
      )}
      {shownError && <p role="alert">{feedbackMessage(shownError)}</p>}
      {showingDailySchedule && dailyNavigation && (
        <fieldset className="timeline-header" disabled={locked}>
          <div className="timeline-navigation">{dailyNavigation}</div>
        </fieldset>
      )}
      <div className={showingDailySchedule ? undefined : "focus-measure"}>
          {!renderToday && tab === "today" && (
            <label className="work-date-control">
              所选日期{" "}
              <input
                aria-label="所选日期"
                type="date"
                disabled={hasDraft}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {date !== today && (
                <strong> 浏览 {date}（当前属性，不还原历史快照）</strong>
              )}
              <button disabled={hasDraft} onClick={() => setDate("")}>
                回到今日
              </button>
            </label>
          )}
          {tab === "today" &&
            renderToday &&
            renderToday({
              data,
              now: clock,
              zone,
              renderTask: row,
            })}
          {tab === "today" && !renderToday && (
            <>
              <div className="work-groups">
                {[0, 1, 2, 3].map((g) => {
                  const rows = dayRows(data, date, clock, zone).filter(
                    (r) => r.group === g,
                  );
                  return (
                    <section className="work-group" key={g}>
                      <div className="list-heading">
                        <h2>
                          {["截止事项", "每日重点", "当日安排", "到期跟进"][g]}{" "}
                          <span>{rows.length}</span>
                        </h2>
                      </div>
                      {rows.map((r) => row(r.task, r.reasons))}
                      {!rows.length && <p className="period-empty">暂无事项</p>}
                    </section>
                  );
                })}
              </div>
              {dayRows(data, date, clock, zone).length === 0 && (
                <p>这个日期暂无待处理事项。</p>
              )}
            </>
          )}
          {tab === "today" && !renderToday && (
            <button onClick={() => setTab("repeat")}>管理重复规则与补齐实例</button>
          )}
          {tab === "repeat" && <RepeatView />}
          {tab === "review" && (
            <ReviewView
              initialReviewId={initialReviewId ?? null}
              onBusyChange={setChildBusy}
            />
          )}
          {tab === "trash" && (
            <TrashView
              onChanged={() => {
                void refresh().catch(() => {});
                onChanged();
              }}
            />
          )}
          {tab === "all" && (
            <>
              {data.tasks.map((t) => row(t))}
              {!data.tasks.length && <p>还没有任务。</p>}
            </>
          )}
          {tab === "projects" && (
            <>
              <label>
                选择项目{" "}
                <select
                  value={project ?? ""}
                  disabled={hasDraft}
                  onChange={(e) => setProject(e.target.value || null)}
                >
                  <option value="">请选择</option>
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.archivedAt ? "（已归档）" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {data.projects
                .filter((p) => p.id === project)
                .map((p) => (
                  <ProjectEditor
                    key={p.id}
                    project={p}
                    data={data}
                    save={save}
                    confirm={setConfirm}
                    row={row}
                    onDirtyChange={setEditorDirty}
                    confirmedAction={confirmedAction}
                  />
                ))}
            </>
          )}
          {tab === "settings" && (
            <>
              <ZoneEditor
                data={data}
                save={save}
                onDirtyChange={setEditorDirty}
              />
              <LabelEditor
                data={data}
                save={save}
                onDirtyChange={setEditorDirty}
              />
              <details>
                <summary>升级映射报告</summary>
                <p>{data.migrationReport}</p>
              </details>
              <details>
                <summary>活动记录</summary>
                {data.events.map((e) => (
                  <p key={e.id}>
                    {e.occurredAt} {e.payload.action.type}{" "}
                    {data.tasks.find((t) => t.id === e.entityId)?.title ??
                      data.projects.find((p) => p.id === e.entityId)?.name ??
                      e.entityId}
                  </p>
                ))}
              </details>
            </>
          )}
      </div>
      {overlays}
    </section>
  );
}
function TaskEditor({
  task,
  data,
  zone,
  save,
  close,
  onRefreshed,
  initialPlan,
  onCreated,
  error = "",
  allowFocus = true,
  closeRequestRef,
}: {
  task: WorkTask | null;
  data: WorkSnapshot;
  zone: string;
  save: (a: Action) => Promise<boolean>;
  close: () => void;
  onRefreshed: () => Promise<void>;
  initialPlan?: TimeValue | null;
  onCreated?: ((title: string, plan: TimeValue | null) => void) | undefined;
  error?: string;
  allowFocus?: boolean;
  closeRequestRef?: { current: (() => Promise<void>) | null };
}) {
  const quickToday = calendarDate(new Date(), zone);
  const quickTomorrow = shiftCalendarDate(quickToday, 1);
  const effectiveTaskPlan: TimeValue | null = (() => {
    if (!task) return initialPlan ?? null;
    if (task.plan) return task.plan;
    const legacyDates = data.legacyPlans
      .filter((item) => item.taskId === task.id)
      .map((item) => item.date)
      .sort();
    const fallbackDate = legacyDates.includes(quickToday)
      ? quickToday
      : (legacyDates.at(-1) ?? null);
    return fallbackDate ? { kind: "date", date: fallbackDate } : null;
  })();
  const [id] = useState(() => task?.id ?? crypto.randomUUID()),
    [title, setTitle] = useState(task?.title ?? ""),
    [notes, setNotes] = useState(task?.notes ?? ""),
    [plan, setPlan] = useState<TimeValue | null>(effectiveTaskPlan),
    [deadline, setDeadline] = useState(task?.deadline ?? null),
    [project, setProject] = useState(task?.projectId ?? ""),
    [saving, setSaving] = useState(false),
    [composing, setComposing] = useState(false),
    [localError, setLocalError] = useState(""),
    [subtaskRevision, setSubtaskRevision] = useState(0);
  const submitting = useRef(false);
  const immediateSave = useRef(false);
  const autosaveFailed = useRef(false);
  const editorRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const originRef = useRef(document.activeElement as HTMLElement | null);
  const subtaskFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const skipSubtaskCommitRef = useRef(false);
  const isCompleted = task?.status === "completed";
  const planDate =
    plan?.kind === "date"
      ? plan.date
      : plan?.kind === "instant"
        ? calendarDate(new Date(plan.atUtc), zone)
        : "";
  const deadlineLocal =
    deadline?.kind === "instant"
      ? deadlineToLocal(deadline.atUtc)
      : deadline?.kind === "date"
        ? `${deadline.date}T09:00`
        : "";
  const deadlineDisplay =
    deadline?.kind === "date"
      ? specificDateLabel(deadline.date)
      : reminderLabel(deadlineLocal);
  const action = {
    type: "task",
    id,
    ...(!task && plan ? { arrangeOnCreate: true } : {}),
    expectedVersion: task?.version ?? null,
    title: title.trim(),
    notes,
    plan,
    deadline,
    followUp: task?.followUp ?? null,
    priority: task?.priority ?? 4,
    labels: task?.labels ?? [],
    waitingFor: task?.waitingFor ?? "",
    waitingNote: task?.waitingNote ?? "",
    projectId: task ? task.projectId : project || null,
  };
  const attributesDirty =
    !!task &&
    (title.trim() !== task.title ||
      notes !== task.notes ||
      JSON.stringify([plan, deadline]) !==
        JSON.stringify([effectiveTaskPlan, task.deadline]));
  useLayoutEffect(() => {
    const input = titleRef.current;
    if (!input) return;
    input.style.height = "auto";
    const contentHeight = input.scrollHeight + 2;
    input.style.height = Math.min(contentHeight, 160) + "px";
    input.style.overflowY = contentHeight > 160 ? "auto" : "hidden";
  }, [title]);

  const markEdited = (discrete = false) => {
    immediateSave.current = discrete;
    autosaveFailed.current = false;
    if (localError) setLocalError("");
  };

  const flushAttributes = useCallback(async () => {
    if (submitting.current) return false;
    if (subtaskFlushRef.current && !(await subtaskFlushRef.current()))
      return false;
    if (!task) return true;
    if (!attributesDirty) return true;
    if (!title.trim()) {
      setLocalError("标题不能为空");
      return false;
    }
    const prevPlanDate = timeDay(effectiveTaskPlan, zone);
    const nextPlanDate = timeDay(plan, zone);
    submitting.current = true;
    setSaving(true);
    setLocalError("");
    try {
      const ok = await save(action);
      if (!ok) {
        autosaveFailed.current = true;
        return false;
      }
      if (desktopAvailable && !task.parentId && nextPlanDate !== prevPlanDate) {
        try {
          if (
            nextPlanDate &&
            ["todo", "in_progress", "blocked", "waiting"].includes(task.status)
          ) {
            const latestRead = await personalTasks.read();
            const latestTask = latestRead.query.task(task.id);
            if (latestTask) {
              await planning.acceptSuggestion(
                {
                  taskId: latestTask.id,
                  title: latestTask.title,
                  version: latestTask.version,
                  createdAt: latestTask.createdAt,
                },
                nextPlanDate,
                zone,
              );
              const preferredPeriod = defaultPeriodForDate(
                nextPlanDate,
                quickToday,
                new Date(),
                zone,
                latestTask.title,
              );
              if (preferredPeriod !== "morning") {
                const dayRowsSnapshot = await taskStorage.listDay(nextPlanDate);
                const accepted = dayRowsSnapshot.find(
                  (item) => item.taskId === task.id,
                );
                if (accepted && preferredPeriod !== taskPeriod(accepted)) {
                  const moveRequest = createDayPlanRequest(
                    nextPlanDate,
                    {
                      type: "move",
                      key: accepted.planId,
                      period: preferredPeriod,
                      position: "after",
                    },
                    { tasks: dayRowsSnapshot },
                  );
                  if (moveRequest && moveRequest.changes.length) {
                    await saveDayPlan(moveRequest, {
                      write: (d, changes) => planning.update(d, changes),
                      read: async (d) => ({ tasks: await taskStorage.listDay(d) }),
                    }).catch(() => undefined);
                  }
                }
              }
            }
          }
          if (prevPlanDate && prevPlanDate !== nextPlanDate) {
            const oldDayRows = await taskStorage.listDay(prevPlanDate);
            const oldItem = oldDayRows.find(
              (item) => item.taskId === task.id && item.status !== "completed",
            );
            if (oldItem && oldItem.version !== undefined) {
              await invoke("unschedule_task", {
                command: {
                  operationId: crypto.randomUUID(),
                  occurredAt: new Date().toISOString(),
                  taskId: oldItem.taskId,
                  planId: oldItem.planId,
                  executionDate: oldItem.executionDate,
                  expectedVersion: oldItem.version,
                },
              });
            }
          }
          await onRefreshed();
        } catch (syncError) {
          autosaveFailed.current = true;
          setLocalError(errorText(syncError));
          return false;
        }
      }
      autosaveFailed.current = false;
      return true;
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }, [
    task,
    attributesDirty,
    title,
    effectiveTaskPlan,
    plan,
    zone,
    quickToday,
    save,
    action,
    onRefreshed,
  ]);

  const flushAttributesRef = useRef(flushAttributes);
  flushAttributesRef.current = flushAttributes;
  const draftKey = JSON.stringify([title.trim(), notes, plan, deadline]);

  useEffect(() => {
    if (
      !task ||
      !attributesDirty ||
      saving ||
      composing ||
      autosaveFailed.current ||
      !title.trim()
    ) {
      return;
    }
    const delay = immediateSave.current ? 0 : 500;
    const timer = window.setTimeout(() => {
      immediateSave.current = false;
      void flushAttributesRef.current();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [task, attributesDirty, saving, composing, draftKey, title]);

  const handleClose = useCallback(async () => {
    if (submitting.current) return;
    if (task) {
      if (await flushAttributes()) close();
      return;
    }
    close();
  }, [task, flushAttributes, close]);

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  useEffect(() => {
    if (!closeRequestRef) return;
    closeRequestRef.current = () => handleCloseRef.current();
    return () => {
      closeRequestRef.current = null;
    };
  }, [closeRequestRef]);

  useEffect(() => {
    const origin = originRef.current;
    const root = editorRef.current;
    const handler = (event: KeyboardEvent) => {
      if (
        document.querySelector(".date-picker-popover,.task-action-popover,dialog[open]") ||
        event.isComposing
      )
        return;
      if (event.key === "Escape" && !submitting.current) {
        event.preventDefault();
        event.stopPropagation();
        void handleCloseRef.current();
      }
      if (event.key !== "Tab" || !root) return;
      const controls = Array.from(
        root.querySelectorAll<HTMLElement>(
          'button,input,select,textarea,summary,[tabindex="0"],[contenteditable="true"]',
        ),
      ).filter((e) => e.getClientRects().length && !e.matches(":disabled"));
      const first = controls[0],
        last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
      if (origin?.isConnected) origin.focus();
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current || !title.trim()) return;
    if (task) {
      if (await flushAttributes()) close();
      return;
    }
    submitting.current = true;
    setSaving(true);
    setLocalError("");
    try {
      if (await save(action)) {
        onCreated?.(title.trim(), plan);
        close();
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  async function toggleComplete() {
    if (!task || submitting.current) return;
    if (!(await flushAttributes())) return;
    submitting.current = true;
    setSaving(true);
    setLocalError("");
    try {
      const base = await personalTasks.read();
      await personalTasks.change(base, task.id, {
        type: "status",
        status: isCompleted ? "todo" : "completed",
      });
      await onRefreshed();
    } catch (caught) {
      setLocalError(errorText(caught));
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const activeProjects = data.projects.filter(
    (p) =>
      !p.archivedAt && !["completed", "cancelled"].includes(p.status),
  );
  const shownError = localError || error;

  return (
    <aside
      ref={editorRef}
      className={`reference-task-panel right-pane task-editor-panel ${task ? "task-editor-existing" : "task-editor-quick"}`}
      aria-label={task ? "任务详情" : "添加任务"}
    >
      <header className="task-panel-toolbar">
        {task ? (
          <TaskProjectControl
            taskId={task.id}
            projectId={task.projectId}
            disabled={saving}
            onChanging={flushAttributes}
            onChanged={onRefreshed}
          />
        ) : (
          <div className="task-panel-project">
            <label>
              <span>所属项目</span>
              <select
                aria-label="所属项目"
                disabled={saving}
                value={project}
                onChange={(e) => setProject(e.target.value)}
              >
                <option value="">无</option>
                {activeProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="task-panel-toolbar-actions">
          <button
            type="button"
            className="task-panel-dismiss"
            aria-label="关闭任务编辑"
            title="收起详情"
            disabled={saving}
            onClick={() => void handleClose()}
          >
            <TaskPanelIcon name="close" />
          </button>
        </div>
      </header>
      <div className="task-panel-scroll">
        <form
          id="work-task-editor-form"
          className="task-panel-form"
          aria-label={task ? "编辑任务" : "添加任务"}
          onSubmit={(e) => void handleSubmit(e)}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(e) => {
            if (
              (e.ctrlKey || e.metaKey) &&
              e.key === "Enter" &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              if (task) {
                void flushAttributes();
              } else {
                e.currentTarget.requestSubmit();
              }
            }
          }}
        >
          <fieldset disabled={saving}>
            <div className="task-panel-intro">
              <label className="sr-only" htmlFor="work-panel-title">
                任务标题
              </label>
              <textarea
                ref={titleRef}
                id="work-panel-title"
                aria-label="任务标题"
                className="task-panel-title"
                rows={1}
                autoFocus={!task}
                placeholder="准备做什么？"
                value={title}
                maxLength={1000}
                onChange={(e) => {
                  markEdited(false);
                  setTitle(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (
                    !task &&
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <TaskSubtitle
                value={notes}
                disabled={saving}
                onChange={(next) => {
                  markEdited(false);
                  setNotes(next);
                }}
              />
              <div className="task-date-options" aria-label="安排日期快捷选项">
                <button
                  type="button"
                  aria-pressed={planDate === quickToday}
                  disabled={saving || isCompleted}
                  onClick={() => {
                    markEdited(true);
                    setPlan({ kind: "date", date: quickToday });
                  }}
                >
                  今天
                </button>
                <button
                  type="button"
                  aria-pressed={planDate === quickTomorrow}
                  disabled={saving || isCompleted}
                  onClick={() => {
                    markEdited(true);
                    setPlan({ kind: "date", date: quickTomorrow });
                  }}
                >
                  明天
                </button>
                <DatePicker
                  value={planDate}
                  onChange={(d) => {
                    markEdited(true);
                    setPlan(d ? { kind: "date", date: d } : null);
                  }}
                  label="安排日期"
                  disabled={saving || isCompleted}
                  className={
                    !!planDate &&
                    planDate !== quickToday &&
                    planDate !== quickTomorrow
                      ? "selected task-date-chip"
                      : "task-date-chip"
                  }
                  display={
                    !planDate ||
                    planDate === quickToday ||
                    planDate === quickTomorrow
                      ? "选择日期"
                      : specificDateLabel(planDate)
                  }
                />
                <button
                  type="button"
                  aria-pressed={!planDate}
                  disabled={saving || isCompleted}
                  onClick={() => {
                    markEdited(true);
                    setPlan(null);
                  }}
                >
                  没有日期
                </button>
              </div>
            </div>
            <div className="task-panel-field task-reminder">
              <TaskPanelIcon name="clock" />
              <DatePicker
                id="work-panel-deadline"
                label="提醒"
                mode="datetime"
                clearable
                className="date-picker-field"
                value={deadlineLocal}
                disabled={saving}
                display={deadlineDisplay}
                onChange={(local) => {
                  markEdited(true);
                  if (!local) {
                    setDeadline(null);
                    return;
                  }
                  const atUtc = deadlineFromLocal(local);
                  setDeadline(
                    atUtc
                      ? { kind: "instant", atUtc, displayTimezone: zone }
                      : null,
                  );
                }}
              />
            </div>
            {task && (
              <TaskSubtasks
                key={`${task.id}:${subtaskRevision}`}
                taskId={task.id}
                revision={task.version}
                disabled={saving}
                flushRef={subtaskFlushRef}
                skipAutoCommitRef={skipSubtaskCommitRef}
                onChanged={onRefreshed}
              />
            )}
            <TaskDescription
              value={notes}
              disabled={saving}
              onChange={(next) => {
                markEdited(false);
                setNotes(next);
              }}
            />
          </fieldset>
        </form>
        {shownError && (
          <p className="task-panel-feedback error" role="alert">
            {feedbackMessage(shownError)}
          </p>
        )}
      </div>
      {task && (saving || shownError || attributesDirty) && (
        <footer className="task-panel-footer" role="status" aria-live="polite">
          <span>
            <span className="status-dot" />
            {saving
              ? "正在保存…"
              : shownError
                ? "保存未完成，修改已保留"
                : "等待自动保存…"}
          </span>
        </footer>
      )}
      <div className={`task-panel-bottom-bar${allowFocus ? "" : " no-focus"}`}>
        {task ? (
          <>
            {allowFocus && (
              <button
                type="button"
                className="task-panel-focus-btn"
                disabled={saving || isCompleted}
                onClick={() => {
                  void flushAttributes();
                  writePomodoroState(
                    assignPomodoroTask(
                      readPomodoroState(),
                      { id: task.id, title: title.trim() || task.title },
                      Date.now(),
                    ),
                  );
                }}
              >
                <TaskPanelIcon name="play" />
                <span>用番茄钟专注</span>
              </button>
            )}
            <button
              type="button"
              className="task-panel-complete-btn"
              disabled={saving}
              onClick={() => void toggleComplete()}
            >
              {isCompleted ? "标为未完成" : "完成"}
            </button>
            <TaskPanelActions
              taskId={task.id}
              allowFocus={allowFocus}
              disabled={saving}
              onBeforeDelete={() => {
                skipSubtaskCommitRef.current = true;
              }}
              onDeleteFailed={() => {
                skipSubtaskCommitRef.current = false;
              }}
              onClose={close}
              onChanged={async () => {
                setSubtaskRevision((value) => value + 1);
                await onRefreshed();
              }}
              onRefined={(value) => {
                setTitle(value.title);
                setNotes(value.notes);
              }}
            />
          </>
        ) : (
          <>
            <button
              type="button"
              className="task-panel-complete-btn"
              disabled={saving}
              onClick={close}
            >
              取消
            </button>
            <button
              type="submit"
              form="work-task-editor-form"
              className="task-panel-focus-btn"
              disabled={saving || !title.trim()}
            >
              {saving ? "添加中…" : "添加任务"}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
function ZoneEditor({
  data,
  save,
  onDirtyChange,
}: {
  data: WorkSnapshot;
  save: (a: Action) => Promise<boolean>;
  onDirtyChange: EditorGuard;
}) {
  const form = useGuardedDraft(
    {
      zone:
        data.settings[0]?.timeZone ??
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      version: data.settings[0]?.version ?? null,
    },
    "zone",
    onDirtyChange,
  );
  const zone = form.draft.zone;
  const setZone = (zone: string) => form.setDraft((d) => ({ ...d, zone }));
  const [preview, setPreview] = useState(false),
    [invalid, setInvalid] = useState("");
  const [templates, setTemplates] = useState<
    Array<{
      template: {
        id: string;
        title: string;
        version: number;
        enabled: boolean;
        timeZone: string;
      };
      futureTasks: Array<{ id: string; title: string; occurrenceKey: string }>;
    }>
  >([]);
  const [reading, setReading] = useState(false);
  const old = form.base.zone;
  useEffect(() => {
    onDirtyChange("zone-preview", preview || reading);
    return () => onDirtyChange("zone-preview", false);
  }, [preview, reading, onDirtyChange]);
  return (
    <section>
      <h2>工作空间时区</h2>
      <p>
        日期文字与完成历史保持不变，设备时区变化不会修改此设置。确定时刻不变，显示日期可能改变。启用的重复模板未来规则随此次确认更新。
      </p>
      <label>
        IANA 时区{" "}
        <input
          aria-label="工作空间时区"
          disabled={reading}
          value={zone}
          onChange={(e) => {
            setZone(e.target.value);
            setPreview(false);
          }}
        />
      </label>
      <button
        disabled={reading}
        onClick={async () => {
          setReading(true);
          setPreview(false);
          try {
            new Intl.DateTimeFormat("zh-CN", { timeZone: zone }).format();
            const snapshot = await invoke<{ templates: typeof templates }>(
              "recurrence_snapshot",
            );
            setTemplates(snapshot.templates.filter((r) => r.template.enabled));
            setPreview(true);
            setInvalid("");
          } catch (e) {
            setInvalid(
              e instanceof RangeError ? "请输入有效 IANA 时区" : errorText(e),
            );
          } finally {
            setReading(false);
          }
        }}
      >
        预览时区影响
      </button>
      {invalid && <p role="alert">{feedbackMessage(invalid)}</p>}
      {preview && (
        <>
          <p>
            {old} → {zone}。日期型值保持原文字。
          </p>
          <p>
            以下启用模板从明日起使用新时区。已生成实例的原定日期、身份和历史完成记录不变；尚未展开的日期按新时区解释。
          </p>
          {templates.map(({ template, futureTasks }) => (
            <details key={template.id}>
              <summary>
                {template.title}：{template.timeZone} → {zone}（
                {futureTasks.length} 个已生成未来实例保持原日期）
              </summary>
              {futureTasks.map((task) => (
                <p key={task.id}>
                  {task.title}（原定 {task.occurrenceKey}）
                </p>
              ))}
            </details>
          ))}
          {data.tasks.flatMap((t) =>
            (["plan", "deadline", "followUp"] as const)
              .filter((k) => t[k]?.kind === "instant")
              .map((k) => (
                <p key={t.id + k}>
                  {t.title}（{k}）：{timeLabel(t[k], old)} →{" "}
                  {timeLabel(t[k], zone)}
                </p>
              )),
          )}
          <button
            onClick={async () => {
              if (
                await save({
                  type: "zone",
                  timeZone: zone,
                  expectedVersion: form.base.version,
                  expectedTemplates: templates.map(({ template }) => [
                    template.id,
                    template.version,
                  ]),
                })
              ) {
                form.accept();
                setPreview(false);
              }
            }}
          >
            确认工作空间时区
          </button>
        </>
      )}
      {(form.dirty || preview) && (
        <button
          disabled={reading}
          onClick={() => {
            form.discard();
            setPreview(false);
            setInvalid("");
          }}
        >
          放弃时区修改
        </button>
      )}
    </section>
  );
}
function LabelEditor({
  data,
  save,
  onDirtyChange,
}: {
  data: WorkSnapshot;
  save: (a: Action) => Promise<boolean>;
  onDirtyChange: EditorGuard;
}) {
  const [id, setId] = useState(""),
    [newId, setNewId] = useState(() => crypto.randomUUID());
  const selected = data.labels.find((l) => l.id === id);
  const form = useGuardedDraft(
    { name: selected?.name ?? "", version: selected?.version ?? null },
    "label",
    onDirtyChange,
  );
  const name = form.draft.name;
  const setName = (name: string) => form.setDraft((d) => ({ ...d, name }));
  useEffect(() => {
    if (id && !selected && !form.dirty) setId("");
  }, [id, selected, form.dirty]);
  return (
    <section>
      <h2>标签</h2>
      <select
        aria-label="编辑标签"
        value={id}
        disabled={form.dirty}
        onChange={(e) => {
          setId(e.target.value);
        }}
      >
        <option value="">新建标签</option>
        {data.labels.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
      <input
        aria-label="标签名称"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button
        onClick={async () => {
          if (
            await save({
              type: "label",
              id: id || newId,
              name,
              expectedVersion: form.base.version,
            })
          ) {
            form.accept();
            setId("");
            setNewId(crypto.randomUUID());
          }
        }}
      >
        保存标签
      </button>
      {form.dirty && <button onClick={form.discard}>放弃标签修改</button>}
      <p>重命名保留标签身份和所有任务引用。</p>
    </section>
  );
}
function ProjectEditor({
  project: p,
  data,
  save,
  confirm,
  row,
  onDirtyChange,
  confirmedAction,
}: {
  project: WorkProject;
  data: WorkSnapshot;
  save: (a: Action) => Promise<boolean>;
  confirm: (v: { action: Action; description: string }) => void;
  row: (t: WorkTask, r?: string[]) => React.ReactNode;
  onDirtyChange: EditorGuard;
  confirmedAction: Action | null;
}) {
  const form = useGuardedDraft(
    {
      status: p.status === "draft" ? "active" : p.status,
      archive: !!p.archivedAt,
      focused: !!p.focused,
      cancel: false,
      version: p.version,
      planVersion: p.planVersion,
    },
    "project:" + p.id,
    onDirtyChange,
  );
  const { status, archive, focused, cancel } = form.draft;
  const setStatus = (status: string) =>
    form.setDraft((d) => ({ ...d, status }));
  const setArchive = (archive: boolean) =>
    form.setDraft((d) => ({ ...d, archive }));
  const setFocused = (focused: boolean) =>
    form.setDraft((d) => ({ ...d, focused }));
  const setCancel = (cancel: boolean) =>
    form.setDraft((d) => ({ ...d, cancel }));
  const [section, setSection] = useState(""),
    [sectionId, setSectionId] = useState(() => crypto.randomUUID());
  const tasks = data.tasks.filter((t) => t.projectId === p.id),
    top = tasks.filter((t) => !t.parentId),
    leaves = tasks.filter((t) => !tasks.some((c) => c.parentId === t.id)),
    remaining = tasks.filter((t) => !terminal(t)),
    selected = data.sections.find((s) => s.id === section);
  const sectionForm = useGuardedDraft(
    {
      name: selected?.name ?? "",
      rank: selected?.rank ?? 0,
      version: selected?.version ?? null,
    },
    "section:" + p.id,
    onDirtyChange,
  );
  const { name, rank } = sectionForm.draft;
  const setName = (name: string) =>
    sectionForm.setDraft((d) => ({ ...d, name }));
  const setRank = (rank: number) =>
    sectionForm.setDraft((d) => ({ ...d, rank }));
  useEffect(() => {
    if (section && !selected && !sectionForm.dirty) setSection("");
  }, [section, selected, sectionForm.dirty]);
  useEffect(() => {
    if (confirmedAction?.type === "project" && confirmedAction.id === p.id)
      form.discard();
    if (
      confirmedAction?.type === "section" &&
      confirmedAction.projectId === p.id
    ) {
      sectionForm.discard();
      setSection("");
    }
  }, [confirmedAction]);
  return (
    <section>
      <h2>{p.name}</h2>
      <p>
        顶层：已完成 {top.filter((t) => t.status === "completed").length}
        、未完成 {top.filter((t) => !terminal(t)).length}、已取消{" "}
        {top.filter((t) => t.status === "cancelled").length}。兼容叶子进度：
        {leaves.filter((t) => t.status === "completed").length}/
        {leaves.filter((t) => t.status !== "cancelled").length}。
      </p>
      <details>
        <summary>项目状态与归档</summary>
        <select
          aria-label="项目生命周期"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {Object.entries(projectStatuses)
            .filter(([k]) => k !== "draft")
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={focused}
            onChange={(e) => setFocused(e.target.checked)}
          />
          关注（保留旧追踪选择）
        </label>
        <label>
          <input
            type="checkbox"
            checked={archive}
            onChange={(e) => setArchive(e.target.checked)}
          />
          归档
        </label>
        <p>
          未结束任务 {remaining.length}{" "}
          项。可先打开任务移动，或明确选择批量取消。
        </p>
        <label>
          <input
            type="checkbox"
            checked={cancel}
            onChange={(e) => setCancel(e.target.checked)}
          />
          结束项目时取消剩余任务
        </label>
        <button
          onClick={() =>
            confirm({
              action: {
                type: "project",
                id: p.id,
                expectedVersion: form.base.version,
                expectedPlanVersion: form.base.planVersion,
                status,
                archive,
                focused,
                cancelRemaining: cancel,
              },
              description: `项目 → ${projectStatuses[status]}${archive ? "，归档" : ""}。${["completed", "cancelled"].includes(status) ? `未结束任务 ${remaining.length} 项：${remaining.map((t) => t.title).join("、") || "无"}。${cancel ? "将批量取消，不会算作完成。" : "请先移动或处理；有剩余任务时执行将被阻止。"}` : "暂停保留安排与真实期限；重开将按所选项取消归档。"}`,
            })
          }
        >
          预览项目变更
        </button>
        {form.dirty && <button onClick={form.discard}>放弃项目修改</button>}
      </details>
      <details>
        <summary>管理分区</summary>
        <select
          aria-label="编辑分区"
          value={section}
          disabled={sectionForm.dirty}
          onChange={(e) => {
            setSection(e.target.value);
          }}
        >
          <option value="">新建分区</option>
          {data.sections
            .filter((s) => s.projectId === p.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </select>
        <input
          aria-label="分区名称"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          aria-label="分区顺序"
          type="number"
          min={0}
          value={rank}
          onChange={(e) => setRank(Number(e.target.value))}
        />
        <button
          onClick={async () => {
            if (
              await save({
                type: "section",
                id: section || sectionId,
                projectId: p.id,
                name,
                rank,
                delete: false,
                expectedVersion: sectionForm.base.version,
              })
            ) {
              sectionForm.accept();
              setSection("");
              setSectionId(crypto.randomUUID());
            }
          }}
        >
          保存分区
        </button>
        {sectionForm.dirty && (
          <button onClick={sectionForm.discard}>放弃分区修改</button>
        )}
        {selected && (
          <button
            disabled={sectionForm.dirty}
            onClick={() =>
              confirm({
                action: {
                  type: "section",
                  id: selected.id,
                  projectId: p.id,
                  name: selected.name,
                  rank: selected.rank,
                  delete: true,
                  expectedVersion: selected.version,
                },
                description: `删除分区「${selected.name}」，${tasks.filter((t) => t.sectionId === selected.id).length} 项任务进入未分区，任务不删除。`,
              })
            }
          >
            删除分区
          </button>
        )}
      </details>
      {[null, ...data.sections.filter((s) => s.projectId === p.id)].map((s) => (
        <section key={s?.id ?? "none"}>
          <h3>{s?.name ?? "未分区"}</h3>
          {tasks
            .filter((t) => t.sectionId === (s?.id ?? null))
            .map((t) =>
              row(
                t,
                t.parentId
                  ? [
                      "子任务：" +
                        (data.tasks.find((p) => p.id === t.parentId)?.title ??
                          ""),
                    ]
                  : [],
              ),
            )}
        </section>
      ))}
    </section>
  );
}
