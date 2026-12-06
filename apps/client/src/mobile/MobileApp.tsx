import { feedbackMessage } from "../feedback-message";
import "../personal-shell.css";
import "../feedback.css";
import { AccountPage } from "../AccountPanel";
import { PersonalProjectForm } from "../PersonalProjectForm";
import { PersonalAgentPanel } from "../PersonalAgentPanel";
import { TaskDeadlinePicker } from "../DatePicker";
import {
  PersonalProjectList,
  PersonalProjectProgress,
} from "../PersonalProjectList";
import { mobileProjectSave } from "../personal-project-storage";
import { LanSyncPanel } from "./LanSyncPanel";
import { useLanRefresh } from "../useLanRefresh";
import {
  assignPomodoroTask,
  formatPomodoroClock,
  pausePomodoro,
  pomodoroChanged,
  pomodoroRemainingMs,
  readPomodoroState,
  writePomodoroState,
  type PomodoroState,
} from "../pomodoro";
import { TaskCompletionButton } from "../TaskCompletionButton";
import { NextStepBanner } from "../NextStepBanner";
import {
  computeNextStepHandoff,
  parentToAutoComplete,
  type NextStepHandoff,
} from "../next-step-handoff";
import { recommendBacklog } from "../day-timeline";
import { currentSubtask } from "../current-subtask";
import { noteSubtitle } from "../task-note";
import { useImeSubmit } from "../useImeSubmit";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  WorkspaceEntity,
  WorkspaceSnapshot,
  WorkspaceCommand,
} from "@praxis/storage-mobile";
import {
  WorkspaceRejectedError,
  mobilePersonalTaskFields,
  mobilePersonalWork,
} from "@praxis/storage-mobile";
import {
  autoArrangeDayItems,
  calendarDate,
  dayPeriods,
  dayPeriodLabels,
  defaultPeriodForDate,
  periodForTime,
  periodTemporalState,
  personalTaskQuery,
  personalDeadlineDay,
  timeLabel,
  type DayPeriod,
} from "@praxis/application";
import { App as NativeApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { mobileStorage } from "../mobile-storage";
import { Extras, type ExtraSection } from "./Extras";
import { FocusView } from "./FocusView";
import { MobileDrawer } from "./MobileDrawer";
import { MonthCalendar } from "./MonthCalendar";
import { MobileNavIcon, type MobileIconName } from "./MobileNavIcon";
import {
  mobileInitialTaskDraftData,
  mobileProjectTasks,
  mobileScheduledForDate,
  mobileScheduleTaskPatch,
  mobileTaskDayPeriod,
  mobileTodoTasks,
  mobileUnscheduleTaskPatch,
} from "./mobile-day-model";
import { MobileTaskActionSheet, MobileTaskSheet } from "./MobileTaskSheet";
import "./mobile.css";
import "./mobile-polish.css";

const labels: Record<string, string> = {
  tasks: "今日",
  todos: "杂事",
  calendar: "日历",
  projects: "项目",
  stats: "复盘",
  settings: "我的",
  repeat: "重复任务",
  records: "记录",
  review: "回顾",
  trash: "回收站",
  focus: "专注",
  templates: "策略与决策",
};

const periodTitles: Record<DayPeriod, string> = {
  morning: "早上",
  afternoon: "中午",
  evening: "晚上",
};

const periodIcons: Record<DayPeriod, MobileIconName> = {
  morning: "dawn",
  afternoon: "sun",
  evening: "moon",
};

const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];

const text = (e: WorkspaceEntity, key: string) => String(e.data[key] ?? "");

function day(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function shifted(date: string, n: number) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return day(d);
}

