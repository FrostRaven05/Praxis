import { invoke } from "./native-recovery";
import { feedbackMessage } from "./feedback-message";
import praxisMark from "../landing/mark.svg";
import "./personal-shell.css";
import "./feedback.css";
import { AccountButton, AccountPage, type SettingsSection } from "./AccountPanel";
import { PersonalAgentPanel } from "./LazyPersonalAgentPanel";
import { PersonalTodoHome } from "./PersonalTodoHome";
import { PraxisIcon, type PraxisIconName } from "./PersonalTaskComposer";
import { LanSyncStatus } from "./LanSyncStatus";
import { useLanRefresh } from "./useLanRefresh";
import { ProductivityView, type TodayContent } from "./ProductivityView";
import { TaskActionMenu } from "./TaskActionMenu";
import { dayTimeline, recommendBacklog } from "./day-timeline";
import { createDayPlanRequest, DayPlanSaveError, saveDayPlan, type DayPlanIntent, type DayPlanRequest } from "./day-planning";
import { DaySuggestion } from "./DaySuggestion";
import { DateStrip } from "./DateStrip";
import { ProjectNavigation } from "./ProjectNavigation";
import { listedPersonalTaskQuery, projectStates, taskStates } from "@praxis/application";
import { TaskDetailPanel } from "./TaskDetailPanel";
import { TaskCompletionButton } from "./TaskCompletionButton";
import { TaskCompletionTitle } from "./TaskCompletionTitle";
import { animateTaskCompletion } from "./task-completion-motion";
import { FocusBar } from "./FocusBar";
import { assignPomodoroTask, readPomodoroState, writePomodoroState } from "./pomodoro";
import { personalTasks, personalTodoTasks } from "./personal-task-storage";
import { noteSubtitle } from "./task-note";
import { currentSubtask } from "./current-subtask";
import { computeNextStepHandoff, parentToAutoComplete, type NextStepHandoff } from "./next-step-handoff";
import { NextStepBanner } from "./NextStepBanner";
import { ProjectsView } from "./ProjectsView";
import { planning } from "./storage";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  calendarDate,
  CaptureToday,
  ChangeCompletion,
  type DailyTask,
  type EditReceipt,
  validCalendarDate,
  dayPeriods,
  dayPeriodLabels,
  defaultPeriodForDate,
  localHour,
  orderedDayItems,
  periodForTime,
  periodTemporalState,
  type DayArrangementItem,
  taskPeriod,
  type DayPeriod,
  type PlanChange,
  type WorkProject,
  type WorkTask,
  type WorkSnapshot,
  timeDay,
} from "@praxis/application";
import {
  nativeAvailable,
  taskStorage,
  desktopAvailable,
  completionStorage,
} from "./storage";

const todayTasks = new CaptureToday(taskStorage);
async function listedDay(date: string) {
  if (desktopAvailable) return todayTasks.list(date);
  const [tasks, personal] = await Promise.all([
    todayTasks.list(date),
    personalTasks.read().catch(() => null),
  ]);
  const notes = new Map(
    personal?.work.tasks.map((task) => [task.id, task.notes]) ?? [],
  );
  return tasks.map((task) => ({
    ...task,
    notes: notes.get(task.taskId) ?? "",
  }));
}
const completion = new ChangeCompletion(completionStorage);
const periodTitles: Record<(typeof dayPeriods)[number], string> = {
  morning: "早上",
  afternoon: "中午",
  evening: "晚上",
};
function periodIconName(period: DayPeriod): PraxisIconName {
  if (period === "morning") return "dawn";
  if (period === "evening") return "moon";
  return "sun";
}
function formatDayTitle(dateStr: string, todayStr: string) {
  if (dateStr === todayStr) return "今天";
  const parsed = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const wk = ["日", "一", "二", "三", "四", "五", "六"][parsed.getUTCDay()] ?? "";
  return `${parsed.getUTCMonth() + 1}月${parsed.getUTCDate()}日 周${wk}`;
}
const projectSwatchVars = [
  "var(--proj-1, var(--accent))",
  "var(--proj-2, var(--success))",
  "var(--proj-3, var(--dawn))",
];
function projectSwatchColor(projectId: string | null | undefined) {
  if (!projectId) return projectSwatchVars[0];
  let hash = 0;
  for (let i = 0; i < projectId.length; i += 1) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return projectSwatchVars[hash % projectSwatchVars.length]!;
}
function localDay(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const instant = new Date();
  return { instant, timeZone, date: calendarDate(instant, timeZone) };
}
function message(error: unknown): string {
  return error instanceof Error
    ? error.message
    : typeof error === "string"
      ? error
      : "暂时无法完成操作，请重试。";
}

