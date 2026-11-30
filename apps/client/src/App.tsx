import { feedbackMessage } from "./feedback-message";
import "./personal-shell.css";
import "./feedback.css";
import { AccountButton, AccountPage, type SettingsSection } from "./AccountPanel";
import { PersonalAgentPanel } from "./PersonalAgentPanel";
import { PersonalTodoHome } from "./PersonalTodoHome";
import { LanSyncStatus } from "./LanSyncStatus";
import { useLanRefresh } from "./useLanRefresh";
import { ProductivityView, type TodayContent } from "./ProductivityView";
import { dayTimeline, recommendBacklog } from "./day-timeline";
import { DailyHabitTask, readDailyHabits, useDailyHabitTasks } from "./DailyHabitTasks";
import { createDayPlanRequest, DayPlanSaveError, saveDayPlan, type DayPlanIntent, type DayPlanRequest } from "./day-planning";
import { HabitDetailPanel } from "./HabitDetailPanel";
import type { Row as HabitRow } from "./HabitsView";
import { DateStrip } from "./DateStrip";
import { ProjectNavigation } from "./ProjectNavigation";
import { projectStates, taskStates } from "@praxis/application";
import { TaskDetailPanel } from "./TaskDetailPanel";
import { TaskPanelIcon } from "./TaskPanelIcon";
import { TaskCompletionButton } from "./TaskCompletionButton";
import { TaskCompletionTitle } from "./TaskCompletionTitle";
import { animateTaskCompletion } from "./task-completion-motion";
import { PomodoroDock } from "./PomodoroDock";
import { assignPomodoroTask, readPomodoroState, writePomodoroState } from "./pomodoro";
import { personalTasks } from "./personal-task-storage";
import { noteSubtitle } from "./task-note";
import { currentSubtask } from "./current-subtask";
import { computeNextStepHandoff, parentToAutoComplete, type NextStepHandoff } from "./next-step-handoff";
import { NextStepBanner } from "./NextStepBanner";
import { TaskAiInspiration } from "./TaskAiInspiration";
import { ProjectsView } from "./ProjectsView";
import { InboxView } from "./InboxView";
import { MobileCaptureView } from "./MobileCaptureView";
import { planning } from "./PlanningPanel";
import { PlanControls } from "./PlanControls";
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
  type DayArrangementItem,
  taskPeriod,
  type DayPeriod,
  type PlanChange,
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
  const [personalAgent, setPersonalAgent] = useState<{mode:"decompose"|"next";projectId?:string|undefined;initialInput?:string|undefined}|null>(null);
  useEffect(()=>{if(personalAgent)setInboxBusy(true);return()=>{if(personalAgent)setInboxBusy(false);};},[personalAgent]);
  const [workTaskId, setWorkTaskId] = useState<string | null>(null);
  const [workProjectId, setWorkProjectId] = useState<string | null>(null);
  const [workSearchRevision, setWorkSearchRevision] = useState(0);
  const [workStartTab, setWorkStartTab] = useState<"today" | "search" | "trash">("today");
  const [timelineTab, setTimelineTab] = useState("today");
  const [workReviewId, setWorkReviewId] = useState<string | null>(null);
  useEffect(() => {
    const open = (e: Event) => {
      setWorkReviewId((e as CustomEvent<string>).detail);
      setWorkTaskId(null);
      setWorkProjectId(null);
      setView("day");
    };
    window.addEventListener("praxis-work-review", open);
    return () => window.removeEventListener("praxis-work-review", open);
  }, []);
  useEffect(() => {
    const open = (e: Event) => {
      setWorkProjectId(null);
      setWorkReviewId(null);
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
  const [view, setView] = useState<"todos" | "day" | "inbox" | "projects">(
    "day",
  );
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("account");
  useEffect(() => {
    workspaceRef.current?.scrollTo({ top: 0 });
  }, [view, projectId, projectNavigation]);
  const [planningBusy, setPlanningBusy] = useState(false);
  const planningSaving = useRef(false);
  const [acceptingSuggestion, setAcceptingSuggestion] = useState<string | null>(
    null,
  );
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
  const [title, setTitle] = useState("");
  const pendingDate = todayTasks.pendingDateFor(title, day.timeZone);
  const [changingId, setChangingId] = useState<string | null>(null);
  const [changeError, setChangeError] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [showAllRecommendations, setShowAllRecommendations] = useState(false);
  const [dayHandoff, setDayHandoff] = useState<NextStepHandoff | null>(null);
  const [inspireTaskId, setInspireTaskId] = useState<string | null>(null);
  const completedItems = items.filter((item) => item.status === "completed");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const [selectedHabitId, setSelectedHabitId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedHabitId(null);
  }, [view, displayedDate, timelineTab]);
  useEffect(() => {
    if (inboxBusy) setSelectedHabitId(null);
  }, [inboxBusy]);
  const handleTimelineTab = useCallback((tab: string) => {
    setTimelineTab(tab);
    if (tab !== "today") setSelectedId(null);
  }, []);
  const queryVersion = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = items.find((item) => item.taskId === selectedId);
  const [pendingPlan, setPendingPlan] = useState<DayPlanRequest | null>(null);
  const draggingPlan = useRef<string | null>(null);
  const dailyHabits = useDailyHabitTasks(
    displayedDate,
    desktopAvailable && view === "day",
    planningBusy || inboxBusy,
  );
  const completedHabits = dailyHabits.rows.filter(
    (row) => row.entry?.status === "done",
  );
  const visibleCompleted = [
    ...completedItems.map((task) => ({ type: "task" as const, task })),
    ...completedHabits.map((row) => ({ type: "habit" as const, row })),
  ].slice(0, 3);
  const selectedHabit = dailyHabits.rows.find(
    (row) => row.habit.id === selectedHabitId,
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    period: DayPeriod;
    planId?: string;
    position: "before" | "after";
  } | null>(null);
  const planLocked =
    dailyHabits.busy ||
    planningBusy ||
    changingId !== null ||
    saving ||
    inboxBusy ||
    loading ||
    pendingPlan !== null;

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
      setProjectForm(null);
      setProjectNavigation((n) => n + 1);
      setSelectedId(null);
      setWorkTaskId(null);
      setWorkReviewId(null);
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
      setProjectForm(null);
      setWorkTaskId(null);
      setWorkReviewId(null);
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
    setSelectedId(null);setWorkTaskId(null);setWorkProjectId(null);setWorkReviewId(null);setView("todos");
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
        write: (date, changes, habitChanges) => planning.update(date, changes, habitChanges),
        read: async (date) => {
          const [tasks, snapshot] = await Promise.all([listedDay(date), readDailyHabits(date)]);
          return { tasks, habits: snapshot.habits };
        },
      });
      setPendingPlan(null);
      if (result === "changed") setChangeError("任务已更新，已显示最新安排。");
      // A failed read after an acknowledged save must not create another pending write.
      await dailyHabits.refresh().catch(() => {});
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
    const request = createDayPlanRequest(displayedDate, intent, { tasks: items, habits: dailyHabits.rows });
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
      habits: dailyHabits.rows,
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
    task?: DailyTask;
    habit?: HabitRow;
  })[] {
    return [
      ...items
        .filter((task) =>
          ["todo", "in_progress", "blocked"].includes(task.status),
        )
        .map((task) => ({
          key: task.planId,
          dayPeriod: taskPeriod(task),
          dayRank: task.dayRank ?? 0,
          createdAt: task.createdAt,
          task,
        })),
      ...dailyHabits.rows
        .filter((habit) => habit.entry?.status !== "done")
        .map((habit) => ({
          key: `habit:${habit.habit.id}`,
          dayPeriod: habit.placement.dayPeriod,
          dayRank: habit.placement.dayRank,
          createdAt: habit.habit.createdAt,
          habit,
        })),
    ];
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
    setSaving(true);
    setSaveError("");
    try {
      const current = localDay(day.timeZone);
      setDay(current);
      const task = await todayTasks.add(title, current.timeZone, displayedDate);
      const preferredPeriod = defaultPeriodForDate(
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
          { tasks: snapshot, habits: [] },
        );
        if (moveRequest && moveRequest.changes.length) {
          await saveDayPlan(moveRequest, {
            write: (date, changes, habitChanges) =>
              planning.update(date, changes, habitChanges),
            read: async (date) => ({
              tasks: await todayTasks.list(date),
              habits: [],
            }),
          }).catch(() => undefined);
        }
      }
      setTitle("");
      // A refresh failure must not imply that the successful save failed.
      setRecoveryDate(
        task.executionDate !== current.date ? task.executionDate : null,
      );
      await refresh(task.executionDate);
      inputRef.current?.focus();
    } catch (error) {
      const pending = todayTasks.pendingDateFor(title, day.timeZone);
      if (pending) setRecoveryDate(pending);
      setSaveError(message(error));
    } finally {
      setSaving(false);
    }
  }

  async function acceptSuggestion(task: WorkTask, zone: string) {
    if (planLocked || suggestionSaving.current) return;
    suggestionSaving.current = true;
    setPlanningBusy(true);
    setAcceptingSuggestion(task.id);
    setChangeError("");
    try {
      await planning.acceptSuggestion(
        {
          taskId: task.id,
          title: task.title,
          version: task.version,
          createdAt: task.createdAt,
        },
        displayedDate,
        zone,
      );
      const preferredPeriod =
        task.plan?.kind === "instant" && timeDay(task.plan, zone) === displayedDate
          ? defaultPeriodForDate(
              displayedDate,
              day.date,
              new Date(task.plan.atUtc),
              zone,
            )
          : defaultPeriodForDate(
              displayedDate,
              day.date,
              new Date(),
              zone,
              task.title,
            );
      if (preferredPeriod !== "morning") {
        const snapshot = await todayTasks.list(displayedDate);
        const accepted = snapshot.find((item) => item.taskId === task.id);
        if (accepted && preferredPeriod !== taskPeriod(accepted)) {
          const moveRequest = createDayPlanRequest(
            displayedDate,
            { type: "move", key: accepted.planId, period: preferredPeriod, position: "after" },
            { tasks: snapshot, habits: [] },
          );
          if (moveRequest && moveRequest.changes.length) {
            await saveDayPlan(moveRequest, {
              write: (date, changes, habitChanges) =>
                planning.update(date, changes, habitChanges),
              read: async (date) => ({
                tasks: await todayTasks.list(date),
                habits: [],
              }),
            }).catch(() => undefined);
          }
        }
      }
      await refresh(displayedDate);
      workChanged();
    } catch (error) {
      setChangeError(message(error));
    } finally {
      suggestionSaving.current = false;
      setAcceptingSuggestion(null);
      setPlanningBusy(false);
    }
  }

  async function scheduleTaskForDay(taskId: string) {
    const current = await personalTasks.read();
    const task = current.query.task(taskId);
    if (!task) throw Error("任务已变化，请重新读取。");
    await acceptSuggestion(task, current.query.timeZone);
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
            displayedDate,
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
    setSelectedId(null);
    setWorkTaskId(null);
    setWorkProjectId(null);
    setWorkReviewId(null);
    setWorkStartTab("today");
    setWorkSearchRevision((n) => n + 1);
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
  function dragClass(key: string) {
    return `${draggingId === key ? " is-dragging" : ""}${dropTarget?.planId === key ? " drop-" + dropTarget.position : ""}`;
  }
  function habitTaskRow(row: HabitRow) {
    const key = `habit:${row.habit.id}`;
    return (
      <DailyHabitTask
        key={key}
        row={row}
        disabled={planLocked || dailyHabits.future}
        selected={selectedHabitId === row.habit.id}
        detailsDisabled={planningBusy || inboxBusy}
        onDetails={() => {
          setSelectedId(null);
          setSelectedHabitId(
            selectedHabitId === row.habit.id ? null : row.habit.id,
          );
        }}
        dragProps={rowDragProps(key)}
        dragClass={dragClass(key)}
        onMoveKeyDown={(event) => moveWithKeyboard(event, key)}
        onToggle={() => {
          void dailyHabits.toggle(row);
        }}
      />
    );
  }
  function taskRow(item: DailyTask, reasons: string[] = [], allTasks: WorkTask[] = []) {
    const subtitle = noteSubtitle(item.notes ?? "").trim();
    const objective =
      item.status === "completed" || !allTasks.length
        ? null
        : currentSubtask(allTasks, item.taskId);
    const canArrange =
      desktopAvailable &&
      ["todo", "in_progress", "blocked"].includes(item.status);
    const targeted = dropTarget?.planId === item.planId;
    return (
      <li
        key={item.planId}
        data-plan-id={item.planId}
        data-completion-row=""
        className={`task-item${item.status === "completed" ? " completed" : ""}${draggingId === item.planId ? " is-dragging" : ""}${targeted ? " drop-" + dropTarget.position : ""}`}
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
            className="task-drag-handle"
            disabled={planLocked}
            aria-label={`拖动排序：${item.title}`}
            aria-describedby="task-sort-help"
            title="拖动排序；方向键调整顺序与时段"
            onKeyDown={(event) => moveWithKeyboard(event, item.planId)}
          >
            <svg viewBox="0 0 16 20" aria-hidden="true">
              <path d="M5 4h.01M11 4h.01M5 10h.01M11 10h.01M5 16h.01M11 16h.01" />
            </svg>
          </button>
        )}
        {desktopAvailable && (
          <TaskCompletionButton
            completed={item.status === "completed"}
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
            setSelectedHabitId(null);
            setEditBaseline(item);
            setSelectedId(selectedId === item.taskId ? null : item.taskId);
          }}
          aria-expanded={selectedId === item.taskId}
        >
          {!desktopAvailable && (
            <span className="task-circle" aria-hidden="true" />
          )}
          <span className="task-text">
            <span className="task-title">
              {item.important && (
                <span className="task-important" aria-label="重要任务">
                  重要
                </span>
              )}
              <TaskCompletionTitle taskId={item.taskId}>{item.title}</TaskCompletionTitle>
              {objective && (
                <span className="task-next-subtask" title={objective.title}>
                  当前 · {objective.title}
                </span>
              )}
            </span>
            {subtitle && <span className="task-card-note">{subtitle}</span>}
            <span className="task-meta">
              {reasons
                .filter((reason) => reason !== "当日安排")
                .map((reason) => (
                  <span className="timeline-reason" key={reason}>
                    {reason}
                  </span>
                ))}
              {item.status !== "todo" && item.status !== "completed" && (
                <>
                  {taskStates[item.status]}
                  {item.statusReason ? "：" + item.statusReason : ""} ·{" "}
                </>
              )}
              {item.projectStatus && item.projectStatus !== "active" && (
                <>项目{projectStates[item.projectStatus]} · </>
              )}
              {item.executionDate !== displayedDate && (
                <>安排于 {item.executionDate}</>
              )}
            </span>
          </span>
          <span className="task-arrow" aria-hidden="true">
            ↗
          </span>
        </button>
        {desktopAvailable && item.status !== "completed" && (
          <PlanControls
            key={item.planId + ":" + item.version}
            task={item}
            busy={planLocked}
            onChange={savePlan}
          />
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
    const recommendations = content
      ? recommendBacklog(
          content.data,
          items,
          displayedDate,
          content.zone,
          30,
        )
      : [];
    const projectNames = new Map(
      (content?.data.projects ?? []).map((p) => [p.id, p.name]),
    );
    return (
      <div className="today-content">
        <header className={content ? "sr-only" : "day-toolbar"}>
          <h1 id="today-title" className="sr-only">
            {recoveryDate ? "日程安排" : "今日"}
          </h1>
          {!content && (
            <DateStrip
              date={displayedDate}
              today={day.date}
              onSelect={selectDate}
              disabled={planLocked}
            />
          )}
        </header>
        <form
          className="capture-form"
          onSubmit={(event) => {
            void capture(event);
          }}
          aria-label={`添加 ${displayedDate} 的任务`}
        >
          <label className="sr-only" htmlFor="task-title">
            任务标题
          </label>
          <input
            ref={inputRef}
            id="task-title"
            value={title}
            onChange={(event) => {
              setTitle(event.target.value);
              setSaveError("");
            }}
            placeholder={`添加${displayedDate === day.date ? "今日" : displayedDate}任务`}
            autoComplete="off"
            disabled={
              saving ||
              planningBusy ||
              inboxBusy ||
              !nativeAvailable
            }
            aria-invalid={Boolean(saveError)}
            aria-describedby={saveError ? "save-error" : undefined}
          />
          {(saving || pendingDate) && (
            <span className="capture-status" role="status">
              {saving ? "保存中…" : "按回车重试"}
            </span>
          )}
        </form>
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
            onScheduleToday={(task) => acceptSuggestion(task, day.timeZone)}
            onCompleteParent={completeHandoffParent}
            onOpenTask={(task) => {
              setDayHandoff(null);
              setWorkTaskId(task.id);
            }}
            onDismiss={() => setDayHandoff(null)}
          />
        )}
        {!loading && recommendations.length > 0 && (
          <section
            className="timeline-attention today-recommendations"
            aria-label="建议任务"
          >
            <div className="today-recommendations-head">
              <h2>
                建议任务 <span>{recommendations.length}</span>
              </h2>
              <div className="today-recommendations-actions">
                <button
                  type="button"
                  className="ai-planner-launch"
                  disabled={planLocked}
                  onClick={() => setPersonalAgent({ mode: "next" })}
                >
                  ✦ 接下来做什么
                </button>
              </div>
            </div>
            <ul className="task-suggestions">
              {(showAllRecommendations ? recommendations : recommendations.slice(0, 5)).map((row) => {
                const projectName = row.task.projectId ? projectNames.get(row.task.projectId) : "杂事";
                const attention = row.reasons.find((reason) => ["已逾期", "今日截止", "即将截止", "进行中", "到期跟进", "P1"].includes(reason));
                const keptDate = timeDay(row.actionTask.deadline, content!.zone) ?? timeDay(row.task.deadline, content!.zone) ?? timeDay(row.task.plan, content!.zone);
                const hasLeaf = row.actionTask.id !== row.task.id;
                return (
                <li key={row.task.id} data-task-id={row.task.id}>
                  <span className="task-suggestion-title" title={hasLeaf ? `${row.task.title} → ${row.actionTask.title}` : row.task.title}>
                    {row.task.title}
                    {hasLeaf && (
                      <span className="task-next-subtask">当前 · {row.actionTask.title}</span>
                    )}
                    {projectName && projectName.trim() !== row.task.title.trim() && (
                      <small> · {projectName}</small>
                    )}
                  </span>
                  <span className="task-suggestion-date" title="沿用原日期">
                    {keptDate ?? "没有日期"}
                  </span>
                  {attention && <span className="task-suggestion-reason">{attention}</span>}
                  <button
                    type="button"
                    className="accept-suggestion"
                    disabled={planLocked || !desktopAvailable}
                    aria-label={`加入${displayedDate === day.date ? "今日" : displayedDate}：${hasLeaf ? row.actionTask.title : row.task.title}`}
                    onClick={() =>
                      void acceptSuggestion(row.actionTask, content!.zone)
                    }
                  >
                    {acceptingSuggestion === row.actionTask.id
                      ? "加入中…"
                      : displayedDate === day.date
                        ? "加入今日"
                        : "加入当天"}
                  </button>
                </li>
                );
              })}
            </ul>
            {recommendations.length > 5 && (
              <button
                type="button"
                className="today-recommendations-more"
                onClick={() => setShowAllRecommendations((v) => !v)}
              >
                {showAllRecommendations
                  ? "收起建议"
                  : `展开其余 ${recommendations.length - 5} 项`}
              </button>
            )}
          </section>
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
        ) : (
          <>
            <div className="day-periods-bar">
              <span className="day-periods-now">
                {displayedDate === day.date
                  ? `当前时段 · ${periodTitles[periodForTime(new Date(), day.timeZone)]}`
                  : `${displayedDate} · 早中晚安排`}
              </span>
              <button
                type="button"
                className="day-auto-arrange"
                disabled={
                  planLocked ||
                  !items.some(
                    (task) =>
                      task.executionDate === displayedDate &&
                      ["todo", "in_progress", "blocked"].includes(task.status),
                  )
                }
                onClick={() => void autoArrangeDay(content)}
              >
                ⏱ 按时间安排早中晚
              </button>
            </div>
            <div className="day-periods" aria-busy={planningBusy}>
            {dayPeriods.map((period) => {
              const arrangements = orderedDayItems(
                dailyArrangementRows(),
                period,
              );
              const independent = timeline?.periods[period] ?? [];
              return (
                <section
                  key={period}
                  className={`day-period${dropTarget?.period === period && !dropTarget.planId ? " is-drop-target" : ""}`}
                  aria-label={dayPeriodLabels[period]}
                  data-period={period}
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
                  <div className="list-heading">
                    <h2>
                      {periodTitles[period]}{" "}
                      <span>{arrangements.length + independent.length}</span>
                    </h2>
                  </div>
                  <ul className="task-list">
                    {arrangements.map((row) =>
                      row.task
                        ? taskRow(
                            row.task,
                            timeline?.reasons.get(row.task.taskId),
                            content?.data.tasks,
                          )
                        : habitTaskRow(row.habit!),
                    )}
                    {independent.map((row) => (
                      <li key={row.task.id} className="timeline-independent">
                        {content!.renderTask(row.task, row.reasons)}
                      </li>
                    ))}
                  </ul>
                  {arrangements.length + independent.length === 0 && (
                    <p className="period-empty">
                      {draggingId ? "拖到这里安排" : "此时段暂无任务"}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
          </>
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
                void Promise.all([
                  refresh(displayedDate),
                  dailyHabits.refresh(),
                ]).then(([rows]) => {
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
            {!pendingPlan && <button aria-label="收起提示" onClick={() => setChangeError("")}>×</button>}
          </div>
        )}
        {dailyHabits.error && (
          <p className="error" role="alert">
            {feedbackMessage(dailyHabits.error)}
          </p>
        )}
        {!loading &&
          !loadError &&
          completedItems.length + completedHabits.length > 0 && (
            <section className="completed-section" aria-label="已完成任务">
              <button
                className="completed-heading"
                aria-expanded={showCompleted}
                onClick={() => setShowCompleted(!showCompleted)}
              >
                {showCompleted ? "⌄" : "›"} 已完成 ·{" "}
                {completedItems.length + completedHabits.length}
              </button>
              {showCompleted && (
                <ul className="task-list">
                  {visibleCompleted.map((item) =>
                    item.type === "task" ? (
                      taskRow(item.task)
                    ) : (
                      <DailyHabitTask
                        key={item.row.habit.id}
                        row={item.row}
                        disabled={planLocked || dailyHabits.future}
                        selected={selectedHabitId === item.row.habit.id}
                        detailsDisabled={planningBusy || inboxBusy}
                        onDetails={() => {
                          setSelectedId(null);
                          setSelectedHabitId(
                            selectedHabitId === item.row.habit.id
                              ? null
                              : item.row.habit.id,
                          );
                        }}
                        onToggle={() => {
                          void dailyHabits.toggle(item.row);
                        }}
                      />
                    ),
                  )}
                </ul>
              )}
            </section>
          )}
      </div>
    );
  }

  return (
    <main
      className="workspace reference-workspace todoist-workspace modern-workspace"
      ref={workspaceRef}
    >
      <aside className="sidebar">
        <a className="brand" href="#today" aria-label="Praxis 首页" onClick={event=>{event.preventDefault();selectDate(localDay(day.timeZone).date);}}>
          <span className="brand-mark">P</span>Praxis
          <span className="brand-dot">.</span>
        </a>
        <nav aria-label="主导航">
          {desktopAvailable && <button type="button" className={view==="day" ? "nav-item active" : "nav-item"} aria-current={view==="day" ? "page" : undefined} disabled={projectBusy || planningBusy || inboxBusy} onClick={()=>selectDate(localDay(day.timeZone).date)}><TaskPanelIcon name="sun" />今日</button>}
          <button type="button" className={view==="todos" ? "nav-item active" : "nav-item"} aria-current={view==="todos" ? "page" : undefined} disabled={projectBusy || planningBusy || inboxBusy || (view==="day" && planLocked)} onClick={openTodos}><TaskPanelIcon name="check" />杂事</button>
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
            overviewSelected={
              view === "projects" && projectId === null && projectForm === null
            }
            onSelect={openProject}
            onList={() => openProject(null)}
            onCreate={() => {
              if (projectBusy || planningBusy || inboxBusy)
                return;
              setProjectForm("new");
              setProjectNavigation((n) => n + 1);
              setSelectedId(null);
              setView("projects");
            }}
          />
        )}
        {desktopAvailable && (
          <div className="sidebar-bottom sidebar-userbar">
            <AccountButton disabled={projectBusy || planningBusy || inboxBusy || (view === "day" && planLocked)} onClick={() => { setSettingsSection("account"); setAccountOpen(true); }} />
            <LanSyncStatus onRefresh={synced} />
            <button
              type="button"
              className="sidebar-more"
              aria-label="设置"
              title="设置"
              disabled={projectBusy || planningBusy || inboxBusy}
              onClick={openSettings}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
              </svg>
            </button>
          </div>
        )}
      </aside>
      {view === "todos" ? (
        <PersonalTodoHome revision={projectRevision} externalBusy={personalAgent!==null} onBusyChange={setInboxBusy} onOpenProject={openProject} focusRevision={captureFocusRevision} onChanged={projectsChanged} />
      ) : view === "day" && desktopAvailable ? (
        <ProductivityView
          onSnapshot={setDayWorkspace}
          renderToday={renderDailyView}
          dailyNavigation={
            <DateStrip
              date={displayedDate}
              today={day.date}
              onSelect={selectDate}
              disabled={planLocked}
            />
          }
          dailyDate={displayedDate}
          dailyRevision={loadedDate.current ? items
            .map((task) =>
              [task.taskId, task.version, task.status, task.isFocus].join(":"),
            )
            .join("|") : undefined}
          externalBusy={
            planningBusy ||
            saving ||
            pendingPlan !== null
          }
          onTabChange={handleTimelineTab}
          onZoneChange={applyWorkspaceZone}
          initialTab={workStartTab}
          initialProjectId={workProjectId}
          initialReviewId={workReviewId}
          searchRevision={workSearchRevision}
          onChanged={workChanged}
          onBusyChange={setInboxBusy}
        />
      ) : view === "projects" ? (
        <ProjectsView
          onOpenPersonalAgent={(mode,projectId,initialInput)=>setPersonalAgent({mode,projectId,initialInput})}
          form={projectForm}
          onFormChange={setProjectForm}
          navigationRevision={projectNavigation}
          onBusyChange={setProjectBusy}
          selectedId={projectId}
          onSelect={setProjectId}
          onProjectsChanged={projectsChanged}
          onSettings={openSettings}
        />
      ) : view === "inbox" && !desktopAvailable ? (
        <MobileCaptureView onBusyChange={setInboxBusy} />
      ) : view === "inbox" ? (
        <InboxView
          revision={projectRevision}
          focusRevision={captureFocusRevision}
          onBusyChange={setInboxBusy}
          onScheduled={(date) => {
            setSelectedId(null);
            setView("day");
            setRecoveryDate(date === localDay(day.timeZone).date ? null : date);
            void refresh(date);
          }}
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
      {selectedHabit &&
        view === "day" &&
        timelineTab === "today" &&
        desktopAvailable && (
          <HabitDetailPanel
            row={selectedHabit}
            date={displayedDate}
            onClose={() => setSelectedHabitId(null)}
          />
        )}
      {personalAgent && <PersonalAgentPanel {...personalAgent} onClose={()=>setPersonalAgent(null)} onApplied={()=>{projectsChanged();void refresh(displayedDate);window.dispatchEvent(new Event("praxis-lan-sync"));}} onOpenTask={id=>{setPersonalAgent(null);setWorkTaskId(id);}} onOpenProject={id=>{setPersonalAgent(null);setProjectForm(null);setProjectNavigation(n=>n+1);setSelectedId(null);setWorkTaskId(null);setWorkReviewId(null);setWorkProjectId(null);setProjectId(id);setView("projects");}} onStartPomodoro={task=>{writePomodoroState(assignPomodoroTask(readPomodoroState(),task,Date.now()));}} onScheduleToday={scheduleTaskForDay} />}
      {workTaskId && (
        <ProductivityView
          key={workTaskId}
          editorOnly
          initialTaskId={workTaskId}
          onEditorClosed={() => {
            setWorkTaskId(null);
            projectsChanged();
            window.dispatchEvent(new Event("praxis-task-editor-closed"));
            window.dispatchEvent(new Event("praxis-lan-sync"));
          }}
          onChanged={workChanged}
          onBusyChange={setDetailBusy}
        />
      )}
      {inspireTaskId && (
        <TaskAiInspiration
          taskId={inspireTaskId}
          onClose={() => setInspireTaskId(null)}
          onChanged={() => {
            workChanged();
            void refresh(displayedDate);
          }}
        />
      )}
      <PomodoroDock />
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
            {items.find((item) => item.taskId === taskMenu.id)?.status !==
              "completed" && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetId = taskMenu.id;
                  setTaskMenu(null);
                  setInspireTaskId(targetId);
                }}
              >
                ✦ 帮我起个头 / 拆子任务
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
import "./personal-shell.css";