export function MobileApp() {
  const [accountOpen, setAccountOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>({
    entities: [],
    pendingOperations: 0,
  });
  const [section, setSection] = useState("tasks"),
    [date, setDate] = useState(day()),
    [menu, setMenu] = useState(false),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [childBusy, setChildBusy] = useState(false);
  const [editing, setEditing] = useState<WorkspaceEntity | null>(null),
    [actionTask, setActionTask] = useState<WorkspaceEntity | null>(null),
    [projectFilter, setProjectFilter] = useState("");
  const [basicProject, setBasicProject] = useState(false);
  const [captureTitle, setCaptureTitle] = useState("");
  const [captureDeadline, setCaptureDeadline] = useState("");
  const [capturePeriod, setCapturePeriod] = useState<DayPeriod | null>(null);
  const [periodPopoverOpen, setPeriodPopoverOpen] = useState(false);
  const [todosCaptureTitle, setTodosCaptureTitle] = useState("");
  const [todosCaptureExpanded, setTodosCaptureExpanded] = useState(false);
  const [todosCaptureDeadline, setTodosCaptureDeadline] = useState("");
  const [todosCaptureNotes, setTodosCaptureNotes] = useState("");
  const [todosCaptureProjectId, setTodosCaptureProjectId] = useState("");
  const [todosCaptureJoinToday, setTodosCaptureJoinToday] = useState(false);
  const [projectCaptureTitle, setProjectCaptureTitle] = useState("");
  const [projectCaptureExpanded, setProjectCaptureExpanded] = useState(false);
  const [projectCaptureJoinToday, setProjectCaptureJoinToday] = useState(false);
  const [projectCaptureDeadline, setProjectCaptureDeadline] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [collapsedPeriods, setCollapsedPeriods] = useState<
    Partial<Record<DayPeriod, boolean>>
  >({});
  const [periodClock, setPeriodClock] = useState(() => Date.now());
  const [showTodosCompleted, setShowTodosCompleted] = useState(false);
  const [showProjectCompleted, setShowProjectCompleted] = useState(false);
  const [dayHandoff, setDayHandoff] = useState<NextStepHandoff | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [personalAgent, setPersonalAgent] = useState<{
    mode: "decompose" | "next" | "task";
    projectId?: string | undefined;
    taskId?: string | undefined;
    initialInput?: string | undefined;
  } | null>(null);
  const [agentTask, setAgentTask] = useState<string | null>(null);
  const [pomodoroState, setPomodoroState] = useState<PomodoroState>(() =>
    readPomodoroState(),
  );
  const [pomodoroNow, setPomodoroNow] = useState(() => Date.now());
  const ime = useImeSubmit();
  const periodWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<PomodoroState>).detail;
      setPomodoroState(detail ?? readPomodoroState());
      setPomodoroNow(Date.now());
    };
    window.addEventListener(pomodoroChanged, sync);
    return () => window.removeEventListener(pomodoroChanged, sync);
  }, []);

  useEffect(() => {
    if (section === "focus" || pomodoroState.phase.kind !== "running") return;
    const id = window.setInterval(() => {
      setPomodoroNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [section, pomodoroState.phase.kind]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPeriodClock(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!periodPopoverOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!periodWrapRef.current?.contains(event.target as Node)) {
        setPeriodPopoverOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPeriodPopoverOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [periodPopoverOpen]);

  useEffect(() => {
    if (!personalAgent && agentTask) {
      setAgentTask(null);
      void openTodoTask(agentTask);
    }
  }, [personalAgent, agentTask]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setProjectCaptureTitle("");
    setProjectCaptureExpanded(false);
    setProjectCaptureJoinToday(false);
    setProjectCaptureDeadline("");
  }, [section, projectFilter]);

  useEffect(() => {
    setDayHandoff(null);
  }, [date, section]);

  const saving = useRef(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [syncSlot, setSyncSlot] = useState<HTMLDivElement | null>(null);
  const pending = useRef<WorkspaceCommand | null>(null);
  const initializedDate = useRef(false),
    lastToday = useRef("");
  const refreshSequence = useRef(0);
  const [organizing, setOrganizing] = useState<"plan" | "section" | null>(null);

  const entities = snapshot.entities.filter((e) => !e.deleted),
    tasks = entities.filter((e) => e.kind === "task"),
    projects = entities.filter((e) => e.kind === "project");
  const timeZone = String(
    entities.find((e) => e.kind === "settings")?.data.timeZone ??
      Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const today = calendarDate(new Date(), timeZone);
  const personalWork = (() => {
    try {
      return mobilePersonalWork(snapshot, timeZone);
    } catch {
      return null;
    }
  })();
  const personal = (() => {
    try {
      return personalWork ? personalTaskQuery(personalWork) : null;
    } catch {
      return null;
    }
  })();

  const draftActive = useRef(false);
  draftActive.current = !!(
    personalAgent ||
    editing ||
    actionTask ||
    childBusy ||
    organizing ||
    saving.current ||
    pending.current
  );

  useEffect(() => {
    const open = () => {
      if (!draftActive.current) setAccountOpen(true);
    };
    window.addEventListener("praxis-open-account", open);
    return () => window.removeEventListener("praxis-open-account", open);
  }, []);

  async function refresh(background = false, reportFailure = false) {
    const deferForDraft = () => {
      if (!background || !draftActive.current) return false;
      window.dispatchEvent(new Event("praxis-lan-sync"));
      return true;
    };
    if (deferForDraft()) return;
    const sequence = ++refreshSequence.current;
    try {
      const next = await mobileStorage.workspaceSnapshot();
      if (sequence !== refreshSequence.current || deferForDraft()) return;
      const zone = String(
        next.entities.find((e) => e.kind === "settings" && !e.deleted)?.data
          .timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      );
      const nextToday = calendarDate(new Date(), zone);
      const firstDate = !initializedDate.current,
        previousToday = lastToday.current;
      setDate((current) =>
        firstDate || current === previousToday ? nextToday : current,
      );
      initializedDate.current = true;
      lastToday.current = nextToday;
      setSnapshot(next);
      setError("");
    } catch (e) {
      if (sequence === refreshSequence.current)
        setError(e instanceof Error ? e.message : "本机数据读取失败");
      if (reportFailure) throw e;
    } finally {
      if (sequence === refreshSequence.current) setLoading(false);
    }
  }

  useLanRefresh(
    () => mobileStorage.workspaceSnapshot(),
    setSnapshot,
    draftActive.current,
    snapshot.workspaceId,
  );

  useEffect(() => {
    void refresh();
    const f = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);

  const backHandler = useRef(() => {});
  backHandler.current = () => {
    if (accountOpen) {
      window.dispatchEvent(new Event("praxis-account-back"));
      return;
    }
    if (saving.current || pending.current) {
      setError("保存尚未确认，请先重试保存。");
      return;
    }
    if (actionTask) {
      setActionTask(null);
      return;
    }
    const dialog = document.querySelector<HTMLDialogElement>(
      ".pm-dialog[open], .ai-planner-dialog[open], .personal-project-modal[open], .personal-agent-dialog[open]",
    );
    if (dialog) {
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
      return;
    }
    if (childBusy) {
      setError("请先保存或取消当前编辑，再返回。");
      return;
    }
    if (menu) {
      setMenu(false);
      return;
    }
    if (projectFilter) {
      setProjectFilter("");
      return;
    }
    if (section !== "tasks") {
      setSection("tasks");
      return;
    }
    void NativeApp.minimizeApp();
  };

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const back = NativeApp.addListener("backButton", () =>
      backHandler.current(),
    );
    const active = NativeApp.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void refresh();
    });
    return () => {
      void back.then((handle) => handle.remove());
      void active.then((handle) => handle.remove());
    };
  }, []);

  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => {
      if (editing || childBusy || organizing || pending.current) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", f);
    return () => window.removeEventListener("beforeunload", f);
  }, [editing, childBusy, organizing]);

  function canNavigate() {
    if (
      personalAgent ||
      saving.current ||
      editing ||
      actionTask ||
      childBusy ||
      organizing ||
      pending.current
    ) {
      setError("请先保存或取消当前编辑，再切换页面。");
      return false;
    }
    return true;
  }

  function chooseDate(next: string) {
    if (canNavigate()) setDate(next);
  }

  function navigate(next: string) {
    if (!canNavigate()) return;
    setSection(next);
    setMenu(false);
    setProjectFilter("");
  }

  async function openTodoTask(taskId: string) {
    if (!canNavigate()) return;
    saving.current = true;
    setBusy(true);
    setError("");
    ++refreshSequence.current;
    try {
      const next = await mobileStorage.workspaceSnapshot();
      const entity = next.entities.find(
        (e) => e.kind === "task" && !e.deleted && e.id === taskId,
      );
      setSnapshot(next);
      if (!entity) throw Error("任务已变化，请刷新后再打开。");
      setEditing(entity);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "无法打开任务，请重试。",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function save(
    entity: WorkspaceEntity,
    data: Record<string, unknown>,
    deleted = false,
    options?: { keepEditing?: boolean },
  ): Promise<boolean> {
    if (saving.current) return false;
    saving.current = true;
    setError("");
    setBusy(true);
    try {
      if (entity.kind === "task")
        data = mobilePersonalTaskFields(entity.data, data);
      const command: WorkspaceCommand = {
        operationId: crypto.randomUUID(),
        occurredAt: new Date().toISOString(),
        changes: [
          {
            id: entity.id,
            kind: entity.kind,
            expectedVersion: entity.version || null,
            data:
              entity.kind === "task" && entity.data.recurrenceId
                ? { ...data, manualModified: true }
                : data,
            deleted,
          },
        ],
      };
      const add = (target: WorkspaceEntity, patch: Record<string, unknown>) => {
        const existing = command.changes.find(
          (change) => change.id === target.id,
        );
        if (existing) {
          existing.data = { ...existing.data, ...patch };
          return;
        }
        command.changes.push({
          id: target.id,
          kind: target.kind,
          expectedVersion: target.version,
          data: { ...target.data, ...patch },
        });
      };
      const descendants: WorkspaceEntity[] = [];
      const collect = (id: string) => {
        for (const child of tasks.filter((t) => t.data.parentId === id)) {
          if (!descendants.some((t) => t.id === child.id)) {
            descendants.push(child);
            collect(child.id);
          }
        }
      };
      collect(entity.id);
      if (
        !deleted &&
        entity.kind === "task" &&
        !["completed", "cancelled"].includes(String(data.status))
      ) {
        const ancestors: WorkspaceEntity[] = [];
        let parent = tasks.find((t) => t.id === data.parentId);
        while (parent && !ancestors.some((t) => t.id === parent?.id)) {
          ancestors.push(parent);
          parent = tasks.find((t) => t.id === parent?.data.parentId);
        }
        const project = projects.find((p) => p.id === data.projectId);
        const closed = ancestors.filter((t) =>
          ["completed", "cancelled"].includes(text(t, "status")),
        );
        if (
          project &&
          (project.data.status !== "active" || project.data.archivedAt)
        )
          closed.push(project);
        if (closed.length) {
          if (
            !window.confirm(
              `重开此任务需要同时重开 ${closed.length} 个已结束的父任务或项目，是否继续？`,
            )
          )
            return false;
          for (const item of closed)
            add(item, {
              status: item.kind === "project" ? "active" : "todo",
              archivedAt: null,
              completedAt: null,
            });
        }
      }
      if (
        !deleted &&
        data.status === "cancelled" &&
        entity.data.status !== "cancelled"
      ) {
        const affected = (
          entity.kind === "project"
            ? tasks.filter((t) => t.data.projectId === entity.id)
            : descendants
        ).filter(
          (t) => !["completed", "cancelled"].includes(text(t, "status")),
        );
        if (affected.length) {
          if (
            !window.confirm(
              `取消时将同时取消 ${affected.length} 个活动任务，是否继续？`,
            )
          )
            return false;
          for (const child of affected)
            add(child, { status: "cancelled", completedAt: null });
        }
      }
      if (
        !deleted &&
        entity.kind === "task" &&
        (data.projectId !== entity.data.projectId ||
          data.sectionId !== entity.data.sectionId)
      ) {
        if (
          descendants.length &&
          !window.confirm(
            `移动时 ${descendants.length} 个子任务将继承相同项目和分区，是否继续？`,
          )
        )
          return false;
        for (const child of descendants)
          add(child, {
            projectId: data.projectId ?? null,
            sectionId: data.sectionId ?? null,
          });
      }
      let autoCompletedParentId: string | null = null;
      if (
        !deleted &&
        entity.kind === "task" &&
        String(data.status ?? "") === "completed" &&
        text(entity, "status") !== "completed"
      ) {
        autoCompletedParentId = parentToAutoComplete(
          entity.id,
          tasks.map((t) => ({
            id: t.id,
            parentId: typeof t.data.parentId === "string" ? t.data.parentId : null,
            status: text(t, "status"),
          })),
        );
        if (autoCompletedParentId) {
          const parentEntity = tasks.find((t) => t.id === autoCompletedParentId);
          if (parentEntity) {
            add(parentEntity, {
              status: "completed",
              waiting: false,
              completedAt: data.completedAt ?? new Date().toISOString(),
            });
          }
        }
      }
      if (
        pending.current &&
        JSON.stringify(pending.current.changes) !==
          JSON.stringify(command.changes)
      )
        throw new Error("上次保存结果尚未确认，请先重试原内容，再继续修改。");
      pending.current ??= command;
      const next = await mobileStorage.workspaceCommand(pending.current);
      pending.current = null;
      if (!options?.keepEditing) {
        setEditing(null);
      } else if (autoCompletedParentId && editing?.id === autoCompletedParentId) {
        const updatedParent = next.entities.find(
          (e) => e.id === autoCompletedParentId && !e.deleted,
        );
        if (updatedParent) setEditing(updatedParent);
      }
      setActionTask(null);
      setOrganizing(null);
      setSnapshot(next);
      return true;
    } catch (e) {
      if (e instanceof WorkspaceRejectedError) pending.current = null;
      setError(
        e instanceof Error ? e.message : "保存失败，输入已保留，请重试。",
      );
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function retryPending() {
    if (saving.current || !pending.current) return;
    saving.current = true;
    setError("");
    setBusy(true);
    try {
      await mobileStorage.workspaceCommand(pending.current);
      pending.current = null;
      setEditing(null);
      setActionTask(null);
      setOrganizing(null);
      await refresh();
    } catch (e) {
      if (e instanceof WorkspaceRejectedError) pending.current = null;
      setError(e instanceof Error ? e.message : "重试失败，原操作仍保留。");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function create(
    kind: "task" | "project",
    parent?: WorkspaceEntity,
    period?: DayPeriod,
  ) {
    if (!canNavigate()) return;
    setBasicProject(kind === "project");
    setError("");
    const scheduleDate =
      section === "todos" || section === "projects" ? null : date;
    const defaultPeriod = defaultPeriodForDate(
      scheduleDate ?? date,
      today,
      new Date(),
      timeZone,
    );
    setEditing({
      id: crypto.randomUUID(),
      kind,
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data:
        kind === "task"
          ? mobileInitialTaskDraftData({
              section,
              date,
              today,
              timeZone,
              defaultPeriod,
              projectFilter,
              ...(parent ? { parent } : {}),
              ...(period ? { period } : {}),
            })
          : { title: "", status: "active" },
    });
  }

  const effectiveCapturePeriod: DayPeriod =
    capturePeriod ?? defaultPeriodForDate(date, today, new Date(), timeZone);

  async function handleQuickCapture(event: FormEvent) {
    event.preventDefault();
    if (ime.blocked()) return;
    const trimmed = captureTitle.trim();
    if (!trimmed || busy || saving.current || pending.current) return;
    const freshEntity: WorkspaceEntity = {
      id: crypto.randomUUID(),
      kind: "task",
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data: {
        title: trimmed,
        dueDate: captureDeadline || null,
        status: "todo",
        executionDate: date,
        dayPeriod:
          capturePeriod ??
          defaultPeriodForDate(date, today, new Date(), timeZone, trimmed),
        priority: 0,
        tags: [],
        parentId: null,
        projectId: null,
      },
    };
    const ok = await save(freshEntity, freshEntity.data);
    if (ok) {
      setCaptureTitle("");
      setCaptureDeadline("");
      setPeriodPopoverOpen(false);
    }
  }

  async function handleTodosCapture(event: FormEvent) {
    event.preventDefault();
    if (ime.blocked()) return;
    const trimmed = todosCaptureTitle.trim();
    if (!trimmed || busy || saving.current || pending.current) return;
    const targetExecutionDate = todosCaptureJoinToday ? date : null;
    const freshEntity: WorkspaceEntity = {
      id: crypto.randomUUID(),
      kind: "task",
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data: {
        title: trimmed,
        notes: todosCaptureNotes.trim(),
        dueDate: todosCaptureDeadline || null,
        status: "todo",
        executionDate: targetExecutionDate,
        ...(targetExecutionDate
          ? {
              dayPeriod: defaultPeriodForDate(
                targetExecutionDate,
                today,
                new Date(),
                timeZone,
                trimmed,
              ),
            }
          : {}),
        priority: 0,
        tags: [],
        parentId: null,
        projectId: todosCaptureProjectId || null,
      },
    };
    const ok = await save(freshEntity, freshEntity.data);
    if (ok) {
      setTodosCaptureTitle("");
      setTodosCaptureDeadline("");
      setTodosCaptureNotes("");
      setTodosCaptureProjectId("");
      setTodosCaptureJoinToday(false);
      setTodosCaptureExpanded(false);
    }
  }

  async function handleProjectCapture(event: FormEvent) {
    event.preventDefault();
    if (ime.blocked() || !projectFilter) return;
    const trimmed = projectCaptureTitle.trim();
    if (!trimmed || busy || saving.current || pending.current) return;
    const targetExecutionDate = projectCaptureJoinToday ? date : null;
    const freshEntity: WorkspaceEntity = {
      id: crypto.randomUUID(),
      kind: "task",
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data: {
        title: trimmed,
        dueDate: projectCaptureDeadline || null,
        status: "todo",
        executionDate: targetExecutionDate,
        ...(targetExecutionDate
          ? {
              dayPeriod: defaultPeriodForDate(
                targetExecutionDate,
                today,
                new Date(),
                timeZone,
                trimmed,
              ),
            }
          : {}),
        priority: 0,
        tags: [],
        parentId: null,
        projectId: projectFilter,
      },
    };
    const ok = await save(freshEntity, freshEntity.data);
    if (ok) {
      setProjectCaptureTitle("");
      setProjectCaptureDeadline("");
      setProjectCaptureJoinToday(false);
      setProjectCaptureExpanded(false);
    }
  }

  async function toggleTaskCompletion(
    task: WorkspaceEntity,
    options?: { keepEditing?: boolean },
  ) {
    if (saving.current || pending.current) return;
    const completing = text(task, "status") !== "completed";
    setTogglingId(task.id);
    try {
      const ok = await save(
        task,
        {
          ...task.data,
          status: completing ? "completed" : "todo",
          completedAt: completing ? new Date().toISOString() : null,
        },
        false,
        options,
      );
      if (ok && completing && personalWork) {
        const handoff = computeNextStepHandoff(
          task.id,
          personalWork,
          date,
          timeZone,
        );
        if (handoff && handoff.kind !== "complete_parent") setDayHandoff(handoff);
      } else if (ok && !completing) {
        setDayHandoff(null);
      }
    } finally {
      setTogglingId(null);
    }
  }

  async function scheduleTaskIdForDate(
    taskId: string,
    targetDate = date,
    period?: DayPeriod,
  ) {
    let entity = tasks.find((t) => t.id === taskId);
    if (!entity) {
      const freshSnapshot = await mobileStorage.workspaceSnapshot();
      entity = freshSnapshot.entities.find(
        (t) => t.kind === "task" && !t.deleted && t.id === taskId,
      );
      if (!entity) return false;
      setSnapshot(freshSnapshot);
    }
    const resolvedPeriod =
      period ??
      defaultPeriodForDate(
        targetDate,
        today,
        new Date(),
        timeZone,
        text(entity, "title"),
      );
    setAcceptingId(taskId);
    try {
      return await save(
        entity,
        mobileScheduleTaskPatch(entity, targetDate, resolvedPeriod),
      );
    } finally {
      setAcceptingId(null);
    }
  }

  async function focusRecommendedTask(actionTask: {
    id: string;
    title: string;
  }) {
    if (acceptingId || busy || childBusy || pending.current) return;
    const ok = await scheduleTaskIdForDate(actionTask.id, date);
    if (ok) {
      startPomodoroFor({ id: actionTask.id, title: actionTask.title });
    }
  }

  async function autoArrangeMobileDay() {
    if (busy || childBusy || saving.current || pending.current) return;
    const activeEntities = [
      ...scheduled.periods.morning,
      ...scheduled.periods.afternoon,
      ...scheduled.periods.evening,
    ];
    if (!activeEntities.length) return;
    const movements = autoArrangeDayItems(
      activeEntities.map((entity) => ({
        key: entity.id,
        title: text(entity, "title"),
        dayPeriod: mobileTaskDayPeriod(entity, date, entities),
        dayRank:
          typeof entity.data.dayRank === "number" ? entity.data.dayRank : 0,
        createdAt: entity.createdAt,
        priority:
          typeof entity.data.priority === "number" ? entity.data.priority : 0,
        inProgress: text(entity, "status") === "in_progress",
      })),
      {
        date,
        today,
        now: new Date(),
        timeZone,
      },
    );
    if (!movements.length) {
      setError("");
      return;
    }
    const byId = new Map(activeEntities.map((entity) => [entity.id, entity]));
    for (const movement of movements) {
      const entity = byId.get(movement.key);
      if (!entity) continue;
      const ok = await save(
        entity,
        {
          ...entity.data,
          dayPeriod: movement.dayPeriod,
          dayRank: movement.dayRank,
        },
        false,
      );
      if (!ok) break;
    }
  }

  async function addSubtaskInline(parent: WorkspaceEntity, title: string) {
    const freshSubtask: WorkspaceEntity = {
      id: crypto.randomUUID(),
      kind: "task",
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data: {
        title,
        status: "todo",
        executionDate: null,
        priority: 0,
        tags: [],
        parentId: parent.id,
        projectId: parent.data.projectId ?? null,
        sectionId: parent.data.sectionId ?? null,
      },
    };
    const ok = await save(freshSubtask, freshSubtask.data, false, {
      keepEditing: true,
    });
    if (!ok) throw new Error("添加子任务失败，请重试。");
  }

  function startPomodoroFor(task: { id: string; title: string }) {
    const next = assignPomodoroTask(readPomodoroState(), task, Date.now());
    writePomodoroState(next);
    setPomodoroState(next);
    setPomodoroNow(Date.now());
    setEditing(null);
    setActionTask(null);
    setPersonalAgent(null);
    setDayHandoff(null);
    setSection("focus");
  }

  const monday = shifted(
    date,
    -((new Date(`${date}T12:00:00`).getDay() + 6) % 7),
  );
  const days = Array.from({ length: 7 }, (_, i) => shifted(monday, i));
  const dayHasTasks = days.map((d) =>
    tasks.some(
      (t) =>
        text(t, "status") !== "cancelled" &&
        (text(t, "executionDate") === d ||
          (text(t, "status") === "completed" &&
            Boolean(t.data.completedAt) &&
            calendarDate(new Date(text(t, "completedAt")), timeZone) === d)),
    ),
  );

  const scheduled = mobileScheduledForDate(entities, date, timeZone);
  const recommendations =
    section === "tasks" && personalWork
      ? recommendBacklog(personalWork, scheduled.dailyTasks, date, timeZone, 1)
      : [];
  const projectNames = new Map(
    projects.map((p) => [p.id, text(p, "title")]),
  );
  const activeProjectsList = projects.filter(
    (p) => p.data.status === "active" && !p.data.archivedAt,
  );
  const activeProjectIds = new Set(activeProjectsList.map((p) => p.id));

  const { active: activeTodoTasks, completed: completedTodoTasks } =
    mobileTodoTasks(entities, today, date);

  const { active: activeProjectTasks, completed: completedProjectTasks } =
    mobileProjectTasks(entities, projectFilter);

  const calendarVisible = tasks.filter(
    (t) =>
      (text(t, "executionDate") === date ||
        (personal
          ? personalDeadlineDay(personal.task(t.id)?.deadline ?? null)
          : text(t, "dueDate")) === date) &&
      text(t, "status") !== "cancelled",
  );

  const totalScheduledCount =
    scheduled.periods.morning.length +
    scheduled.periods.afternoon.length +
    scheduled.periods.evening.length;

  function renderTaskRow(
    task: WorkspaceEntity,
    mode: "today" | "todos" | "project" | "calendar",
  ) {
    const projected = personal?.task(task.id);
    const completed = text(task, "status") === "completed";
    const desktopMeta =
      task.data.desktop && typeof task.data.desktop === "object"
        ? (task.data.desktop as Record<string, unknown>)
        : {};
    const important = Boolean(desktopMeta.important);
    const subtitle = noteSubtitle(text(task, "notes"));
    const objective = personalWork
      ? currentSubtask(personalWork.tasks, task.id)
      : null;
    const projectTitle =
      typeof task.data.projectId === "string"
        ? projectNames.get(task.data.projectId)
        : "";
    const deadlineText = projected?.deadline
      ? `截止 ${timeLabel(
          projected.deadline,
          projected.deadline.kind === "instant"
            ? projected.deadline.displayTimezone
            : personal?.timeZone ?? timeZone,
        )}`
      : !personal && text(task, "dueDate")
        ? `截止 ${text(task, "dueDate")}`
        : "";
    const execDate = text(task, "executionDate");
    const showJoinToday =
      !completed &&
      ((mode === "todos" && execDate !== today) ||
        (mode === "project" && execDate !== today));

    const metaTokens: { label: string; tone?: "warn" | "accent" }[] = [];
    if (task.data.priority && Number(task.data.priority) > 0 && Number(task.data.priority) < 4) {
      metaTokens.push({ label: `P${task.data.priority}` });
    }
    if (projected?.legacy && projected.label) {
      metaTokens.push({ label: projected.label });
    } else if (!personal && task.data.waiting) {
      metaTokens.push({ label: "等待跟进" });
    }
    if (deadlineText) {
      metaTokens.push({ label: deadlineText, tone: "warn" });
    }
    if ((mode === "today" || mode === "calendar") && projectTitle) {
      metaTokens.push({ label: projectTitle });
    }
    if (mode === "project") {
      metaTokens.push(
        execDate
          ? { label: `已排入 ${execDate}`, tone: "accent" }
          : { label: "未排期" },
      );
    } else if (mode === "todos" && execDate && execDate !== date && execDate !== today) {
      metaTokens.push({ label: `已排入 ${execDate}` });
    }

    return (
      <li
        key={task.id}
        className={`m-task-row${completed ? " is-complete" : ""}`}
      >
        <TaskCompletionButton
          completed={completed}
          busy={togglingId === task.id}
          title={text(task, "title")}
          disabled={busy || childBusy || Boolean(pending.current)}
          onToggle={() => void toggleTaskCompletion(task)}
        />
        <button
          type="button"
          className="m-task-main"
          disabled={busy || Boolean(pending.current)}
          onClick={() => {
            if (canNavigate()) {
              setError("");
              setBasicProject(false);
              setEditing(task);
            }
          }}
        >
          <span className="m-task-title">
            {important && (
              <span className="task-important" aria-label="重要任务">
                重要
              </span>
            )}
            <span className="m-task-text">{text(task, "title")}</span>
            {objective && (
              <span className="m-task-next-subtask" title={objective.title}>
                <span>当前</span>
                <span>{objective.title}</span>
              </span>
            )}
          </span>
          {subtitle && <span className="m-task-note">{subtitle}</span>}
          {metaTokens.length > 0 && (
            <span className="m-task-meta-inline">
              {metaTokens.map((item, idx) => (
                <span
                  key={`${item.label}-${idx}`}
                  className={
                    item.tone === "warn"
                      ? "is-warn"
                      : item.tone === "accent"
                        ? "is-accent"
                        : undefined
                  }
                >
                  {item.label}
                </span>
              ))}
            </span>
          )}
        </button>
        {!completed && (showJoinToday || mode === "today") && (
          <div className="m-task-actions">
            {showJoinToday && (
              <button
                type="button"
                className="m-join-today-btn"
                disabled={
                  busy ||
                  childBusy ||
                  Boolean(pending.current) ||
                  acceptingId === task.id
                }
                aria-label={`加入今日：${text(task, "title")}`}
                onClick={() => void scheduleTaskIdForDate(task.id, today)}
              >
                {acceptingId === task.id ? "…" : "+ 今日"}
              </button>
            )}
            {mode === "today" && (
              <button
                type="button"
                className="m-row-focus-btn"
                aria-label={`专注执行：${text(task, "title")}`}
                title="开始专注"
                disabled={busy || childBusy || Boolean(pending.current)}
                onClick={() =>
                  startPomodoroFor({
                    id: task.id,
                    title: text(task, "title") || "未命名任务",
                  })
                }
              >
                <MobileNavIcon name="play" size={13} />
              </button>
            )}
          </div>
        )}
      </li>
    );
  }

  if (accountOpen)
    return <AccountPage onBack={() => setAccountOpen(false)} accountOnly />;

  const activeProject = projectFilter
    ? projects.find((p) => p.id === projectFilter)
    : null;
  const headerTitle =
    section === "projects" && activeProject
      ? text(activeProject, "title") || "项目"
      : labels[section];
  const isDailySection = section === "tasks" || section === "todos";
  const isFocusTab = section === "focus";
  const showFloatingMiniPomo =
    !isFocusTab && pomodoroState.phase.kind === "running";

  return (
    <div
      className={`pm-app${showFloatingMiniPomo ? " has-mini-pomo" : ""}${isFocusTab ? " is-focus-tab" : ""}`}
    >
      {personalAgent && (
        <PersonalAgentPanel
          {...personalAgent}
          allowFocus={section === "tasks"}
          onClose={() => setPersonalAgent(null)}
          onApplied={() => void refresh()}
          onChanged={() => void refresh()}
          onOpenTask={(id) => {
            setPersonalAgent(null);
            setAgentTask(id);
          }}
          onOpenProject={(id) => {
            setPersonalAgent(null);
            setProjectFilter(id);
            setSection("projects");
          }}
          {...(section === "tasks"
            ? {
                onStartPomodoro: (task) => {
                  setPersonalAgent(null);
                  startPomodoroFor(task);
                },
                onStartedPomodoro: () => {
                  setPersonalAgent(null);
                  setPomodoroState(readPomodoroState());
                  setSection("focus");
                },
              }
            : {})}
          onScheduleToday={async (taskId) => {
            if (!(await scheduleTaskIdForDate(taskId, today)))
              throw Error("未能确认已加入今日，请重试。");
          }}
        />
      )}
      {!personal && (
        <p role="alert" className="pm-error">
          部分日期暂时无法读取，请在原任务中检查。任务内容已保留。
        </p>
      )}
      {!isFocusTab && (
      <header className="pm-header">
        <div className="pm-top pm-top-bar">
          <div className="pm-top-leading">
            {section === "projects" && projectFilter ? (
              <button
                type="button"
                aria-label="返回项目列表"
                className="pm-icon pm-back-btn"
                disabled={busy || childBusy || Boolean(pending.current)}
                onClick={() => {
                  if (canNavigate()) setProjectFilter("");
                }}
              >
                <MobileNavIcon name="back" size={18} />
              </button>
            ) : (
              <button
                ref={menuButton}
                type="button"
                aria-label="打开菜单"
                aria-expanded={menu}
                disabled={
                  loading ||
                  busy ||
                  !!pending.current ||
                  !!editing ||
                  childBusy ||
                  !!organizing
                }
                className="pm-icon pm-menu-btn"
                onClick={() => {
                  if (menu || canNavigate()) setMenu(!menu);
                }}
              >
                <MobileNavIcon name="menu" size={18} />
              </button>
            )}
            <div ref={setSyncSlot} />
          </div>

          <div className="pm-top-center">
            {isDailySection ? (
              <div className="pm-seg" role="tablist" aria-label="视图切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={section === "tasks"}
                  className={section === "tasks" ? "active" : ""}
                  onClick={() => navigate("tasks")}
                >
                  今日
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={section === "todos"}
                  className={section === "todos" ? "active" : ""}
                  onClick={() => navigate("todos")}
                >
                  杂事
                </button>
              </div>
            ) : (
              <h1 className="pm-top-heading">{headerTitle}</h1>
            )}
          </div>

          <div className="pm-top-actions">
            {section === "projects" && projectFilter && (
              <button
                type="button"
                className="pm-header-add-btn"
                aria-label="新建项目任务"
                disabled={busy || childBusy || Boolean(pending.current)}
                onClick={() => create("task")}
              >
                <MobileNavIcon name="plus" size={14} />
                <span>新建</span>
              </button>
            )}
            {(isDailySection || section === "projects") && (
              <button
                type="button"
                className="pm-icon pm-ai-trigger"
                aria-label="现在做什么"
                title="行动助手 · 现在做什么"
                disabled={
                  loading ||
                  busy ||
                  !!pending.current ||
                  !!editing ||
                  childBusy ||
                  !!organizing
                }
                onClick={() => {
                  if (canNavigate())
                    setPersonalAgent({
                      mode: "next",
                      projectId: projectFilter || undefined,
                    });
                }}
              >
                <MobileNavIcon name="sparkle" size={17} />
              </button>
            )}
          </div>
        </div>

        {section === "tasks" && (
          <div className="pm-week-bar">
            <div className="pm-week-title">
              <button
                type="button"
                aria-label="上一周"
                onClick={() => chooseDate(shifted(date, -7))}
              >
                <MobileNavIcon name="chevronLeft" size={15} />
              </button>
              <span className="num">
                {new Date(`${date}T12:00:00`).toLocaleDateString("zh-CN", {
                  year: "numeric",
                  month: "long",
                })}
              </span>
              {date !== today && (
                <button
                  type="button"
                  className="pm-today-pill"
                  onClick={() => chooseDate(today)}
                >
                  回到今天
                </button>
              )}
              <button
                type="button"
                aria-label="下一周"
                onClick={() => chooseDate(shifted(date, 7))}
              >
                <MobileNavIcon name="chevronRight" size={15} />
              </button>
            </div>
            <div className="pm-week">
              {days.map((d, i) => {
                const isSelected = d === date;
                const isTodayCell = d === today;
                const wk =
                  weekdayNames[new Date(`${d}T12:00:00`).getDay()] ?? "";
                return (
                  <button
                    key={d}
                    type="button"
                    className={`${isSelected ? "selected" : ""}${isTodayCell ? " is-today" : ""}`}
                    aria-label={`${d}${isTodayCell ? " 今天" : ""}`}
                    aria-pressed={isSelected}
                    aria-current={isTodayCell ? "date" : undefined}
                    onClick={() => chooseDate(d)}
                  >
                    <span className="pm-week-wk">{wk}</span>
                    <b className="num">{Number(d.slice(-2))}</b>
                    <i
                      className={`pm-week-dot${dayHasTasks[i] ? " has-items" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>
      )}

      <LanSyncPanel refresh={() => refresh(true, true)} buttonSlot={syncSlot} />

      {menu && (
        <MobileDrawer
          triggerRef={menuButton}
          section={section}
          projectId={projectFilter}
          entities={snapshot.entities}
          today={today}
          timeZone={timeZone}
          onClose={() => setMenu(false)}
          onNavigate={navigate}
          onProject={(id) => {
            if (!canNavigate()) return;
            setSection("projects");
            setProjectFilter(id);
            setMenu(false);
          }}
          onCreateProject={() => {
            if (!canNavigate()) return;
            setMenu(false);
            setSection("projects");
            setProjectFilter("");
            create("project");
          }}
        />
      )}

      {error && (
        <div className="pm-error" role="alert">
          <span>{feedbackMessage(error)}</span>
          {pending.current && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void retryPending()}
            >
              重试原操作
            </button>
          )}
          <button type="button" onClick={() => void refresh()}>
            重新读取
          </button>
        </div>
      )}

      <main className="pm-main">
        {loading ? (
          <p className="pm-empty">正在读取本机数据…</p>
        ) : (
          <>
            {section === "todos" && (
              <div className="pm-todos-view">
                <div className="m-capture-wrap">
                  <form
                    className="m-capture-bar"
                    onSubmit={(event) => void handleTodosCapture(event)}
                    aria-label="记下杂事"
                  >
                    <span className="m-capture-plus" aria-hidden="true">
                      <MobileNavIcon name="plus" size={15} />
                    </span>
                    <input
                      id="pm-todos-capture"
                      aria-label="记下杂事"
                      value={todosCaptureTitle}
                      placeholder="记下杂事，回车即存…"
                      autoComplete="off"
                      enterKeyHint="done"
                      disabled={busy || childBusy || Boolean(pending.current)}
                      onChange={(event) =>
                        setTodosCaptureTitle(event.target.value)
                      }
                      onCompositionStart={ime.onCompositionStart}
                      onCompositionEnd={ime.onCompositionEnd}
                      onKeyDown={ime.onKeyDown}
                    />
                    <button
                      type="button"
                      className={`m-capture-opt-btn${todosCaptureExpanded ? " is-active" : ""}`}
                      aria-label="展开可选字段"
                      aria-expanded={todosCaptureExpanded}
                      title="展开可选字段"
                      onClick={() => setTodosCaptureExpanded((v) => !v)}
                    >
                      <MobileNavIcon name="sliders" size={14} />
                    </button>
                    <div
                      className={`m-capture-actions${todosCaptureTitle.trim() ? " is-visible" : ""}`}
                    >
                      <button
                        type="submit"
                        className="m-capture-submit"
                        disabled={
                          !todosCaptureTitle.trim() ||
                          busy ||
                          Boolean(pending.current)
                        }
                      >
                        {busy ? "保存中…" : "添加"}
                      </button>
                    </div>
                  </form>
                  {todosCaptureExpanded && (
                    <div className="m-capture-extra">
                      <input
                        className="m-capture-extra-input"
                        aria-label="备注（可选）"
                        placeholder="补充备注（可选）"
                        value={todosCaptureNotes}
                        onChange={(e) => setTodosCaptureNotes(e.target.value)}
                      />
                      <div className="m-capture-extra-row">
                        <label className="m-capture-field">
                          <span>截止日期</span>
                          <input
                            type="date"
                            aria-label="截止日期（可选）"
                            value={todosCaptureDeadline}
                            onChange={(e) =>
                              setTodosCaptureDeadline(e.target.value)
                            }
                          />
                        </label>
                        <label className="m-capture-field">
                          <span>所属项目</span>
                          <select
                            aria-label="所属项目（可选）"
                            value={todosCaptureProjectId}
                            onChange={(e) =>
                              setTodosCaptureProjectId(e.target.value)
                            }
                          >
                            <option value="">独立杂事</option>
                            {activeProjectsList.map((p) => (
                              <option key={p.id} value={p.id}>
                                {text(p, "title")}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label className="m-capture-check">
                        <input
                          type="checkbox"
                          checked={todosCaptureJoinToday}
                          onChange={(e) =>
                            setTodosCaptureJoinToday(e.target.checked)
                          }
                        />
                        <span>同时加入今日安排（默认不排期）</span>
                      </label>
                    </div>
                  )}
                </div>

                {dayHandoff && (
                  <NextStepBanner
                    handoff={dayHandoff}
                    disabled={busy || Boolean(pending.current)}
                    onScheduleToday={async (task) => {
                      if (!(await scheduleTaskIdForDate(task.id, date)))
                        throw Error("未能加入日程");
                    }}
                    onCompleteParent={async (task) => {
                      const parent = tasks.find((t) => t.id === task.id);
                      if (parent) await toggleTaskCompletion(parent);
                    }}
                    onOpenTask={(task) => {
                      setDayHandoff(null);
                      void openTodoTask(task.id);
                    }}
                    onDismiss={() => setDayHandoff(null)}
                  />
                )}

                <div className="m-section-label">
                  <span>杂事</span>
                  <span className="num">{activeTodoTasks.length}</span>
                </div>

                {activeTodoTasks.length > 0 ? (
                  <ul className="m-task-sheet" aria-label="杂事列表">
                    {activeTodoTasks.map((t) => renderTaskRow(t, "todos"))}
                  </ul>
                ) : (
                  <div className="m-empty-quiet">
                    <p>杂事已清空</p>
                  </div>
                )}

                {completedTodoTasks.length > 0 && (
                  <section
                    className="pm-completed-section"
                    aria-label="已完成杂事"
                  >
                    <button
                      type="button"
                      className="pm-completed-toggle"
                      aria-expanded={showTodosCompleted}
                      onClick={() => setShowTodosCompleted((v) => !v)}
                    >
                      <MobileNavIcon
                        name={showTodosCompleted ? "chevronDown" : "chevronRight"}
                        size={14}
                      />
                      <span>已完成</span>
                      <span className="num">{completedTodoTasks.length}</span>
                    </button>
                    {showTodosCompleted && (
                      <ul className="m-task-sheet pm-completed-list">
                        {completedTodoTasks.map((t) =>
                          renderTaskRow(t, "todos"),
                        )}
                      </ul>
                    )}
                  </section>
                )}
              </div>
            )}

            {section === "tasks" && (
              <div className="pm-today-view">
                <div className="m-capture-wrap">
                  <form
                    className="m-capture-bar"
                    onSubmit={(event) => void handleQuickCapture(event)}
                    aria-label={`添加 ${date} 的任务`}
                  >
                    <span className="m-capture-plus" aria-hidden="true">
                      <MobileNavIcon name="plus" size={15} />
                    </span>
                    <label className="sr-only" htmlFor="pm-quick-capture">
                      任务标题
                    </label>
                    <input
                      id="pm-quick-capture"
                      value={captureTitle}
                      placeholder={
                        date === today
                          ? "记下今日任务，回车即存…"
                          : `添加 ${date} 任务…`
                      }
                      autoComplete="off"
                      enterKeyHint="done"
                      disabled={busy || childBusy || Boolean(pending.current)}
                      onChange={(event) => setCaptureTitle(event.target.value)}
                      onCompositionStart={ime.onCompositionStart}
                      onCompositionEnd={ime.onCompositionEnd}
                      onKeyDown={ime.onKeyDown}
                    />
                    <div className="m-period-mark-wrap" ref={periodWrapRef}>
                      <button
                        type="button"
                        className="m-period-mark-btn"
                        data-period={effectiveCapturePeriod}
                        aria-label={`当前排入${periodTitles[effectiveCapturePeriod]}，点击切换时段`}
                        aria-expanded={periodPopoverOpen}
                        title={`当前排入${periodTitles[effectiveCapturePeriod]}`}
                        onClick={() => setPeriodPopoverOpen((v) => !v)}
                      >
                        <MobileNavIcon
                          name={periodIcons[effectiveCapturePeriod]}
                          size={15}
                        />
                      </button>
                      {periodPopoverOpen && (
                        <div
                          className="m-period-popover"
                          role="menu"
                          aria-label="选择排入时段"
                        >
                          {dayPeriods.map((period) => (
                            <button
                              key={period}
                              type="button"
                              role="menuitemradio"
                              aria-checked={effectiveCapturePeriod === period}
                              className={`m-period-opt${effectiveCapturePeriod === period ? " active" : ""}`}
                              onClick={() => {
                                setCapturePeriod(period);
                                setPeriodPopoverOpen(false);
                              }}
                            >
                              <MobileNavIcon
                                name={periodIcons[period]}
                                size={14}
                              />
                              <span>{periodTitles[period]}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div
                      className={`m-capture-actions${captureTitle.trim() ? " is-visible" : ""}`}
                    >
                      {captureTitle.trim() && (
                        <TaskDeadlinePicker
                          value={captureDeadline}
                          onChange={setCaptureDeadline}
                          disabled={
                            busy || childBusy || Boolean(pending.current)
                          }
                        />
                      )}
                      <button
                        type="submit"
                        className="m-capture-submit"
                        disabled={
                          !captureTitle.trim() ||
                          busy ||
                          Boolean(pending.current)
                        }
                      >
                        {busy ? "保存中…" : "添加"}
                      </button>
                    </div>
                  </form>
                </div>

                {dayHandoff && (
                  <NextStepBanner
                    handoff={dayHandoff}
                    disabled={busy || Boolean(pending.current)}
                    onStartPomodoro={(task) =>
                      startPomodoroFor({ id: task.id, title: task.title })
                    }
                    onScheduleToday={async (task) => {
                      if (!(await scheduleTaskIdForDate(task.id, date)))
                        throw Error("未能加入日程");
                    }}
                    onCompleteParent={async (task) => {
                      const parent = tasks.find((t) => t.id === task.id);
                      if (parent) await toggleTaskCompletion(parent);
                    }}
                    onOpenTask={(task) => {
                      setDayHandoff(null);
                      void openTodoTask(task.id);
                    }}
                    onDismiss={() => setDayHandoff(null)}
                  />
                )}

                {recommendations.length > 0 && (() => {
                  const row = recommendations[0]!;
                  const hasLeaf = row.actionTask.id !== row.task.id;
                  const recTitle = hasLeaf
                    ? row.actionTask.title
                    : row.task.title;
                  const recDisabled =
                    busy ||
                    childBusy ||
                    Boolean(pending.current) ||
                    acceptingId === row.actionTask.id;
                  return (
                    <section
                      className="m-rec-strip"
                      aria-label="建议任务"
                      title={`推荐：${recTitle}`}
                    >
                      <span className="m-rec-spark" aria-hidden="true">
                        <MobileNavIcon name="sparkle" size={14} />
                      </span>
                      <span className="m-rec-title">{recTitle}</span>
                      <button
                        type="button"
                        className="m-rec-icon-btn"
                        disabled={recDisabled}
                        aria-label={`加入${date === today ? "今日" : date}：${recTitle}`}
                        title="加入今日"
                        onClick={() =>
                          void scheduleTaskIdForDate(row.actionTask.id, date)
                        }
                      >
                        <MobileNavIcon name="plus" size={14} />
                      </button>
                      <button
                        type="button"
                        className="m-rec-focus-btn"
                        disabled={recDisabled}
                        aria-label={`直接开始专注：${recTitle}`}
                        title="直接开始专注"
                        onClick={() =>
                          void focusRecommendedTask({
                            id: row.actionTask.id,
                            title: row.actionTask.title,
                          })
                        }
                      >
                        <MobileNavIcon name="play" size={12} />
                      </button>
                    </section>
                  );
                })()}

                {(() => {
                  const isTodayDate = date === today;
                  const currentMobilePeriod = periodForTime(
                    new Date(periodClock),
                    timeZone,
                  );

                  return (
                    <>
                      <div className="pm-periods-bar">
                        <span className="pm-periods-now">
                          {isTodayDate ? "按时段专注" : `${date} 安排`}
                        </span>
                        <button
                          type="button"
                          className="pm-auto-arrange"
                          disabled={
                            busy ||
                            childBusy ||
                            Boolean(pending.current) ||
                            totalScheduledCount === 0
                          }
                          onClick={() => void autoArrangeMobileDay()}
                        >
                          <MobileNavIcon name="clock" size={13} />
                          <span>自动排时段</span>
                        </button>
                      </div>

                      <div
                        className={`pm-periods${isTodayDate ? " is-today-focused" : ""}`}
                      >
                        {dayPeriods.map((period) => {
                          const periodTasks = scheduled.periods[period];
                          const temporal = isTodayDate
                            ? periodTemporalState(period, currentMobilePeriod)
                            : null;
                          const isCurrent = temporal === "current";
                          const isSecondary = isTodayDate && !isCurrent;
                          const isCompactEmpty =
                            isSecondary && periodTasks.length === 0;
                          const isCollapsed =
                            isSecondary &&
                            periodTasks.length > 0 &&
                            Boolean(collapsedPeriods[period]);
                          return (
                            <section
                              key={period}
                              className={`m-period-group${isCurrent ? " is-current" : ""}${isSecondary ? " is-secondary" : ""}${isCompactEmpty ? " is-empty" : ""}${isCollapsed ? " is-collapsed" : ""}`}
                              aria-label={dayPeriodLabels[period]}
                              data-period={period}
                              data-temporal={temporal ?? undefined}
                            >
                              <div className="m-period-head">
                                <h2>
                                  <MobileNavIcon
                                    name={periodIcons[period]}
                                    size={isCurrent ? 15 : 13}
                                  />
                                  <span>{periodTitles[period]}</span>
                                  <span className="m-period-count num">
                                    {periodTasks.length}
                                  </span>
                                  {isCurrent && (
                                    <span className="m-period-now-pill">
                                      当前时段
                                    </span>
                                  )}
                                  {isSecondary && temporal && (
                                    <span className="m-period-temporal">
                                      {temporal === "past" ? "已过" : "稍后"}
                                    </span>
                                  )}
                                </h2>
                                <div className="m-period-head-actions">
                                  {isSecondary && periodTasks.length > 0 && (
                                    <button
                                      type="button"
                                      className="m-period-peek"
                                      aria-expanded={!isCollapsed}
                                      onClick={() =>
                                        setCollapsedPeriods((prev) => ({
                                          ...prev,
                                          [period]: !prev[period],
                                        }))
                                      }
                                    >
                                      {isCollapsed ? "展开" : "收起"}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="m-period-add"
                                    aria-label={`在${periodTitles[period]}添加任务`}
                                    disabled={
                                      busy ||
                                      childBusy ||
                                      Boolean(pending.current)
                                    }
                                    onClick={() =>
                                      create("task", undefined, period)
                                    }
                                  >
                                    <MobileNavIcon name="plus" size={15} />
                                  </button>
                                </div>
                              </div>
                              {!isCollapsed &&
                                (periodTasks.length > 0 ? (
                                  <ul className="m-task-sheet">
                                    {periodTasks.map((t) =>
                                      renderTaskRow(t, "today"),
                                    )}
                                  </ul>
                                ) : !isCompactEmpty ? (
                                  <button
                                    type="button"
                                    className="m-period-empty-btn"
                                    disabled={
                                      busy ||
                                      childBusy ||
                                      Boolean(pending.current)
                                    }
                                    onClick={() =>
                                      create("task", undefined, period)
                                    }
                                  >
                                    {isCurrent
                                      ? `记下${periodTitles[period]}要做的事`
                                      : "此时段暂无任务，点击添加"}
                                  </button>
                                ) : null)}
                            </section>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}

                {totalScheduledCount === 0 &&
                  scheduled.completed.length === 0 &&
                  recommendations.length === 0 && (
                    <div className="pm-empty">
                      <span aria-hidden="true">
                        <MobileNavIcon name="sun" size={26} />
                      </span>
                      <h2>给今天留一个明确的下一步</h2>
                      <p>在上方输入任务，或从杂事中挑选加入今日。</p>
                    </div>
                  )}

                {scheduled.completed.length > 0 && (
                  <section
                    className="pm-completed-section"
                    aria-label="已完成任务"
                  >
                    <button
                      type="button"
                      className="pm-completed-toggle"
                      aria-expanded={showCompleted}
                      onClick={() => setShowCompleted((v) => !v)}
                    >
                      <MobileNavIcon
                        name={showCompleted ? "chevronDown" : "chevronRight"}
                        size={14}
                      />
                      <span>已完成</span>
                      <span className="num">{scheduled.completed.length}</span>
                    </button>
                    {showCompleted && (
                      <ul className="m-task-sheet pm-completed-list">
                        {scheduled.completed.map((t) =>
                          renderTaskRow(t, "today"),
                        )}
                      </ul>
                    )}
                  </section>
                )}
              </div>
            )}

            {section === "calendar" && (
              <>
                <MonthCalendar
                  date={date}
                  today={today}
                  entities={entities}
                  onChoose={chooseDate}
                />
                <div className="pm-calendar-agenda">
                  <div className="pm-list-heading">
                    <h2>
                      {date === today ? "今天" : date}{" "}
                      <small className="num">{calendarVisible.length} 项</small>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setOrganizing("plan")}
                    >
                      每日安排
                    </button>
                  </div>
                  {calendarVisible.length ? (
                    <ul className="m-task-sheet">
                      {calendarVisible
                        .filter(
                          (t) =>
                            !calendarVisible.some(
                              (p) => p.id === t.data.parentId,
                            ),
                        )
                        .map((t) => renderTaskRow(t, "calendar"))}
                    </ul>
                  ) : (
                    <div className="pm-empty">
                      <span aria-hidden="true">
                        <MobileNavIcon name="calendar" size={24} />
                      </span>
                      <h2>这一天还没有安排</h2>
                      <p>点击右下角添加任务，或从杂事中安排。</p>
                    </div>
                  )}
                </div>
              </>
            )}

            {section === "projects" && (
              <>
                {projectFilter ? (
                  <div className="pm-project-detail">
                    <div className="m-proj-hero">
                      {activeProject?.data.outcome ? (
                        <p className="m-proj-outcome">
                          {text(activeProject, "outcome")}
                        </p>
                      ) : null}
                      {activeProject?.data.dueDate ? (
                        <small className="m-proj-due num">
                          目标日期 {text(activeProject, "dueDate")}
                        </small>
                      ) : null}
                      <PersonalProjectProgress
                        work={mobilePersonalWork(snapshot, timeZone)}
                        projectId={projectFilter}
                      />
                      <div className="m-proj-actions">
                        <button
                          type="button"
                          className="m-proj-ai-btn"
                          disabled={
                            busy || childBusy || !!editing || !!organizing
                          }
                          onClick={() => {
                            if (canNavigate())
                              setPersonalAgent({
                                mode: "decompose",
                                projectId: projectFilter,
                              });
                          }}
                        >
                          <MobileNavIcon name="sparkle" size={14} />
                          <span>拆成步骤</span>
                        </button>
                        <button
                          type="button"
                          className="m-proj-edit-btn"
                          disabled={busy || childBusy || !!editing}
                          onClick={() => {
                            if (canNavigate() && activeProject) {
                              setBasicProject(true);
                              setEditing(activeProject);
                            }
                          }}
                        >
                          编辑项目
                        </button>
                      </div>
                    </div>

                    <div className="m-capture-wrap">
                      <form
                        className="m-capture-bar"
                        onSubmit={(event) => void handleProjectCapture(event)}
                        aria-label="添加项目任务"
                      >
                        <span className="m-capture-plus" aria-hidden="true">
                          <MobileNavIcon name="plus" size={15} />
                        </span>
                        <input
                          id="pm-project-capture"
                          aria-label="添加项目任务"
                          value={projectCaptureTitle}
                          placeholder="添加项目任务（默认不排期）…"
                          autoComplete="off"
                          enterKeyHint="done"
                          disabled={
                            busy || childBusy || Boolean(pending.current)
                          }
                          onChange={(event) =>
                            setProjectCaptureTitle(event.target.value)
                          }
                          onCompositionStart={ime.onCompositionStart}
                          onCompositionEnd={ime.onCompositionEnd}
                          onKeyDown={ime.onKeyDown}
                        />
                        <button
                          type="button"
                          className={`m-capture-opt-btn${projectCaptureExpanded ? " is-active" : ""}`}
                          aria-label="展开排期选项"
                          aria-expanded={projectCaptureExpanded}
                          title="展开排期选项"
                          onClick={() => setProjectCaptureExpanded((v) => !v)}
                        >
                          <MobileNavIcon name="sliders" size={14} />
                        </button>
                        <div
                          className={`m-capture-actions${projectCaptureTitle.trim() ? " is-visible" : ""}`}
                        >
                          <button
                            type="submit"
                            className="m-capture-submit"
                            disabled={
                              !projectCaptureTitle.trim() ||
                              busy ||
                              Boolean(pending.current)
                            }
                          >
                            {busy ? "保存中…" : "添加"}
                          </button>
                        </div>
                      </form>
                      {projectCaptureExpanded && (
                        <div className="m-capture-extra">
                          <label className="m-capture-check">
                            <input
                              type="checkbox"
                              checked={projectCaptureJoinToday}
                              onChange={(e) =>
                                setProjectCaptureJoinToday(e.target.checked)
                              }
                            />
                            <span>同时加入今日安排（默认不排期）</span>
                          </label>
                          <label className="m-capture-field">
                            <span>截止日期</span>
                            <input
                              type="date"
                              aria-label="项目任务截止日期（可选）"
                              value={projectCaptureDeadline}
                              onChange={(e) =>
                                setProjectCaptureDeadline(e.target.value)
                              }
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="m-section-label">
                      <span>项目任务</span>
                      <span className="num">{activeProjectTasks.length}</span>
                    </div>

                    {activeProjectTasks.length > 0 ? (
                      <ul className="m-task-sheet" aria-label="项目任务列表">
                        {activeProjectTasks.map((t) =>
                          renderTaskRow(t, "project"),
                        )}
                      </ul>
                    ) : (
                      <div className="m-empty-quiet">
                        <p>暂无待办任务，在上方直接添加或点「拆成步骤」生成。</p>
                      </div>
                    )}

                    {completedProjectTasks.length > 0 && (
                      <section
                        className="pm-completed-section"
                        aria-label="已完成项目任务"
                      >
                        <button
                          type="button"
                          className="pm-completed-toggle"
                          aria-expanded={showProjectCompleted}
                          onClick={() => setShowProjectCompleted((v) => !v)}
                        >
                          <MobileNavIcon
                            name={
                              showProjectCompleted
                                ? "chevronDown"
                                : "chevronRight"
                            }
                            size={14}
                          />
                          <span>已完成</span>
                          <span className="num">
                            {completedProjectTasks.length}
                          </span>
                        </button>
                        {showProjectCompleted && (
                          <ul className="m-task-sheet pm-completed-list">
                            {completedProjectTasks.map((t) =>
                              renderTaskRow(t, "project"),
                            )}
                          </ul>
                        )}
                      </section>
                    )}
                  </div>
                ) : (
                  <PersonalProjectList
                    work={mobilePersonalWork(snapshot, timeZone)}
                    disabled={busy || childBusy || !!editing}
                    onOpen={(id) => {
                      if (canNavigate()) setProjectFilter(id);
                    }}
                    onCreate={() => create("project")}
                    onAiCreate={() => {
                      if (canNavigate())
                        setPersonalAgent({ mode: "decompose" });
                    }}
                    onEdit={(id) => {
                      if (canNavigate()) {
                        const target = projects.find((p) => p.id === id);
                        if (target) {
                          setBasicProject(true);
                          setEditing(target);
                        }
                      }
                    }}
                  />
                )}
              </>
            )}

            <div className="pm-focus-pane" hidden={!isFocusTab}>
              <FocusView
                entities={entities}
                onStateChange={(next) => {
                  setPomodoroState(next);
                  setPomodoroNow(Date.now());
                }}
                onCompleteTask={async (taskId) => {
                  setPomodoroState(readPomodoroState());
                  setPomodoroNow(Date.now());
                  const found = tasks.find((t) => t.id === taskId);
                  if (found && text(found, "status") !== "completed") {
                    await toggleTaskCompletion(found);
                  }
                  setSection("tasks");
                }}
              />
            </div>

            {![
              "todos",
              "tasks",
              "calendar",
              "projects",
              "focus",
            ].includes(section) && (
              <Extras
                section={section as ExtraSection}
                snapshot={snapshot}
                refresh={refresh}
                onBusyChange={setChildBusy}
                onNavigate={navigate}
              />
            )}
          </>
        )}
      </main>

      {["todos", "tasks", "calendar", "projects"].includes(section) &&
        !editing &&
        !actionTask &&
        !childBusy && (
          <button
            type="button"
            className="pm-fab"
            disabled={busy || childBusy || pending.current !== null}
            aria-label={
              section === "projects" && !projectFilter ? "新建项目" : "新建任务"
            }
            onClick={() =>
              create(
                section === "projects" && !projectFilter ? "project" : "task",
              )
            }
          >
            <MobileNavIcon name="plus" size={22} />
          </button>
        )}

      {showFloatingMiniPomo && (
        <div className="pm-mini-pomo" role="region" aria-label="正在进行的番茄钟">
          <button
            type="button"
            className="pm-mini-pomo-main"
            onClick={() => navigate("focus")}
          >
            <span className="pm-mini-pomo-icon" aria-hidden="true">
              <MobileNavIcon name="clock" size={15} />
            </span>
            <span className="pm-mini-pomo-clock num">
              {formatPomodoroClock(
                pomodoroRemainingMs(pomodoroState, pomodoroNow),
              )}
            </span>
            <span className="pm-mini-pomo-title">
              {pomodoroState.task?.title || "自由专注"}
            </span>
          </button>
          <button
            type="button"
            className="pm-mini-pomo-pause"
            onClick={() => {
              const paused = pausePomodoro(pomodoroState, Date.now());
              writePomodoroState(paused);
              setPomodoroState(paused);
            }}
          >
            暂停
          </button>
        </div>
      )}

      <nav className="pm-bottom" aria-label="主导航">
        {(
          [
            ["tasks", "今日", "sun"],
            ["projects", "项目", "projects"],
            ["focus", "专注", "focus"],
            ["stats", "复盘", "stats"],
            ["settings", "我的", "settings"],
          ] as [string, string, MobileIconName][]
        ).map(([key, label, icon]) => {
          const isActive = key === "tasks" ? isDailySection : section === key;
          return (
            <button
              key={key}
              type="button"
              className={isActive ? "active" : ""}
              aria-current={isActive ? "page" : undefined}
              onClick={() => navigate(key)}
            >
              <MobileNavIcon name={icon} size={18} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {editing && editing.kind === "project" && basicProject && (
        <PersonalProjectForm
          key={editing.id}
          modal
          initial={
            editing.version
              ? {
                  name: text(editing, "title"),
                  outcome: text(editing, "outcome"),
                  targetDate:
                    typeof editing.data.dueDate === "string"
                      ? editing.data.dueDate
                      : null,
                }
              : null
          }
          createSave={() =>
            mobileProjectSave(editing, snapshot.workspaceId ?? "local")
          }
          onBusyChange={setChildBusy}
          onCancel={() => setEditing(null)}
          onSaved={async (id) => {
            await refresh(false, true);
            setEditing(null);
            setSection("projects");
            setProjectFilter(id);
          }}
        />
      )}

      {editing && !(editing.kind === "project" && basicProject) && (
        <MobileTaskSheet
          key={`${editing.id}:${editing.version}`}
          entity={editing}
          today={today}
          tasks={tasks}
          projects={activeProjectsList.length ? projects : projects.filter((p) => activeProjectIds.has(p.id) || p.id === editing.data.projectId)}
          sections={entities.filter((e) => e.kind === "section")}
          busy={busy}
          error={error}
          onRetry={pending.current ? () => void retryPending() : undefined}
          onSave={(data, deleted) => save(editing, data, deleted)}
          onClose={() => {
            if (!pending.current) setEditing(null);
            else setError("保存结果未确认，请先重试。");
          }}
          onToggleSubtask={(sub) =>
            toggleTaskCompletion(sub, { keepEditing: true })
          }
          onAddSubtask={addSubtaskInline}
          {...(section === "tasks" ? { onStartPomodoro: startPomodoroFor } : {})}
          onOpenInspiration={(taskId) => {
            setEditing(null);
            setPersonalAgent({ mode: "task", taskId });
          }}
        />
      )}

      {actionTask && (
        <MobileTaskActionSheet
          task={actionTask}
          currentPeriod={mobileTaskDayPeriod(actionTask, date, entities)}
          scheduledOnDate={text(actionTask, "executionDate") === date}
          busy={busy}
          onClose={() => setActionTask(null)}
          onChangePeriod={(period) => {
            void save(
              actionTask,
              mobileScheduleTaskPatch(actionTask, date, period),
            );
          }}
          onStartPomodoro={
            section === "tasks"
              ? () =>
                  startPomodoroFor({
                    id: actionTask.id,
                    title: text(actionTask, "title") || "未命名任务",
                  })
              : undefined
          }
          onOpenInspiration={() => {
            const targetId = actionTask.id;
            setActionTask(null);
            setPersonalAgent({ mode: "task", taskId: targetId });
          }}
          onAddSubtask={() => {
            const parent = actionTask;
            setActionTask(null);
            setBasicProject(false);
            setEditing({
              id: crypto.randomUUID(),
              kind: "task",
              version: 0,
              deleted: false,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              data: {
                title: "",
                status: "todo",
                executionDate: null,
                priority: 0,
                tags: [],
                parentId: parent.id,
                projectId: parent.data.projectId ?? null,
              },
            });
          }}
          onUnschedule={() => {
            void save(actionTask, mobileUnscheduleTaskPatch(actionTask));
          }}
          onEdit={() => {
            const target = actionTask;
            setActionTask(null);
            setBasicProject(false);
            setEditing(target);
          }}
          onDelete={() => {
            const target = actionTask;
            const title = text(target, "title") || "未命名任务";
            if (window.confirm(`将“${title}”移到回收站？`)) {
              void save(target, target.data, true);
            }
          }}
        />
      )}

      {organizing && (
        <Organizer
          error={error}
          onRetry={pending.current ? () => void retryPending() : undefined}
          mode={organizing}
          date={date}
          projectId={projectFilter}
          entities={entities}
          busy={busy}
          onClose={() => {
            if (!pending.current) setOrganizing(null);
            else setError("保存结果未确认，请先重试。");
          }}
          onSave={(entity, data, deleted) => void save(entity, data, deleted)}
        />
      )}
    </div>
  );
}

function Organizer({
  mode,
  date,
  projectId,
  entities,
  busy,
  error,
  onRetry,
  onClose,
  onSave,
}: {
  mode: "plan" | "section";
  date: string;
  projectId: string;
  entities: WorkspaceEntity[];
  busy: boolean;
  error: string;
  onRetry: (() => void) | undefined;
  onClose: () => void;
  onSave: (
    entity: WorkspaceEntity,
    data: Record<string, unknown>,
    deleted?: boolean,
  ) => void;
}) {
  const existing =
    mode === "plan"
      ? entities.find((e) => e.kind === "plan" && e.data.date === date)
      : undefined;
  const [entity, setEntity] = useState<WorkspaceEntity>(
    existing ?? {
      id: crypto.randomUUID(),
      kind: mode,
      version: 0,
      deleted: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      data:
        mode === "plan"
          ? { date, taskIds: [], outcome: "", note: "" }
          : { title: "", projectId },
    },
  );
  const [dirty, setDirty] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  function update(k: string, v: unknown) {
    setEntity({ ...entity, data: { ...entity.data, [k]: v } });
    setDirty(true);
  }
  function close() {
    if (!busy && (!dirty || window.confirm("放弃尚未保存的修改？"))) onClose();
  }
  return (
    <dialog
      ref={ref}
      className="pm-dialog"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(entity, entity.data);
        }}
      >
        <div className="pm-dialog-top">
          <h2>{mode === "plan" ? `${date} 每日安排` : "项目分区"}</h2>
          <button type="button" onClick={close} aria-label="关闭">
            <MobileNavIcon name="close" size={16} />
          </button>
        </div>
        {error && (
          <p role="alert" className="pm-error">
            {feedbackMessage(error)}
            {onRetry && (
              <button type="button" disabled={busy} onClick={onRetry}>
                重试原操作
              </button>
            )}
          </p>
        )}
        {mode === "section" ? (
          <>
            <label>
              选择分区
              <select
                value={entity.version ? entity.id : ""}
                onChange={(e) => {
                  const found = entities.find((s) => s.id === e.target.value);
                  if (found) {
                    setEntity(found);
                    setDirty(false);
                  } else
                    setEntity({
                      ...entity,
                      id: crypto.randomUUID(),
                      version: 0,
                      data: { title: "", projectId },
                    });
                }}
              >
                <option value="">新建分区</option>
                {entities
                  .filter(
                    (s) =>
                      s.kind === "section" && s.data.projectId === projectId,
                  )
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {text(s, "title")}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              分区名称
              <input
                required
                value={text(entity, "title")}
                onChange={(e) => update("title", e.target.value)}
              />
            </label>
            {entity.version > 0 && (
              <button
                type="button"
                className="pm-delete"
                onClick={() => {
                  if (window.confirm("删除分区？请先把任务移到其他分区。"))
                    onSave(entity, entity.data, true);
                }}
              >
                移到回收站
              </button>
            )}
          </>
        ) : (
          <>
            <label>
              今天希望取得的结果
              <textarea
                rows={3}
                value={text(entity, "outcome")}
                onChange={(e) => update("outcome", e.target.value)}
              />
            </label>
            <fieldset>
              <legend>重点任务</legend>
              {entities
                .filter(
                  (t) =>
                    t.kind === "task" &&
                    !["completed", "cancelled"].includes(text(t, "status")),
                )
                .map((t) => (
                  <label className="pm-checkbox" key={t.id}>
                    <input
                      type="checkbox"
                      checked={
                        Array.isArray(entity.data.taskIds) &&
                        entity.data.taskIds.includes(t.id)
                      }
                      onChange={(e) => {
                        const ids = Array.isArray(entity.data.taskIds)
                          ? entity.data.taskIds
                          : [];
                        update(
                          "taskIds",
                          e.target.checked
                            ? [...ids, t.id]
                            : ids.filter((id) => id !== t.id),
                        );
                      }}
                    />
                    {text(t, "title")}
                  </label>
                ))}
            </fieldset>
            <label>
              收尾备注
              <textarea
                rows={3}
                value={text(entity, "note")}
                onChange={(e) => update("note", e.target.value)}
              />
            </label>
          </>
        )}
        <div className="pm-dialog-actions">
          <button type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="pm-primary" disabled={busy}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