export function App() {
  const [personalAgent, setPersonalAgent] = useState<{
    mode: "decompose" | "next" | "task";
    projectId?: string | undefined;
    taskId?: string | undefined;
    initialInput?: string | undefined;
    independentOnly?: boolean;
  } | null>(null);
  const [workTaskId, setWorkTaskId] = useState<string | null>(null);
  const [workProjectId, setWorkProjectId] = useState<string | null>(null);
  const [workTabRevision, setWorkTabRevision] = useState(0);
  const [workStartTab, setWorkStartTab] = useState<"today" | "trash" | "repeat">("today");
  const [timelineTab, setTimelineTab] = useState("today");
  useEffect(() => {
    const open = (e: Event) => {
      setWorkProjectId(null);
      setPersonalAgent(null);
      setWorkTaskId((e as CustomEvent<string>).detail);
    };
    window.addEventListener("praxis-work-task", open);
    return () => window.removeEventListener("praxis-work-task", open);
  }, []);
  const [projectNavigation, setProjectNavigation] = useState(0);
  const [projectBusy, setProjectBusy] = useState(false);
  const [, setDetailBusy] = useState(false);
  const [inboxBusy, setInboxBusy] = useState(false);
  const [captureFocusRevision, setCaptureFocusRevision] = useState(0);
  const [, setDetailDirty] = useState(false);
  const [projectForm, setProjectForm] = useState<"new" | "edit" | null>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [dayWorkspace, setDayWorkspace] = useState<WorkSnapshot | null>(null);
  const [projectRevision, setProjectRevision] = useState(0);
  const projectsChanged = useCallback(
    () => setProjectRevision((n) => n + 1),
    [],
  );
  const [view, setView] = useState<"todos" | "day" | "projects">(
    "day",
  );
  const beforeProjectForm = useRef(view);
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("account");
  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0 });
  }, [view, projectId, projectNavigation]);
  const [planningBusy, setPlanningBusy] = useState(false);
  const planningSaving = useRef(false);
  const suggestionSaving = useRef(false);
  const [day, setDay] = useState(localDay);
  const [workspaceZone, setWorkspaceZone] = useState<string | null>(null);
  const applyWorkspaceZone = useCallback((zone: string) => {
    setWorkspaceZone(zone);
    setDay((previous) => {
      const current = localDay(zone);
      return previous.date === current.date && previous.timeZone === zone
        ? previous
        : current;
    });
  }, []);
  const [recoveryDate, setRecoveryDate] = useState<string | null>(null);
  const displayedDate = recoveryDate ?? day.date;
  const [editorRevision, setEditorRevision] = useState(0);
  const [editBaseline, setEditBaseline] = useState<DailyTask | null>(null);
  const [items, setItems] = useState<DailyTask[]>([]);
  const [draftsByDate, setDraftsByDate] = useState<Record<string, string>>({});
  const title = draftsByDate[displayedDate] ?? "";
  const setTitleForDate = useCallback((targetDate: string, value: string) => {
    setDraftsByDate((prev) => {
      if (!value) {
        if (!(targetDate in prev)) return prev;
        const { [targetDate]: _, ...rest } = prev;
        return rest;
      }
      return { ...prev, [targetDate]: value };
    });
  }, []);
  const [capturePeriodOverride, setCapturePeriodOverride] = useState<DayPeriod | null>(null);
  const [periodPopoverOpen, setPeriodPopoverOpen] = useState(false);
  const periodPopoverRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!periodPopoverOpen) return;
    const onDown = (event: PointerEvent) => {
      if (periodPopoverRef.current?.contains(event.target as Node)) return;
      setPeriodPopoverOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setPeriodPopoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [periodPopoverOpen]);
  const [changingId, setChangingId] = useState<string | null>(null);
  const [changeError, setChangeError] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [collapsedPeriods, setCollapsedPeriods] = useState<
    Partial<Record<DayPeriod, boolean>>
  >({});
  const pendingDate = todayTasks.pendingDateFor(title, day.timeZone, undefined);
  const [dayHandoff, setDayHandoff] = useState<NextStepHandoff | null>(null);
  const completedItems = items.filter((item) => item.status === "completed");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [todosActiveCount, setTodosActiveCount] = useState(0);
  const [todayCachedCount, setTodayCachedCount] = useState(0);
  const [taskMenu, setTaskMenu] = useState<{
    id: string;
    title: string;
    x: number;
    y: number;
  } | null>(null);
  useEffect(() => {
    if (!taskMenu) return;
    const close = () => setTaskMenu(null);
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(".task-list-menu")
      )
        return;
      close();
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", escape);
    };
  }, [taskMenu]);
  const handleTimelineTab = useCallback((tab: string) => {
    setTimelineTab(tab);
    if (
      tab === "today" ||
      tab === "trash" ||
      tab === "repeat"
    ) {
      setWorkStartTab(tab);
    }
    if (tab !== "today") setSelectedId(null);
  }, []);
  const queryVersion = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = items.find((item) => item.taskId === selectedId);
  const [pendingPlan, setPendingPlan] = useState<DayPlanRequest | null>(null);
  const draggingPlan = useRef<string | null>(null);
  useEffect(() => {
    if (displayedDate !== day.date || loading || loadError) return;
    const activeDayTasks = items.filter(
      (item) => item.status !== "completed" && item.status !== "cancelled",
    ).length;
    setTodayCachedCount(activeDayTasks);
  }, [displayedDate, day.date, items, loading, loadError]);
  useEffect(() => {
    if (!desktopAvailable) return;
    let active = true;
    const loadCounts = () => {
      void personalTodoTasks
        .read()
        .then((res) => {
          if (!active) return;
          const { groups } = listedPersonalTaskQuery(res.work, null, new Date(), res.fallbackZone);
          const count = Object.values(groups).reduce((sum, tasks) => sum + tasks.length, 0);
          setTodosActiveCount(count);
        })
        .catch(() => {});
    };
    loadCounts();
    window.addEventListener("focus", loadCounts);
    window.addEventListener("praxis-lan-sync", loadCounts);
    window.addEventListener("praxis-task-editor-closed", loadCounts);
    return () => {
      active = false;
      window.removeEventListener("focus", loadCounts);
      window.removeEventListener("praxis-lan-sync", loadCounts);
      window.removeEventListener("praxis-task-editor-closed", loadCounts);
    };
  }, [projectRevision, view]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    period: DayPeriod;
    planId?: string;
    position: "before" | "after";
  } | null>(null);
  const planWriteBusy =
    planningBusy ||
    changingId !== null ||
    saving ||
    loading ||
    pendingPlan !== null;
  const planLocked = planWriteBusy || inboxBusy;

  const loadedDate = useRef("");
  const refresh = useCallback(async (date: string) => {
    const version = ++queryVersion.current;
    if (loadedDate.current !== date) setLoading(true);
    try {
      const tasks = await listedDay(date);
      if (version === queryVersion.current) {
        setItems(tasks);
        loadedDate.current = date;
        setLoadError("");
        return tasks;
      }
    } catch (error) {
      if (version === queryVersion.current) setLoadError(message(error));
    } finally {
      if (version === queryVersion.current) setLoading(false);
    }
  }, []);
  useLanRefresh(
    () => {
      const version = queryVersion.current;
      return listedDay(displayedDate).then((tasks) => ({ version, tasks }));
    },
    ({ version, tasks }) => {
      if (version === queryVersion.current && !planningSaving.current) setItems(tasks);
    },
    planLocked || view !== "day",
    displayedDate,
  );
  const synced = useCallback(() => {
    window.dispatchEvent(new Event("praxis-lan-sync"));
    setProjectRevision((n) => n + 1);
  }, []);
  const workChanged = useCallback(() => {
    projectsChanged();
    void refresh(displayedDate);
  }, [projectsChanged, refresh, displayedDate]);

  useEffect(() => {
    if (view === "day") void refresh(displayedDate);
    return () => {
      queryVersion.current += 1;
    };
  }, [displayedDate, refresh, view]);

  useEffect(() => {
    const update = () => {
      const current = localDay(workspaceZone ?? undefined);
      setDay((previous) =>
        previous.date === current.date && previous.timeZone === current.timeZone
          ? previous
          : current,
      );
    };
    const onFocus = () => {
      update();
      void refresh(recoveryDate ?? localDay(workspaceZone ?? undefined).date);
    };
    const timer = window.setInterval(update, 15_000);
    window.addEventListener("focus", onFocus);
    const listener = Capacitor.isNativePlatform()
      ? NativeApp.addListener("appStateChange", ({ isActive }) => {
          if (isActive) onFocus();
        })
      : undefined;
    return () => {
      void listener?.then((handle) => handle.remove());
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh, recoveryDate, workspaceZone]);

  const quickCapture = useCallback(() => {
    if (
      projectBusy ||
      planningBusy ||
      inboxBusy ||
      (view === "day" && planLocked)
    )
      return;
    setPersonalAgent(null);
    setSelectedId(null);
    setWorkTaskId(null);
    setView("todos");
    setCaptureFocusRevision((revision) => revision + 1);
  }, [
    projectBusy,
    planningBusy,
    inboxBusy,
    view,
    planLocked,
  ]);
  const openProject = useCallback(
    (id: string | null) => {
      if (
        projectBusy ||
        planningBusy ||
        inboxBusy ||
        (view === "day" && planLocked)
      )
        return;
      setPersonalAgent(null);
      setProjectForm(null);
      setProjectNavigation((n) => n + 1);
      setSelectedId(null);
      setWorkTaskId(null);
      setWorkProjectId(null);
      setProjectId(id);
      setView("projects");
    },
    [
      projectBusy,
      planningBusy,
      inboxBusy,
      view,
      planLocked,
    ],
  );
  useEffect(() => {
    const open = (e: Event) => openProject((e as CustomEvent<string>).detail);
    window.addEventListener("praxis-work-project", open);
    return () => window.removeEventListener("praxis-work-project", open);
  }, [openProject]);
  useEffect(() => {
    const manage = (event: Event) => {
      if (projectBusy || planningBusy || inboxBusy || (view === "day" && planLocked)) return;
      setPersonalAgent(null);
      setProjectForm(null);
      setWorkTaskId(null);
      setWorkProjectId((event as CustomEvent<string>).detail);
      setView("day");
    };
    window.addEventListener("praxis-project-settings", manage);
    return () => window.removeEventListener("praxis-project-settings", manage);
  }, [projectBusy, planningBusy, inboxBusy, view, planLocked]);
  function openSettings() {
    if (projectBusy || planningBusy || inboxBusy) return;
    setSettingsSection("account");
    setAccountOpen(true);
  }
  function openTodos() {
    if(projectBusy || planningBusy || inboxBusy || (view==="day" && planLocked)) return;
    setPersonalAgent(null);
    setSelectedId(null);setWorkTaskId(null);setWorkProjectId(null);setView("todos");
  }
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        document.querySelector("dialog[open]") ||
        projectBusy ||
        (view === "day" && planLocked) ||
        planningBusy ||
        inboxBusy
      )
        return;
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "q" &&
        !(
          event.target instanceof Element &&
          event.target.closest("input, textarea, select, [contenteditable]")
        ) &&
        !document.querySelector(".task-action-popover,.date-picker-popover")
      ) {
        event.preventDefault();
        quickCapture();
      }
      if (
        desktopAvailable &&
        event.ctrlKey &&
        event.shiftKey &&
        event.key.toLowerCase() === "n"
      ) {
        event.preventDefault();
        quickCapture();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    projectBusy,
    planningBusy,
    inboxBusy,
    quickCapture,
    view,
    planLocked,
  ]);
  async function updatePlanning(request: DayPlanRequest) {
    if (planningSaving.current) return;
    planningSaving.current = true;
    queryVersion.current += 1;
    setPlanningBusy(true);
    setChangeError("");
    try {
      const result = await saveDayPlan(request, {
        write: (date, changes) => planning.update(date, changes),
        read: async (date) => ({ tasks: await listedDay(date) }),
      });
      setPendingPlan(null);
      if (result === "changed") setChangeError("任务已更新，已显示最新安排。");
      // A failed read after an acknowledged save must not create another pending write.
      const rows = await refresh(displayedDate);
      const current = rows?.find((task) => task.taskId === selectedId);
      if (current) {
        setEditBaseline(current);
        setEditorRevision((revision) => revision + 1);
      }
    } catch (error) {
      if (error instanceof DayPlanSaveError) {
        setChangeError(error.message);
        setPendingPlan(error.pending);
      } else {
        setChangeError("暂时无法调整安排，请稍后重试。");
      }
    } finally {
      planningSaving.current = false;
      setPlanningBusy(false);
    }
  }
  function arrangeDay(intent: DayPlanIntent) {
    if (planLocked || planningSaving.current) return;
    const request = createDayPlanRequest(displayedDate, intent, { tasks: items });
    if (request) return updatePlanning(request);
  }
  async function autoArrangeDay(content?: TodayContent) {
    if (planLocked || planningSaving.current) return;
    const zone = content?.zone ?? day.timeZone;
    const plannedHours: Record<string, number> = {};
    if (content) {
      for (const task of content.data.tasks) {
        if (
          task.plan?.kind === "instant" &&
          timeDay(task.plan, zone) === displayedDate
        ) {
          plannedHours[task.id] = localHour(new Date(task.plan.atUtc), zone);
        }
      }
    }
    const intent: DayPlanIntent = {
      type: "auto",
      today: day.date,
      nowIso: new Date().toISOString(),
      timeZone: zone,
      plannedHours,
    };
    const request = createDayPlanRequest(displayedDate, intent, {
      tasks: items,
    });
    if (!request || !request.changes.length) {
      setChangeError("当前早中晚安排已符合时间顺序。");
      return;
    }
    await updatePlanning(request);
  }
  async function savePlan(change: PlanChange) {
    await arrangeDay({ type: "focus", taskId: change.taskId, planId: change.planId, isFocus: change.isFocus });
  }
  function dailyArrangementRows(): (DayArrangementItem & {
    task: DailyTask;
  })[] {
    return items
        .filter((task) =>
          ["todo", "in_progress", "blocked", "waiting"].includes(task.status),
        )
        .map((task) => ({
          key: task.planId,
          dayPeriod: taskPeriod(task),
          dayRank: task.dayRank ?? 0,
          createdAt: task.createdAt,
          task,
        }));
  }
  function moveDayTask(
    planId: string,
    period: DayPeriod,
    anchorId?: string,
    position: "before" | "after" = "before",
  ) {
    void arrangeDay({ type: "move", key: planId, period, ...(anchorId ? { anchorId } : {}), position });
  }
  function clearDrag() {
    draggingPlan.current = null;
    setDraggingId(null);
    setDropTarget(null);
  }
  function dropTask(
    event: DragEvent,
    period: DayPeriod,
    anchorId?: string,
    position: "before" | "after" = "before",
  ) {
    if (!draggingPlan.current) return;
    event.preventDefault();
    event.stopPropagation();
    const planId = draggingPlan.current;
    clearDrag();
    moveDayTask(planId, period, anchorId, position);
  }
  function moveWithKeyboard(event: ReactKeyboardEvent, key: string) {
    if (planLocked) return;
    const rows = dailyArrangementRows();
    const task = rows.find((row) => row.key === key);
    if (!task) return;
    const period = task.dayPeriod;
    const tasks = orderedDayItems(rows, period);
    const index = tasks.findIndex((item) => item.key === key);
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      const target = tasks[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (target)
        moveDayTask(
          key,
          period,
          target.key,
          event.key === "ArrowUp" ? "before" : "after",
        );
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const target =
        dayPeriods[
          dayPeriods.indexOf(period) + (event.key === "ArrowLeft" ? -1 : 1)
        ];
      if (target) moveDayTask(key, target);
    }
  }
  async function capture(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || planningBusy) return;
    const submittedTitle = title;
    setSaving(true);
    setSaveError("");
    try {
      const current = localDay(day.timeZone);
      setDay(current);
      const task = await todayTasks.add(submittedTitle, current.timeZone, displayedDate, undefined);
      const preferredPeriod =
        capturePeriodOverride ??
        defaultPeriodForDate(
          task.executionDate,
          current.date,
          new Date(),
          current.timeZone,
          task.title,
        );
      if (preferredPeriod !== taskPeriod(task)) {
        const snapshot = await todayTasks.list(task.executionDate);
        const moveRequest = createDayPlanRequest(
          task.executionDate,
          { type: "move", key: task.planId, period: preferredPeriod, position: "after" },
          { tasks: snapshot },
        );
        if (moveRequest && moveRequest.changes.length) {
          await saveDayPlan(moveRequest, {
            write: (date, changes) =>
              planning.update(date, changes),
            read: async (date) => ({
              tasks: await todayTasks.list(date),
            }),
          }).catch(() => undefined);
        }
      }
      setTitleForDate(displayedDate, "");
      // A refresh failure must not imply that the successful save failed.
      setRecoveryDate(
        task.executionDate !== current.date ? task.executionDate : null,
      );
      await refresh(task.executionDate);
      inputRef.current?.focus();
    } catch (error) {
      const pending = todayTasks.pendingDateFor(submittedTitle, day.timeZone, undefined);
      if (pending) setRecoveryDate(pending);
      setSaveError(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function acceptSuggestion(task: WorkTask, zone: string, targetDate = displayedDate) {
    if (suggestionSaving.current || planWriteBusy)
      throw Error("正在保存其他更改，请稍后再试。");
    suggestionSaving.current = true;
    setPlanningBusy(true);
    setChangeError("");
    try {
      await planning.acceptSuggestion(
        {
          taskId: task.id,
          title: task.title,
          version: task.version,
          createdAt: task.createdAt,
        },
        targetDate,
        zone,
      );
      const preferredPeriod =
        task.plan?.kind === "instant" && timeDay(task.plan, zone) === targetDate
          ? defaultPeriodForDate(
              targetDate,
              day.date,
              new Date(task.plan.atUtc),
              zone,
            )
          : defaultPeriodForDate(
              targetDate,
              day.date,
              new Date(),
              zone,
              task.title,
            );
      if (preferredPeriod !== "morning") {
        const snapshot = await todayTasks.list(targetDate);
        const accepted = snapshot.find((item) => item.taskId === task.id);
        if (accepted && preferredPeriod !== taskPeriod(accepted)) {
          const moveRequest = createDayPlanRequest(
            targetDate,
            { type: "move", key: accepted.planId, period: preferredPeriod, position: "after" },
            { tasks: snapshot },
          );
          if (moveRequest && moveRequest.changes.length) {
            await saveDayPlan(moveRequest, {
              write: (date, changes) =>
                planning.update(date, changes),
              read: async (date) => ({
                tasks: await todayTasks.list(date),
              }),
            }).catch(() => undefined);
          }
        }
      }
      window.dispatchEvent(new Event("praxis-lan-sync"));
      workChanged();
    } catch (error) {
      setChangeError(message(error));
      throw error;
    } finally {
      suggestionSaving.current = false;
      setPlanningBusy(false);
    }
  }

  async function returnFromDay(task: DailyTask) {
    if (planLocked || planningSaving.current || task.version === undefined) return;
    planningSaving.current = true;
    queryVersion.current += 1;
    setPlanningBusy(true);
    setChangeError("");
    try {
      await invoke("unschedule_task", {command:{
        operationId:crypto.randomUUID(), occurredAt:new Date().toISOString(), taskId:task.taskId,
        planId:task.planId, executionDate:task.executionDate, expectedVersion:task.version,
      }});
      if (selectedId === task.taskId) setSelectedId(null);
      projectsChanged();
    } catch (error) {
      setChangeError(feedbackMessage(error));
    } finally {
      try { await refresh(displayedDate); }
      finally { planningSaving.current = false; setPlanningBusy(false); }
    }
  }

  async function scheduleTaskForDay(taskId: string) {
    const current = await personalTasks.read();
    const task = current.query.task(taskId);
    if (!task) throw Error("任务已变化，请重新读取。");
    await acceptSuggestion(task, current.query.timeZone, calendarDate(new Date(), current.query.timeZone));
  }

  async function completeHandoffParent(parent: WorkTask) {
    const current = await personalTasks.read();
    await personalTasks.change(current, parent.id, {
      type: "status",
      status: "completed",
    });
    setDayHandoff(null);
    workChanged();
  }

  async function changeStatus(item: DailyTask) {
    if (changingId || planningBusy || pendingPlan) return;
    setChangingId(item.taskId);
    setChangeError("");
    let clearMotion = () => {};
    try {
      const updated = await completion.change(
        item,
        item.status === "completed" ? "undo" : "complete",
        day.timeZone,
      );
      if (updated.status === "completed") {
        clearMotion = await animateTaskCompletion(item.taskId);
        const personal = await personalTasks.read().catch(() => null);
        if (personal) {
          const autoParentId = parentToAutoComplete(
            item.taskId,
            personal.work.tasks,
          );
          if (autoParentId) {
            await personalTasks
              .change(personal, autoParentId, {
                type: "status",
                status: "completed",
              })
              .catch(() => undefined);
            workChanged();
          }
          const handoff = computeNextStepHandoff(
            item.taskId,
            personal.work,
            day.date,
            day.timeZone,
          );
          setDayHandoff(
            handoff && !(autoParentId && handoff.kind === "complete_parent")
              ? handoff
              : null,
          );
        }
      } else {
        setDayHandoff(null);
      }
      setSelectedId(null);
      await refresh(displayedDate);
    } catch (error) {
      setChangeError(message(error));
    } finally {
      clearMotion();
      setChangingId(null);
    }
  }

  async function showEdited(receipt: EditReceipt) {
    const date =
      receipt.after.status === "completed"
        ? (receipt.after.completionDate ?? displayedDate)
        : receipt.after.executionDate;
    setRecoveryDate(date === localDay(day.timeZone).date ? null : date);
    setEditBaseline(receipt.after);
    await refresh(date);
  }
  function selectDate(date: string) {
    if (projectBusy || planningBusy || inboxBusy)
      return;
    if (!validCalendarDate(date)) return;
    setPersonalAgent(null);
    setSelectedId(null);
    setWorkTaskId(null);
    setWorkProjectId(null);
    setWorkStartTab("today");
    setWorkTabRevision((n) => n + 1);
    setView("day");
    setRecoveryDate(date === localDay(day.timeZone).date ? null : date);
  }

  function rowDragProps(key: string, canArrange = true) {
    return {
      draggable: canArrange && !planLocked,
      onDragStart: (event: DragEvent<HTMLLIElement>) => {
        if (!canArrange || planLocked) {
          event.preventDefault();
          return;
        }
        draggingPlan.current = key;
        setDraggingId(key);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("application/x-praxis-plan", key);
      },
      onDragEnd: clearDrag,
      onDragOver: (event: DragEvent<HTMLLIElement>) => {
        if (!canArrange || !draggingPlan.current || planLocked) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        const row = dailyArrangementRows().find((row) => row.key === key);
        if (!row) return;
        const rect = event.currentTarget.getBoundingClientRect();
        setDropTarget({
          period: row.dayPeriod,
          planId: key,
          position:
            event.clientY < rect.top + rect.height / 2 ? "before" : "after",
        });
      },
      onDrop: (event: DragEvent<HTMLLIElement>) => {
        if (!canArrange) return;
        const row = dailyArrangementRows().find((row) => row.key === key);
        if (!row) return;
        const rect = event.currentTarget.getBoundingClientRect();
        dropTask(
          event,
          row.dayPeriod,
          key,
          event.clientY < rect.top + rect.height / 2 ? "before" : "after",
        );
      },
    };
  }
  function taskRow(
    item: DailyTask,
    reasons: string[] = [],
    allTasks: WorkTask[] = [],
    projects: WorkProject[] = [],
  ) {
    const subtitle = noteSubtitle(item.notes ?? "").trim();
    const objective =
      item.status === "completed" || !allTasks.length
        ? null
        : currentSubtask(allTasks, item.taskId);
    const project = item.projectId
      ? projects.find((p) => p.id === item.projectId)
      : undefined;
    const canArrange =
      desktopAvailable &&
      ["todo", "in_progress", "blocked"].includes(item.status);
    const targeted = dropTarget?.planId === item.planId;
    const isCompleted = item.status === "completed";
    const extraReasons = reasons.filter((reason) => reason !== "当日安排");
    const deadlineClass =
      item.deadlineDate && item.deadlineDate < day.date ? "meta-danger" : "meta-warn";
    return (
      <li
        key={item.planId}
        data-plan-id={item.planId}
        data-completion-row=""
        className={`task-item${isCompleted ? " completed is-done" : ""}${draggingId === item.planId ? " is-dragging" : ""}${targeted ? " drop-" + dropTarget.position : ""}`}
        onContextMenu={(event) => {
          if (!desktopAvailable || changingId || planningBusy)
            return;
          event.preventDefault();
          setTaskMenu({
            id: item.taskId,
            title: item.title,
            x: event.clientX,
            y: event.clientY,
          });
        }}
        {...rowDragProps(item.planId, canArrange)}
      >
        {canArrange && (
          <button
            type="button"
            className="task-drag-handle"
            disabled={planLocked}
            aria-label={`拖动排序：${item.title}`}
            aria-describedby="task-sort-help"
            title="拖动排序；方向键调整顺序与时段"
            onKeyDown={(event) => moveWithKeyboard(event, item.planId)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="5.5" cy="3.5" r="1.15" />
              <circle cx="10.5" cy="3.5" r="1.15" />
              <circle cx="5.5" cy="8" r="1.15" />
              <circle cx="10.5" cy="8" r="1.15" />
              <circle cx="5.5" cy="12.5" r="1.15" />
              <circle cx="10.5" cy="12.5" r="1.15" />
            </svg>
          </button>
        )}
        {desktopAvailable && (
          <TaskCompletionButton
            completed={isCompleted}
            busy={changingId === item.taskId}
            title={item.title}
            disabled={
              changingId !== null ||
              planningBusy ||
              pendingPlan !== null
            }
            onToggle={() => {
              void changeStatus(item);
            }}
          />
        )}
        <button
          disabled={planningBusy || inboxBusy}
          className={
            selectedId === item.taskId ? "task-row selected" : "task-row"
          }
          onClick={() => {
            setPersonalAgent(null);
            setEditBaseline(item);
            setSelectedId(selectedId === item.taskId ? null : item.taskId);
          }}
          aria-expanded={selectedId === item.taskId}
        >
          {!desktopAvailable && (
            <span className="task-circle" aria-hidden="true" />
          )}
          <span className="task-text">
            <span className="task-title-line">
              <span className="task-title">
                {item.isFocus && (
                  <span className="tag-pill iris task-focus" aria-label="当日重点">
                    重点
                  </span>
                )}
                {item.important && (
                  <span className="tag-pill iris task-important" aria-label="重要任务">
                    重要
                  </span>
                )}
                <TaskCompletionTitle taskId={item.taskId}>{item.title}</TaskCompletionTitle>
              </span>
            </span>
            {objective ? (
              <span className="task-meta-inline">
                <span className="meta-accent" title={objective.title}>
                  下一步 {objective.title}
                </span>
              </span>
            ) : (subtitle ||
              extraReasons.length > 0 ||
              (item.status !== "todo" && !isCompleted) ||
              (item.projectStatus && item.projectStatus !== "active") ||
              item.executionDate !== displayedDate) ? (
              <span className="task-meta">
                {subtitle && <span className="task-card-note">{subtitle}</span>}
                {extraReasons.map((reason) => (
                  <span className="timeline-reason" key={reason}>
                    {reason}
                  </span>
                ))}
                {item.status !== "todo" && !isCompleted && (
                  <span>
                    {taskStates[item.status]}
                    {item.statusReason ? `：${item.statusReason}` : ""}
                  </span>
                )}
                {item.projectStatus && item.projectStatus !== "active" && (
                  <span>项目{projectStates[item.projectStatus]}</span>
                )}
                {item.executionDate !== displayedDate && (
                  <span>安排于 {item.executionDate}</span>
                )}
              </span>
            ) : null}
          </span>
          {(project || item.deadlineDate) && (
            <span className="task-trail">
              {project && (
                <span className="task-trail-proj">
                  <span
                    className="proj-swatch"
                    style={{ background: projectSwatchColor(project.id) }}
                    aria-hidden="true"
                  />
                  <span>{project.name}</span>
                </span>
              )}
              {item.deadlineDate && (
                <span className={deadlineClass}>截止 {item.deadlineDate}</span>
              )}
            </span>
          )}
        </button>
        {desktopAvailable && !isCompleted && (
          <div className="row-actions">
            <button
              type="button"
              className="focus-whisper-btn"
              title="专注此任务"
              aria-label={`专注此任务：${item.title}`}
              onClick={() =>
                writePomodoroState(
                  assignPomodoroTask(
                    readPomodoroState(),
                    { id: item.taskId, title: item.title },
                    Date.now(),
                  ),
                )
              }
            >
              <PraxisIcon name="play" size={13} />
            </button>
          </div>
        )}
      </li>
    );
  }

  function renderDailyView(content?: TodayContent) {
    const timeline = content
      ? dayTimeline(
          content.data,
          items,
          displayedDate,
          content.now,
          content.zone,
        )
      : null;
    const isToday = displayedDate === day.date;
    const currentTimePeriod = periodForTime(content?.now ?? new Date(), day.timeZone);
    const effectiveCapturePeriod: DayPeriod =
      capturePeriodOverride ?? (isToday ? currentTimePeriod : "morning");
    const periodBuckets = dayPeriods.map((period) => {
      const arrangements = orderedDayItems(dailyArrangementRows(), period);
      const independent = timeline?.periods[period] ?? [];
      const periodCount = arrangements.length + independent.length;
      const temporal = isToday ? periodTemporalState(period, currentTimePeriod) : null;
      return { period, arrangements, independent, periodCount, temporal };
    });
    const hasCaptureDraft = Boolean(title);
    const doneDayCount = completedItems.length;
    const activeDayTaskCount = items.filter(
      (item) => item.status !== "completed" && item.status !== "cancelled",
    ).length;
    const independentCount = periodBuckets.reduce((count, bucket) => count + bucket.independent.length, 0);
    const totalDayCount = doneDayCount + activeDayTaskCount + independentCount;
    const suggested =
      content && isToday && !loading && !loadError && !dayHandoff &&
      !activeDayTaskCount && !independentCount
        ? recommendBacklog(content.data, items, day.date, content.zone, 1)[0]?.actionTask
        : undefined;
    const canAutoArrange = items.some(
      (task) =>
        task.executionDate === displayedDate &&
        ["todo", "in_progress", "blocked"].includes(task.status),
    );

    return (
      <div className="today-content focus-measure">
        <header className="page-header">
          <div className="title-wrap">
            <h1 id="today-title" className="page-title">
              {formatDayTitle(displayedDate, day.date)}
            </h1>
            {!loading && !loadError && (
              <span className="ring-meta num">
                {doneDayCount}/{totalDayCount}
              </span>
            )}
          </div>
          {desktopAvailable && (
            <div className="page-header-actions">
              {canAutoArrange && (
                <button
                  type="button"
                  className="chip-btn"
                  title="按时间安排早中晚"
                  disabled={planLocked}
                  onClick={() => void autoArrangeDay(content)}
                >
                  <PraxisIcon name="clock" size={13} />
                  <span>自动排时段</span>
                </button>
              )}
              <button
                type="button"
                className={`chip-btn action-ai${personalAgent?.mode === "next" ? " active" : ""}`}
                disabled={planLocked}
                title="行动助手 · 现在做什么"
                aria-pressed={personalAgent?.mode === "next"}
                onClick={() => {
                  setSelectedId(null);
                  setPersonalAgent((current) =>
                    current?.mode === "next" ? null : { mode: "next" },
                  );
                }}
              >
                <PraxisIcon name="spark" size={13} />
                <span>现在做什么</span>
              </button>
              <TaskActionMenu label="更多日程工具" disabled={planLocked}>
                {(close) => (
                  <>
                    {(["repeat", "trash"] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          close();
                          setPersonalAgent(null);
                          setSelectedId(null);
                          setWorkStartTab(tab);
                          setWorkTabRevision((n) => n + 1);
                        }}
                      >
                        {tab === "repeat" ? "已有重复规则" : "回收站"}
                      </button>
                    ))}
                  </>
                )}
              </TaskActionMenu>
            </div>
          )}
        </header>

        <DateStrip
          date={displayedDate}
          today={day.date}
          onSelect={selectDate}
          disabled={planLocked}
        />

        <div className="capture-wrap">
          <form
            className="capture-bar capture-form"
            onSubmit={(event) => {
              void capture(event);
            }}
            aria-label={`添加 ${displayedDate} 的任务`}
          >
            <span className="capture-plus" aria-hidden="true">
              <PraxisIcon name="plus" size={16} />
            </span>
            <label className="sr-only" htmlFor="task-title">
              任务标题
            </label>
            <input
              ref={inputRef}
              id="task-title"
              value={title}
              onChange={(event) => {
                setTitleForDate(displayedDate, event.target.value);
                setSaveError("");
              }}
              placeholder={`记下一件${displayedDate === day.date ? "今日" : formatDayTitle(displayedDate, day.date)}事，回车即存…`}
              autoComplete="off"
              disabled={saving || planningBusy || !nativeAvailable}
              aria-invalid={Boolean(saveError)}
              aria-describedby={saveError ? "save-error" : undefined}
            />
            <div className="period-mark-wrap" ref={periodPopoverRef}>
              <button
                type="button"
                className="period-mark-btn"
                data-period={effectiveCapturePeriod}
                aria-haspopup="menu"
                aria-expanded={periodPopoverOpen}
                disabled={saving || planningBusy || !nativeAvailable}
                title={`当前排入：${periodTitles[effectiveCapturePeriod]}（点击切换时段）`}
                aria-label={`切换时段：${periodTitles[effectiveCapturePeriod]}`}
                onClick={() => setPeriodPopoverOpen((open) => !open)}
              >
                <PraxisIcon name={periodIconName(effectiveCapturePeriod)} size={16} />
              </button>
              {periodPopoverOpen && (
                <div className="period-popover" role="menu" aria-label="选择时段">
                  {dayPeriods.map((period) => (
                    <button
                      key={period}
                      type="button"
                      role="menuitemradio"
                      aria-checked={effectiveCapturePeriod === period}
                      className={`period-opt${effectiveCapturePeriod === period ? " active" : ""}`}
                      onClick={() => {
                        setCapturePeriodOverride(period);
                        setPeriodPopoverOpen(false);
                        inputRef.current?.focus();
                      }}
                    >
                      <PraxisIcon name={periodIconName(period)} size={15} />
                      <span>{periodTitles[period]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {hasCaptureDraft && (
              <div className="capture-actions is-visible">
                <button
                  type="button"
                  className="capture-clear-btn"
                  title="清空草稿"
                  aria-label="清空草稿"
                  disabled={saving}
                  onClick={() => {
                    setTitleForDate(displayedDate, "");
                    setSaveError("");
                    inputRef.current?.focus();
                  }}
                >
                  <PraxisIcon name="close" size={14} />
                </button>
                {title.trim() && (
                  <button
                    type="submit"
                    className="btn-primary capture-add"
                    disabled={saving || planningBusy || !nativeAvailable}
                  >
                    {saving ? "保存中…" : "添加"}
                  </button>
                )}
              </div>
            )}
          </form>
          {(saving || pendingDate) && (
            <span className="capture-status" role="status">
              {saving ? "保存中…" : "按回车重试"}
            </span>
          )}
        </div>

        {suggested && (
          <DaySuggestion
            task={suggested}
            disabled={planLocked}
            onAdd={() => void acceptSuggestion(suggested, day.timeZone, day.date).catch(() => {
              // acceptSuggestion displays the failure in the daily view.
            })}
            onFocus={() => writePomodoroState(assignPomodoroTask(
              readPomodoroState(), { id: suggested.id, title: suggested.title }, Date.now(),
            ))}
          />
        )}

        {dayHandoff && (
          <NextStepBanner
            handoff={dayHandoff}
            disabled={planLocked}
            onStartPomodoro={(task) => {
              writePomodoroState(
                assignPomodoroTask(
                  readPomodoroState(),
                  { id: task.id, title: task.title },
                  Date.now(),
                ),
              );
              setDayHandoff(null);
            }}
            onScheduleToday={(task) => acceptSuggestion(task, day.timeZone, day.date)}
            onCompleteParent={completeHandoffParent}
            onOpenTask={(task) => {
              setDayHandoff(null);
              setWorkTaskId(task.id);
            }}
            onDismiss={() => setDayHandoff(null)}
          />
        )}
        {saveError && (
          <p className="error" id="save-error" role="alert">
            {feedbackMessage(saveError)}
          </p>
        )}
        <p id="task-sort-help" className="sr-only">
          拖动任务可调整顺序和时段；聚焦拖动按钮后，上下方向键排序，左右方向键切换时段。
        </p>
        {loadError ? (
          <div className="load-error" role="alert">
            <p>{feedbackMessage(loadError)}</p>
            {nativeAvailable && (
              <button
                onClick={() => {
                  void refresh(displayedDate);
                }}
              >
                重新读取
              </button>
            )}
          </div>
        ) : loading ? (
          <p className="loading" role="status">
            正在读取本机任务…
          </p>
        ) : isToday && !activeDayTaskCount && !independentCount && !draggingId ? (
          !suggested && !dayHandoff && !doneDayCount && (
            <p className="day-empty">写下一件今天想做的事，或从杂事和项目中挑一件加入今日。</p>
          )
        ) : (
          <div
            className={`day-periods${isToday ? " is-today-focused" : ""}${draggingId ? " is-dragging-active" : ""}`}
            aria-busy={planningBusy}
          >
            {periodBuckets.map(({ period, arrangements, independent, periodCount, temporal }) => {
              const isCurrentPeriod = temporal === "current";
              const isSecondaryPeriod = isToday && !isCurrentPeriod;
              const isCompactEmpty = isSecondaryPeriod && periodCount === 0 && !draggingId;
              const isCollapsed =
                isSecondaryPeriod &&
                periodCount > 0 &&
                Boolean(collapsedPeriods[period]) &&
                !draggingId;
              return (
                <section
                  key={period}
                  className={`period-group day-period${isCurrentPeriod ? " is-current" : ""}${isSecondaryPeriod ? " is-secondary" : ""}${isCompactEmpty ? " is-empty" : ""}${isCollapsed ? " is-collapsed" : ""}${dropTarget?.period === period && !dropTarget.planId ? " is-drop-target" : ""}`}
                  aria-label={dayPeriodLabels[period]}
                  data-period={period}
                  data-temporal={temporal ?? undefined}
                  onDragOver={(event) => {
                    if (!draggingPlan.current || planLocked) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDropTarget({ period, position: "after" });
                  }}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node | null,
                      )
                    )
                      setDropTarget(null);
                  }}
                  onDrop={(event) => dropTask(event, period)}
                >
                  <div className="period-head list-heading">
                    <span className="period-head-icon">
                      <PraxisIcon
                        name={periodIconName(period)}
                        size={isCurrentPeriod ? 15 : 13}
                      />
                    </span>
                    <h2>
                      {periodTitles[period]}{" "}
                      <span className="num">{periodCount}</span>
                    </h2>
                    {isCurrentPeriod && (
                      <span className="period-whisper is-now">当前时段</span>
                    )}
                    {isSecondaryPeriod && temporal && (
                      <span className="period-temporal-tag">
                        {temporal === "past" ? "已过" : "稍后"}
                      </span>
                    )}
                    {isCompactEmpty && (
                      <button
                        type="button"
                        className="empty-period-inline-btn"
                        disabled={saving || planningBusy || !nativeAvailable}
                        onClick={() => {
                          setCapturePeriodOverride(period);
                          setPeriodPopoverOpen(false);
                          inputRef.current?.focus();
                        }}
                      >
                        <PraxisIcon name="plus" size={12} />
                        <span>安排</span>
                      </button>
                    )}
                    {isSecondaryPeriod && periodCount > 0 && (
                      <button
                        type="button"
                        className={`empty-period-inline-btn period-fold-btn${isCollapsed ? " is-folded" : ""}`}
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedPeriods((prev) => ({
                            ...prev,
                            [period]: !prev[period],
                          }))
                        }
                      >
                        <span>{isCollapsed ? "展开" : "收起"}</span>
                        <PraxisIcon name="chevDown" size={12} />
                      </button>
                    )}
                  </div>
                  {!isCollapsed &&
                    (periodCount > 0 ? (
                      <ul className="task-list">
                        {arrangements.map((row) =>
                          taskRow(
                            row.task,
                            timeline?.reasons.get(row.task.taskId),
                            content?.data.tasks,
                            content?.data.projects,
                          ),
                        )}
                        {independent.map((row) => (
                          <li key={row.task.id} className="timeline-independent">
                            {content!.renderTask(row.task, row.reasons)}
                          </li>
                        ))}
                      </ul>
                    ) : !isCompactEmpty ? (
                      <button
                        type="button"
                        className="empty-period-whisper"
                        disabled={saving || planningBusy || !nativeAvailable}
                        onClick={() => {
                          setCapturePeriodOverride(period);
                          setPeriodPopoverOpen(false);
                          inputRef.current?.focus();
                        }}
                      >
                        <PraxisIcon name="plus" size={14} />
                        <span>
                          {draggingId
                            ? "拖到这里安排"
                            : isCurrentPeriod
                              ? `记下${periodTitles[period]}要做的事`
                              : `留给${periodTitles[period]}的事`}
                        </span>
                      </button>
                    ) : null)}
                </section>
              );
            })}
          </div>
        )}

        {changeError && (
          <div className="day-save-notice" role="status">
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 9v5M10 6h.01" /></svg>
            <span>{changeError}</span>
            {pendingPlan && (
              <button
                disabled={planningBusy}
                onClick={() => {
                  void updatePlanning(pendingPlan);
                }}
              >
                重试
              </button>
            )}
            <button
              disabled={planningBusy}
              onClick={() => {
                if (planningSaving.current) return;
                setPlanningBusy(true);
                void refresh(displayedDate).then((rows) => {
                  if (rows) {
                    setChangeError("");
                    setPendingPlan(null);
                  }
                }).catch(() => setChangeError("暂时无法刷新，请稍后重试。"))
                  .finally(() => setPlanningBusy(false));
              }}
            >
              刷新
            </button>
            {!pendingPlan && (
              <button aria-label="收起提示" onClick={() => setChangeError("")}>
                <PraxisIcon name="close" size={13} />
              </button>
            )}
          </div>
        )}
        {!loading &&
          !loadError &&
          completedItems.length > 0 && (
            <section className="completed-section period-group" aria-label="已完成任务">
              <button
                type="button"
                className="completed-toggle completed-heading"
                aria-expanded={showCompleted}
                onClick={() => setShowCompleted(!showCompleted)}
              >
                <span>
                  已完成{" "}
                  <span className="num">
                    {completedItems.length}
                  </span>
                </span>
                <PraxisIcon name="chevDown" size={13} />
              </button>
              {showCompleted && (
                <ul className="task-list">
                  {completedItems.map((task) => taskRow(task, [], content?.data.tasks, content?.data.projects))}
                </ul>
              )}
            </section>
          )}
      </div>
    );
  }

  const todayBadgeCount =
    displayedDate === day.date && !loading && !loadError
      ? items.filter((t) => t.status !== "completed" && t.status !== "cancelled").length
      : todayCachedCount;

  return (
    <main
      className="workspace reference-workspace todoist-workspace modern-workspace"
      ref={workspaceRef}
    >
      <aside className="sidebar">
        <div className="brand-row">
          <a
            className="brand brand-lockup"
            href="#today"
            aria-label="Praxis 首页"
            onClick={(event) => {
              event.preventDefault();
              selectDate(localDay(day.timeZone).date);
            }}
          >
            <img className="brand-mark" src={praxisMark} alt="" />
            <span className="brand-wordmark">Praxis</span>
          </a>
        </div>
        <nav className="nav-list" aria-label="主导航">
          {desktopAvailable && (
            <button
              type="button"
              className={view === "day" && workStartTab === "today" ? "nav-item active" : "nav-item"}
              aria-current={view === "day" && workStartTab === "today" ? "page" : undefined}
              disabled={projectBusy || planningBusy || inboxBusy}
              onClick={() => selectDate(localDay(day.timeZone).date)}
            >
              <span className="nav-left">
                <PraxisIcon name="sun" size={16} />
                <span>今日</span>
              </span>
              {todayBadgeCount > 0 && (
                <span className="nav-count num">{todayBadgeCount}</span>
              )}
            </button>
          )}
          <button
            type="button"
            className={view === "todos" ? "nav-item active" : "nav-item"}
            aria-current={view === "todos" ? "page" : undefined}
            disabled={projectBusy || planningBusy || inboxBusy || (view === "day" && planLocked)}
            onClick={openTodos}
          >
            <span className="nav-left">
              <PraxisIcon name="inbox" size={16} />
              <span>杂事</span>
            </span>
            {todosActiveCount > 0 && (
              <span className="nav-count num">{todosActiveCount}</span>
            )}
          </button>
        </nav>
        {desktopAvailable && (
          <ProjectNavigation
            dayWorkspace={view === "day" && desktopAvailable ? dayWorkspace : undefined}
            revision={projectRevision}
            disabled={
              projectBusy ||
              planningBusy ||
              inboxBusy ||
              (view === "day" && planLocked)
            }
            selectedId={
              view === "projects" && projectForm !== "new" ? projectId : null
            }
            onSelect={openProject}
            onCreate={() => {
              if (projectBusy || planningBusy || inboxBusy)
                return;
              setPersonalAgent(null);
              beforeProjectForm.current = view;
              setProjectForm("new");
              setProjectNavigation((n) => n + 1);
              setSelectedId(null);
              setView("projects");
            }}
          />
        )}
        {desktopAvailable && (
          <div className="sidebar-bottom sidebar-userbar">
            <AccountButton
              variant="sidebar"
              disabled={
                projectBusy ||
                planningBusy ||
                inboxBusy ||
                (view === "day" && planLocked)
              }
              onClick={openSettings}
            />
            <LanSyncStatus onRefresh={synced} />
          </div>
        )}
      </aside>
      {view === "todos" ? (
        <PersonalTodoHome
          revision={projectRevision}
          onBusyChange={setInboxBusy}
          onOpenProject={openProject}
          focusRevision={captureFocusRevision}
          onChanged={workChanged}
          {...(desktopAvailable
            ? {
                onScheduleToday: (task) =>
                  acceptSuggestion(task, day.timeZone, localDay(day.timeZone).date),
              }
            : {})}
          agentActive={personalAgent?.mode === "next"}
          {...(desktopAvailable
            ? {
                onOpenAgent: () => {
                  setSelectedId(null);
                  setPersonalAgent((current) =>
                    current?.mode === "next" ? null : { mode: "next", independentOnly: true },
                  );
                },
              }
            : {})}
        />
      ) : view === "day" && desktopAvailable ? (
        <ProductivityView
          onSnapshot={setDayWorkspace}
          renderToday={renderDailyView}
          dailyDate={displayedDate}
          dailyRevision={loadedDate.current ? `${projectRevision}|${items
            .map((task) =>
              [task.taskId, task.version, task.status, task.isFocus].join(":"),
            )
            .join("|")}` : undefined}
          externalBusy={
            planningBusy ||
            saving ||
            pendingPlan !== null
          }
          onTabChange={handleTimelineTab}
          onZoneChange={applyWorkspaceZone}
          initialTab={workStartTab}
          initialProjectId={workProjectId}

          tabRevision={workTabRevision}
          onChanged={workChanged}
          onBusyChange={setInboxBusy}
        />
      ) : view === "projects" ? (
        <ProjectsView
          onOpenPersonalAgent={(mode, projectId, initialInput) => {
            setSelectedId(null);
            setPersonalAgent({ mode, projectId, initialInput });
          }}
          onCancelForm={() => {
            setProjectForm(null);
            if (projectForm === "new") setView(beforeProjectForm.current);
          }}
          form={projectForm}
          onFormChange={setProjectForm}
          navigationRevision={projectNavigation}
          onBusyChange={setProjectBusy}
          selectedId={projectId}
          onSelect={setProjectId}
          onProjectsChanged={workChanged}
          onScheduleToday={(task) =>
            acceptSuggestion(task, day.timeZone, localDay(day.timeZone).date)
          }
          onSettings={openSettings}
        />
      ) : (
        <section
          className="today reference-day"
          id="today"
          aria-labelledby="today-title"
        >
          {renderDailyView()}
        </section>
      )}
      {selected &&
        view === "day" &&
        timelineTab === "today" &&
        desktopAvailable && (
          <TaskDetailPanel
            scheduleTimeZone={day.timeZone}
            key={selected.taskId + ":" + editorRevision}
            task={
              editBaseline?.taskId === selected.taskId ? editBaseline : selected
            }
            isFocus={Boolean(selected.isFocus)}
            planBusy={planLocked}
            onToggleFocus={() =>
              savePlan({
                taskId: selected.taskId,
                planId: selected.planId,
                expectedVersion: selected.version ?? 0,
                isFocus: !selected.isFocus,
                focusRank: selected.focusRank ?? 0,
                estimatedMinutes: selected.estimatedMinutes ?? null,
                dayPeriod: selected.dayPeriod ?? "morning",
                dayRank: selected.dayRank ?? 0,
              })
            }
            onReturnFromDay={() => returnFromDay(selected)}
            onSaved={showEdited}
            onPersisted={async () => {
              const rows = await refresh(displayedDate);
              const current = rows?.find(
                (task) => task.taskId === selected.taskId,
              );
              if (current) setEditBaseline(current);
            }}
            onUpdated={async () => {
              const rows = await refresh(displayedDate);
              const current = rows?.find(
                (task) => task.taskId === selected.taskId,
              );
              if (current) {
                setEditBaseline(current);
                setEditorRevision((revision) => revision + 1);
              }
            }}
            onClose={() => setSelectedId(null)}
            onComplete={async () => {
              await changeStatus(selected);
              setEditBaseline(null);
              setEditorRevision((revision) => revision + 1);
            }}
            onProject={openProject}
            onBusyChange={setDetailBusy}
            onDirtyChange={setDetailDirty}
          />
        )}
      {personalAgent && (
        <PersonalAgentPanel
          {...personalAgent}
          allowFocus
          onClose={() => setPersonalAgent(null)}
          onApplied={() => {
            projectsChanged();
            void refresh(displayedDate);
            window.dispatchEvent(new Event("praxis-lan-sync"));
          }}
          onChanged={() => {
            workChanged();
            void refresh(displayedDate);
          }}
          onOpenTask={(id) => {
            setPersonalAgent(null);
            setWorkTaskId(id);
          }}
          onOpenProject={(id) => {
            setPersonalAgent(null);
            setProjectForm(null);
            setProjectNavigation((n) => n + 1);
            setSelectedId(null);
            setWorkTaskId(null);
            setWorkProjectId(null);
            setProjectId(id);
            setView("projects");
          }}
          onStartPomodoro={(task) => {
            writePomodoroState(assignPomodoroTask(readPomodoroState(), task, Date.now()));
            setPersonalAgent(null);
          }}
          onScheduleToday={scheduleTaskForDay}
        />
      )}
      {workTaskId && (
        <ProductivityView
          key={workTaskId}
          editorOnly
          allowFocus={view === "day"}
          initialTaskId={workTaskId}
          onEditorClosed={() => {
            setWorkTaskId(null);
            workChanged();
            window.dispatchEvent(new Event("praxis-task-editor-closed"));
            window.dispatchEvent(new Event("praxis-lan-sync"));
          }}
          onChanged={workChanged}
          onBusyChange={setDetailBusy}
        />
      )}
      <FocusBar />
      {taskMenu &&
        createPortal(
          <div
            className="task-action-popover task-list-menu"
            role="menu"
            style={{ left: taskMenu.x, top: taskMenu.y }}
          >
            {items.find((item) => item.taskId === taskMenu.id)?.status !==
              "completed" && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const menu = taskMenu;
                  setTaskMenu(null);
                  writePomodoroState(
                    assignPomodoroTask(
                      readPomodoroState(),
                      { id: menu.id, title: menu.title },
                      Date.now(),
                    ),
                  );
                }}
              >
                用番茄钟执行
              </button>
            )}
            {items.filter(item => item.taskId === taskMenu.id && item.status !== "completed").map(item =>
              <button key={item.planId} type="button" role="menuitem" disabled={planLocked}
                onClick={() => {setTaskMenu(null); void returnFromDay(item);}}>
                {item.projectId ? "退回项目" : "退回杂事"}
              </button>
            )}
            {items.find((item) => item.taskId === taskMenu.id)?.status !==
              "completed" && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetId = taskMenu.id;
                  setTaskMenu(null);
                  setSelectedId(null);
                  setPersonalAgent({ mode: "task", taskId: targetId });
                }}
              >
                拆成步骤
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const menu = taskMenu;
                setTaskMenu(null);
                void personalTasks
                  .read()
                  .then((current) =>
                    personalTasks.change(current, menu.id, { type: "delete" }),
                  )
                  .then(() => refresh(displayedDate))
                  .catch((error) => setChangeError(message(error)));
              }}
            >
              删除任务
            </button>
          </div>,
          document.body,
        )}
      {accountOpen && (
        <AccountPage
          modal
          onBack={() => setAccountOpen(false)}
          initialSection={settingsSection}
          revision={projectRevision}
          onOpenProject={(id) => {
            setAccountOpen(false);
            openProject(id);
          }}
        />
      )}
    </main>
  );
}
