import { feedbackMessage } from "./feedback-message";
import { cleanAiProse } from "./ai-prose";
import { useImeSubmit } from "./useImeSubmit";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AI_MAX_TASKS,
  type AiApplyReceipt,
  type AiRun,
  type AiSource,
} from "../../api/src/ai-contract";
import { personalAgentStorage } from "./personal-agent-storage";
import { personalTasks } from "./personal-task-storage";
import { AiGatewayError } from "./ai-storage";
import { TaskPanelIcon } from "./TaskPanelIcon";
import { PersonalAgentTaskMode } from "./PersonalAgentTaskMode";
import {
  addPersonalAgentTask,
  draftAvailableDependencies,
  draftParentKeys,
  draftReadyLeafTasks,
  newPersonalAgentDraft,
  nextConversation,
  personalAgentApply,
  personalAgentBasis,
  personalAgentKey,
  receivePersonalAgentRun,
  restorePersonalAgentDraft,
  resolvePersonalAgentApply,
  togglePersonalAgentTask,
  type PersonalAgentDraft,
  type PersonalAgentMode,
  type PersonalAgentSnapshot,
  type PersonalAgentTask,
  type NextMessage,
} from "./personal-agent-model";

const PROJECT_SWATCH_VARS = [
  "var(--proj-1, var(--accent))",
  "var(--proj-2, var(--success))",
  "var(--proj-3, var(--dawn))",
];

export type UnifiedAgentMode = PersonalAgentMode | "task";

export interface PersonalAgentPanelProps {
  mode: UnifiedAgentMode;
  projectId?: string | undefined;
  taskId?: string | undefined;
  initialInput?: string | undefined;
  source?: AiSource | null | undefined;
  independentOnly?: boolean;
  defaultCreateProject?: boolean | undefined;
  portal?: boolean | undefined;
  onClose: () => void;
  onApplied?: (
    receipt: AiApplyReceipt,
    adoptedInput?: string,
  ) => void | Promise<void>;
  onChanged?: () => Promise<unknown> | void;
  onRefined?: (value: { title: string; notes: string }) => void;
  onOpenTask?: (id: string) => void;
  onOpenProject?: (id: string) => void;
  allowFocus?: boolean | undefined;
  onStartPomodoro?: (task: { id: string; title: string }) => void;
  onStartedPomodoro?: () => void;
  onScheduleToday?: (taskId: string) => void | Promise<void>;
  port?: typeof personalAgentStorage;
}

export function PersonalAgentPanel(props: PersonalAgentPanelProps) {
  if (props.mode === "task" && props.taskId) {
    return (
      <PersonalAgentTaskMode
        taskId={props.taskId}
        {...(props.portal ? { portal: true } : {})}
        allowFocus={Boolean(props.allowFocus)}
        onClose={props.onClose}
        {...(props.onChanged ? { onChanged: props.onChanged } : {})}
        {...(props.onRefined ? { onRefined: props.onRefined } : {})}
        {...(props.onStartPomodoro
          ? { onStartPomodoro: props.onStartPomodoro }
          : {})}
        {...(props.onStartedPomodoro
          ? { onStartedPomodoro: props.onStartedPomodoro }
          : {})}
      />
    );
  }
  return (
    <PersonalAgentWorkspacePanel
      {...props}
      mode={props.mode === "next" ? "next" : "decompose"}
    />
  );
}

function PersonalAgentWorkspacePanel({
  mode,
  projectId,
  initialInput,
  source: launchSource,
  independentOnly = false,
  defaultCreateProject = !independentOnly,
  onStartPomodoro,
  portal = false,
  onClose,
  onApplied,
  onOpenTask,
  onOpenProject,
  onScheduleToday,
  port = personalAgentStorage,
}: Omit<PersonalAgentPanelProps, "mode"> & { mode: PersonalAgentMode }) {
  const [activeMode, setActiveMode] = useState<PersonalAgentMode>(mode);
  const planningNewGoal = activeMode === "decompose" && !projectId;
  const ime = useImeSubmit();
  const coldIme = useImeSubmit();
  const [reply, setReply] = useState("");
  const [coldTitle, setColdTitle] = useState("");
  const [coldBusy, setColdBusy] = useState(false);
  const [localPick, setLocalPick] = useState(0);
  const [projectMeta, setProjectMeta] = useState<{
    names: Record<string, string>;
    colors: Record<string, string>;
    taskProjects: Record<string, string | null>;
  }>({ names: {}, colors: {}, taskProjects: {} });

  const panelRef = useRef<HTMLElement>(null),
    alive = useRef(false),
    key = useRef<string | null>(null),
    draftRef = useRef<PersonalAgentDraft | null>(null),
    busyRef = useRef(false),
    epoch = useRef(0),
    pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    polls = useRef(0),
    onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [snapshot, setSnapshot] = useState<PersonalAgentSnapshot | null>(null),
    [draft, setDraft] = useState<PersonalAgentDraft | null>(null),
    [clarifyAnswer, setClarifyAnswer] = useState(""),
    [editingGoal, setEditingGoal] = useState(false),
    [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set()),
    [schedulingId, setSchedulingId] = useState<string | null>(null),
    [scheduledIds, setScheduledIds] = useState<Set<string>>(() => new Set()),
    [working, setWorking] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [loading, setLoading] = useState(true),
    [stale, setStale] = useState(false);

  const fail = (e: unknown) => (e instanceof Error ? e.message : String(e));

  function update(next: PersonalAgentDraft, critical = false) {
    if (!key.current) throw Error("尚未确定个人账号作用域");
    if (critical) localStorage.setItem(key.current, JSON.stringify(next));
    draftRef.current = next;
    if (alive.current) setDraft(next);
    if (!critical)
      try {
        localStorage.setItem(key.current, JSON.stringify(next));
      } catch {
        if (alive.current)
          setError("本地存储空间不足，暂无法保存草稿备份。");
      }
    return next;
  }

  function stopPoll() {
    epoch.current++;
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollTimer.current = null;
  }

  async function checkScope() {
    if (!draftRef.current || (await port.scope()) !== draftRef.current.scopeKey)
      throw Error("账号已切换，请重新打开后再试。");
  }

  async function loadProjectMetadata() {
    try {
      const workRead = await personalTasks.read();
      if (!alive.current) return;
      const names: Record<string, string> = {};
      const colors: Record<string, string> = {};
      workRead.work.projects.forEach((p, idx) => {
        names[p.id] = p.name;
        colors[p.id] = PROJECT_SWATCH_VARS[idx % PROJECT_SWATCH_VARS.length]!;
      });
      const taskProjects: Record<string, string | null> = {};
      for (const task of workRead.work.tasks) {
        taskProjects[task.id] = task.projectId;
      }
      setProjectMeta({ names, colors, taskProjects });
    } catch {
      /* 测试环境或未配置本地任务时保持静默降级 */
    }
  }

  async function acknowledge(receipt: AiApplyReceipt) {
    await checkScope();
    const current = draftRef.current!;
    const scheduledToday = Boolean(current.pending?.scheduleToday);
    const createdProject = Boolean(receipt.projectId && !projectId);
    const adoptedInput = current.request?.input;
    update({ ...current, pending: null, receipt });
    window.dispatchEvent(new Event("praxis-lan-sync"));
    if (alive.current) {
      setNotice(
        receipt.undone
          ? "此批任务此前已撤销"
          : createdProject
            ? scheduledToday
              ? "已创建项目与任务，并已将第一步加入今日"
              : "已创建项目与任务"
            : scheduledToday
              ? "已创建任务，并已将第一步加入今日"
              : "已创建任务",
      );
      await onApplied?.(receipt, adoptedInput);
    }
  }

  function accept(run: AiRun) {
    const current = draftRef.current;
    if (!current) return;
    update(receivePersonalAgentRun(current, run));
    if (run.status === "ready") setEditingGoal(false);
  }

  async function poll(id: string, token: number) {
    try {
      if (++polls.current > 75)
        throw Error("生成耗时较长，请点「查询进度」或「停止」。");
      await checkScope();
      const run = await port.run(id);
      if (!alive.current || token !== epoch.current) return;
      accept(run);
      setError("");
      if (run.status === "running")
        pollTimer.current = setTimeout(() => void poll(id, token), 1200);
      else setWorking(false);
    } catch (e) {
      if (alive.current && token === epoch.current) {
        setWorking(false);
        setError(fail(e));
      }
    }
  }

  function readSnapshot(newGoal = false) {
    return port.read(projectId, {
      independentOnly,
      ...(newGoal ? { newProject: true, source: launchSource ?? null } : {}),
    });
  }

  async function loadMode(targetMode: PersonalAgentMode, seedInput?: string) {
    const forNewGoal = targetMode === "decompose" && !projectId;
    setLoading(true);
    setError("");
    setNotice("");
    setStale(false);
    stopPoll();
    const token = epoch.current;
    setLocalPick(0);
    setSnapshot(null);
    setDraft(null);
    draftRef.current = null;
    try {
      const fresh = await readSnapshot(forNewGoal);
      if (!alive.current || token !== epoch.current) return;
      setSnapshot(fresh);
      key.current = personalAgentKey(fresh, targetMode);
      const raw = localStorage.getItem(key.current),
        saved = restorePersonalAgentDraft(raw, fresh, targetMode);
      if (raw && !saved && targetMode !== "next") {
        setError("上次保存的草稿无法读取，请点「重新开始」。");
        return;
      }
      const effectiveSeed = launchSource?.rawText ?? seedInput;
      let initial =
        saved ??
        newPersonalAgentDraft(fresh, targetMode, effectiveSeed, {
          createProject: defaultCreateProject,
        });
      if (
        saved &&
        forNewGoal &&
        !saved.request &&
        !saved.run &&
        !saved.pending &&
        !saved.receipt
      ) {
        if (effectiveSeed?.trim()) {
          initial = {
            ...saved,
            input: effectiveSeed.trim(),
            createProject: defaultCreateProject,
          };
        } else {
          initial = { ...saved, createProject: defaultCreateProject };
        }
      }
      update(initial);
      if (
        initial.request &&
        personalAgentBasis(initial.request.context) !==
          personalAgentBasis(fresh.context)
      ) {
        setStale(true);
      }
      if (targetMode === "next" && !independentOnly && !projectId)
        void loadProjectMetadata();
    } catch (e) {
      if (alive.current && token === epoch.current) setError(fail(e));
    } finally {
      if (alive.current && token === epoch.current) setLoading(false);
    }
  }

  useEffect(() => {
    setActiveMode(mode);
    alive.current = true;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    void loadMode(mode, initialInput);
    // Local suggestions and actions remain usable while the model is offline.
    let disposed = false;
    setEnabled(null);
    void port.status().then(
      (service) => { if (!disposed) setEnabled(service.enabled); },
      () => { if (!disposed) setEnabled(false); },
    );
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector(
          ".date-picker-popover,.task-action-popover,dialog[open]",
        )
      )
        return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      disposed = true;
      alive.current = false;
      stopPoll();
      window.removeEventListener("keydown", onKey);
      if (
        previous &&
        previous.isConnected &&
        panelRef.current?.contains(document.activeElement)
      ) {
        previous.focus();
      }
    };
  }, [mode, projectId, initialInput, launchSource?.id, launchSource?.version, defaultCreateProject, independentOnly]);

  async function switchPanelMode(targetMode: PersonalAgentMode, seedInput?: string) {
    if (working || coldBusy || loading || schedulingId) return;
    setActiveMode(targetMode);
    await loadMode(targetMode, seedInput);
  }

  async function generate(overrideInput?: string, conversation?: NextMessage[]) {
    if (busyRef.current || !draftRef.current || !snapshot) return;
    const current = draftRef.current;
    if (current.pending || current.receipt) return;
    busyRef.current = true;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      await checkScope();
      if (activeMode === "decompose" && !planningNewGoal && !snapshot.canDecompose)
        throw Error(
          snapshot.facts.truncated
            ? "当前项目任务超过 100 项，建议拆分后再使用拆成步骤。"
            : "请先恢复项目为进行中再拆解。",
        );
      if (projectId && !snapshot.context.project)
        throw Error("当前项目已不可见，请关闭后重新打开。");
      const unresolved =
        !overrideInput &&
        !!current.request &&
        (!current.run || current.run.status === "running");
      const fresh = unresolved
        ? snapshot
        : await readSnapshot(planningNewGoal);
      if (fresh.scopeKey !== current.scopeKey)
        throw Error("账号已变化，请重新打开。");
      const nextInput = (overrideInput ?? current.input).trim();
      const request = unresolved
        ? current.request!
        : {
            id: crypto.randomUUID(),
            mode:
              activeMode === "next" ? ("resume" as const) : ("decompose" as const),
            input: nextInput,
            constraints:
              activeMode === "next"
                ? "结合先前对话和用户最新要求，从当前可执行任务中推荐一项，考虑截止日期。若没有合适的任务，问一个简短问题。不新建或修改任务，回复中不出现 ID 或系统术语。"
                : planningNewGoal && independentOnly
                  ? "把每件杂事各整理成一项独立、简短的行动，保留用户明确给出的日期。不增加无关任务、前置依赖或子任务。"
                  : planningNewGoal
                  ? "用自然简洁的助理口吻把想法整理成清晰可执行的步骤（简单事项给平铺任务，较复杂目标给两级结构与依赖），并给出简短的项目名称；不配置估时或奖励，文字中不要出现任务ID或系统术语。"
                  : "用自然简洁的助理口吻拆成两级或平铺任务与依赖；不配置估时或奖励，文字中不要出现任务ID或系统术语。",
            context: fresh.context,
          };
      if (!request.input || request.input.length > 8000)
        throw Error("请先填写项目目标。");
      if (!unresolved) {
        if (activeMode === "decompose" && key.current && current.request)
          localStorage.setItem(
            key.current + ":history:" + current.request.id,
            JSON.stringify(current),
          );
        setSnapshot(fresh);
        setStale(false);
        setExpandedIds(new Set());
        update(
          {
            ...current,
            input: overrideInput ?? current.input,
            ...(conversation ? { conversation } : {}),
            request,
            run: null,
            tasks: [],
            firstStepTaskId: null,
          },
          true,
        );
        if (conversation) setReply("");
      }
      stopPoll();
      polls.current = 0;
      const token = epoch.current;
      const run = await port.generate(request);
      if (!alive.current || token !== epoch.current) return;
      accept(run);
      if (run.status === "running")
        pollTimer.current = setTimeout(() => void poll(run.id, token), 1000);
      else setWorking(false);
    } catch (e) {
      if (alive.current) {
        if (
          e instanceof AiGatewayError &&
          ([400, 401, 403, 413, 429].includes(e.status) ||
            ["AI_DISABLED", "AI_NOT_CONFIGURED"].includes(e.code))
        )
          update({ ...draftRef.current!, request: null, run: null });
        setWorking(false);
        setError(fail(e));
      }
    } finally {
      busyRef.current = false;
    }
  }

  async function query() {
    if (!draftRef.current?.request || busyRef.current) return;
    stopPoll();
    polls.current = 0;
    setWorking(true);
    await poll(draftRef.current.request.id, epoch.current);
  }

  async function cancel() {
    const current = draftRef.current;
    if (!current?.request || busyRef.current) return;
    busyRef.current = true;
    stopPoll();
    setWorking(true);
    setError("");
    try {
      await checkScope();
      const run = await port.cancel(current.request.id);
      if (alive.current) accept(run);
    } catch (e) {
      if (alive.current) setError("停止失败：" + fail(e));
    } finally {
      busyRef.current = false;
      if (alive.current) setWorking(false);
    }
  }

  async function apply() {
    if (busyRef.current || !draftRef.current || activeMode !== "decompose") return;
    busyRef.current = true;
    setWorking(true);
    setError("");
    try {
      await checkScope();
      let current = draftRef.current;
      if (!current.pending) {
        const fresh = await readSnapshot(planningNewGoal);
        if (!planningNewGoal && !fresh.canDecompose)
          throw Error(
            fresh.facts.truncated
              ? "当前项目任务超过 100 项，请手动管理或拆分项目。"
              : "请先恢复项目为进行中再创建任务。",
          );
        if (fresh.scopeKey !== current.scopeKey)
          throw Error("账号已变化，请返回原账号。");
        if (
          !current.request ||
          personalAgentBasis(current.request.context) !==
            personalAgentBasis(fresh.context)
        ) {
          setStale(true);
          throw Error("日期或任务有变化，请重新生成后再创建。");
        }
        current = update(
          { ...current, pending: personalAgentApply(current) },
          true,
        );
      }
      await acknowledge(await resolvePersonalAgentApply(current, port));
    } catch (e) {
      const msg = fail(e);
      if (alive.current) {
        if (
          [
            "AI_STALE_PROJECT",
            "AI_INVALID_COMMAND",
            "AI_INVALID_DEPENDENCIES",
            "AI_ALREADY_APPLIED",
          ].includes(msg)
        ) {
          update({ ...draftRef.current!, pending: null });
          if (msg === "AI_STALE_PROJECT") setStale(true);
        }
        setError(msg);
      }
    } finally {
      busyRef.current = false;
      if (alive.current) setWorking(false);
    }
  }

  function startAgain() {
    if (!snapshot || !draftRef.current || working || draftRef.current.pending)
      return;
    try {
      if (key.current && draftRef.current.request)
        localStorage.setItem(
          key.current + ":history:" + draftRef.current.request.id,
          JSON.stringify(draftRef.current),
        );
      update(
        newPersonalAgentDraft(
          snapshot,
          activeMode,
          launchSource?.rawText,
          { createProject: defaultCreateProject },
        ),
      );
      setClarifyAnswer("");
      setEditingGoal(false);
      setExpandedIds(new Set());
      setStale(false);
      setNotice("");
      setError("");
    } catch (e) {
      setError(fail(e));
    }
  }

  function answerAndRegenerate() {
    const answer = clarifyAnswer.trim();
    if (!answer || !draftRef.current || working) return;
    const combined = `${draftRef.current.input.trim()}\n补充条件：${answer}`.slice(
      0,
      8000,
    );
    setClarifyAnswer("");
    void generate(combined);
  }

  async function scheduleNextTask(taskId: string) {
    if (!onScheduleToday || schedulingId || working) return;
    setSchedulingId(taskId);
    setError("");
    try {
      await checkScope();
      await onScheduleToday(taskId);
      if (alive.current) {
        setScheduledIds((prev) => new Set([...prev, taskId]));
        setNotice("已加入今日");
      }
      try {
        const refreshed = await readSnapshot();
        if (alive.current) {
          setSnapshot(refreshed);
          if (!independentOnly && !projectId) void loadProjectMetadata();
        }
      } catch {
        /* 安排已写入，忽略刷新波动 */
      }
    } catch (e) {
      if (alive.current) setError(fail(e));
    } finally {
      if (alive.current) setSchedulingId(null);
    }
  }

  async function handleColdCreate() {
    const trimmed = coldTitle.trim();
    if (!trimmed || coldBusy || working || coldIme.blocked()) return;
    setColdBusy(true);
    setError("");
    setNotice("");
    try {
      await checkScope();
      const base = await personalTasks.read();
      const taskId = crypto.randomUUID();
      await personalTasks.create(base, {
        taskId,
        title: trimmed,
        notes: "",
        deadline: null,
        projectId: projectId ?? null,
      });
      // A failed second write must never offer to create the same task again.
      if (alive.current) {
        setColdTitle("");
        setNotice("已创建任务");
      }
      window.dispatchEvent(new Event("praxis-lan-sync"));
      if (onScheduleToday) {
        await onScheduleToday(taskId);
        if (alive.current) {
          setScheduledIds((prev) => new Set([...prev, taskId]));
        }
      }
      if (alive.current && onScheduleToday) setNotice("已创建任务并加入今日");
      const refreshed = await readSnapshot();
      if (alive.current) {
        setSnapshot(refreshed);
        setLocalPick(0);
        if (!independentOnly && !projectId) void loadProjectMetadata();
      }
    } catch (e) {
      if (alive.current) setError(fail(e));
    } finally {
      if (alive.current) setColdBusy(false);
    }
  }

  const unresolved =
    !!draft?.request && (!draft.run || draft.run.status === "running");
  const locked =
    loading || working || !!draft?.pending || !!draft?.receipt || unresolved;
  const source = draft?.request?.context ?? snapshot?.context;
  const run = draft?.run;
  const tasks = draft?.tasks ?? [];
  const selected = tasks.filter((t) => t.selected);
  const selectedParents = draftParentKeys(tasks, true);
  const creatingProject = planningNewGoal && Boolean(draft?.createProject);
  const allowDependencies = Boolean(projectId) || creatingProject;
  const readyLeaves = allowDependencies
    ? draftReadyLeafTasks(tasks)
    : tasks.filter((t) => t.selected && !selectedParents.has(t.key));
  const chosenFirstStep =
    readyLeaves.find((t) => t.id === draft?.firstStepTaskId) ??
    readyLeaves[0] ??
    null;
  const willScheduleToday = Boolean(
    draft?.addFirstStepToToday && chosenFirstStep,
  );
  const rootTasks = tasks.filter((t) => t.parentKey === null);
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const hasDraftResult =
    activeMode === "decompose" && !!run?.proposal && tasks.length > 0;

  const patchDraft = (change: Partial<PersonalAgentDraft>) => {
    try {
      update({ ...draftRef.current!, ...change });
    } catch (e) {
      setError(fail(e));
    }
  };

  const patchTasks = (nextTasks: PersonalAgentTask[]) => {
    const nextReady = draftReadyLeafTasks(nextTasks);
    const keepFirst = nextReady.some(
      (t) => t.id === draftRef.current?.firstStepTaskId,
    );
    patchDraft({
      tasks: nextTasks,
      firstStepTaskId: keepFirst
        ? draftRef.current!.firstStepTaskId
        : (nextReady[0]?.id ?? null),
    });
  };

  const patchTask = (
    id: string,
    change: Partial<PersonalAgentDraft["tasks"][number]>,
  ) => {
    patchTasks(
      draftRef.current!.tasks.map((t) =>
        t.id === id ? { ...t, ...change } : t,
      ),
    );
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const isTaskToday = (taskId: string) => {
    const contextTask = snapshot?.context.tasks.find((t) => t.id === taskId);
    return (
      scheduledIds.has(taskId) ||
      (snapshot?.context.date != null &&
        contextTask?.executionDate === snapshot.context.date)
    );
  };

  const renderNextTaskActions = (taskId: string) => {
    const task = snapshot?.context.tasks.find((item) => item.id === taskId);
    if (!onScheduleToday && !onStartPomodoro) return null;
    const alreadyToday = isTaskToday(taskId);
    return (
      <div className="pa-next-actions">
        {task && onStartPomodoro && (
          <button
            type="button"
            className="pa-btn pa-btn-primary"
            disabled={working || schedulingId !== null}
            onClick={() => onStartPomodoro({ id: task.id, title: task.title })}
          >
            开始专注
          </button>
        )}
        {alreadyToday ? (
          <span className="pa-today-tag">已在今日</span>
        ) : onScheduleToday && (
          <button
            type="button"
            className="pa-btn pa-next-add-btn"
            disabled={working || schedulingId !== null}
            onClick={() => void scheduleNextTask(taskId)}
          >
            {schedulingId === taskId ? "加入中…" : "+ 加入今日"}
          </button>
        )}
      </div>
    );
  };

  const renderTaskRow = (t: PersonalAgentTask, isChild: boolean) => {
    const isParent = selectedParents.has(t.key);
    const availableDeps = draftAvailableDependencies(tasks, t.id);
    const children = isChild ? [] : tasks.filter((c) => c.parentKey === t.key);
    const selectedChildCount = children.filter((c) => c.selected).length;
    const expanded = expandedIds.has(t.id);
    const hasMeta = Boolean(
      t.notes.trim() || t.deadline || t.dependsOn.length > 0,
    );

    return (
      <fieldset
        key={t.id}
        data-task-key={t.key}
        disabled={locked}
        className={[
          "pa-item step-draft",
          isChild ? "is-child" : isParent ? "is-phase" : "is-root",
          !t.selected ? "is-muted" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="pa-item-main">
          <input
            type="checkbox"
            className="pa-check"
            aria-label={`选择 ${t.title || t.key}`}
            checked={t.selected}
            onChange={(e) =>
              patchTasks(
                togglePersonalAgentTask(
                  draftRef.current!.tasks,
                  t.id,
                  e.target.checked,
                ),
              )
            }
          />
          <span className="pa-step-badge num">{t.key}</span>
          <input
            className="pa-title-input"
            aria-label="任务标题"
            placeholder={isChild ? "填写具体子任务…" : "填写阶段或任务名称…"}
            value={t.title}
            maxLength={300}
            onChange={(e) => patchTask(t.id, { title: e.target.value })}
          />
          <div className="pa-item-tools">
            {isParent && (
              <span className="tag-pill iris">
                {selectedChildCount} 子任务
              </span>
            )}
            {t.deadline && !expanded && (
              <span className="tag-pill num">{t.deadline.slice(5)}</span>
            )}
            {!isChild && !draft?.receipt && (
              <button
                type="button"
                className="pa-icon-btn"
                title="为此项添加子任务"
                aria-label="+ 为此项添加子任务"
                disabled={locked || tasks.length >= AI_MAX_TASKS}
                onClick={() => {
                  const next = addPersonalAgentTask(
                    draftRef.current!.tasks,
                    t.key,
                  );
                  patchTasks(next);
                }}
              >
                + 子任务
              </button>
            )}
            <button
              type="button"
              className={`pa-icon-btn${expanded || hasMeta ? " is-active" : ""}`}
              aria-expanded={expanded}
              onClick={() => toggleExpand(t.id)}
            >
              {expanded ? "收起" : "详情"}
            </button>
          </div>
        </div>

        {allowDependencies && !isParent && t.selected && t.dependsOn.length > 0 && !expanded && (
          <div className="pa-inline-deps">
            {t.dependsOn.map((depKey) => {
              const dep = byKey.get(depKey);
              return (
                <span className="pa-dep-chip" key={depKey}>
                  <span>
                    前置：{depKey}
                    {dep?.title ? ` ${dep.title}` : ""}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除前置依赖 ${depKey}`}
                    disabled={locked}
                    onClick={() =>
                      patchTask(t.id, {
                        dependsOn: t.dependsOn.filter((k) => k !== depKey),
                      })
                    }
                  >
                    <TaskPanelIcon name="close" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {expanded && (
          <div className="pa-item-detail">
            <div className="pa-detail-row">
              <textarea
                aria-label="说明（可选）"
                placeholder="补充说明或完成标准（选填）"
                value={t.notes}
                maxLength={4000}
                rows={2}
                onChange={(e) => patchTask(t.id, { notes: e.target.value })}
              />
              <input
                aria-label="截止日期（可选）"
                title="截止日期（可选）"
                type="date"
                className="pa-date-input"
                value={t.deadline ?? ""}
                onChange={(e) =>
                  patchTask(t.id, { deadline: e.target.value || null })
                }
              />
            </div>
            {allowDependencies && !isParent && t.selected && (
              <div className="pa-detail-deps">
                {t.dependsOn.map((depKey) => {
                  const dep = byKey.get(depKey);
                  return (
                    <span className="pa-dep-chip" key={depKey}>
                      <span>
                        前置：{depKey}
                        {dep?.title ? ` ${dep.title}` : ""}
                      </span>
                      <button
                        type="button"
                        aria-label={`移除前置依赖 ${depKey}`}
                        disabled={locked}
                        onClick={() =>
                          patchTask(t.id, {
                            dependsOn: t.dependsOn.filter((k) => k !== depKey),
                          })
                        }
                      >
                        <TaskPanelIcon name="close" />
                      </button>
                    </span>
                  );
                })}
                {availableDeps.length > 0 && (
                  <select
                    aria-label={`为 ${t.key} 添加前置依赖`}
                    className="pa-dep-select"
                    value=""
                    disabled={locked}
                    onChange={(e) => {
                      const depKey = e.target.value;
                      if (!depKey) return;
                      patchTask(t.id, {
                        dependsOn: [...t.dependsOn, depKey],
                      });
                    }}
                  >
                    <option value="">+ 添加前置依赖…</option>
                    {availableDeps.map((candidate) => (
                      <option key={candidate.key} value={candidate.key}>
                        {candidate.key} {candidate.title || "未命名步骤"}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>
        )}

        {!isChild && children.length > 0 && (
          <div className="pa-subtask-tree">
            {children.map((child) => renderTaskRow(child, true))}
          </div>
        )}
      </fieldset>
    );
  };

  const savedProposal =
    activeMode === "next" && !stale && run?.status === "ready"
      ? run.proposal
      : null;
  const proposal =
    savedProposal?.suggestedTaskId &&
    !snapshot?.context.personal?.candidateTaskIds?.includes(
      savedProposal.suggestedTaskId,
    )
      ? null
      : savedProposal;
  const localSuggestion =
    snapshot?.suggestions[localPick] ?? snapshot?.suggestions[0];
  const suggestedId = proposal
    ? proposal.suggestedTaskId
    : localSuggestion?.taskId;
  const suggestedTask = snapshot?.context.tasks.find(
    (task) => task.id === suggestedId,
  );
  const nextText = proposal
    ? [
        ...new Set(
          [proposal.summary, proposal.nextAction, proposal.question]
            .map(cleanAiProse)
            .filter((line) => line && line !== suggestedTask?.title),
        ),
      ].join("\n")
    : localSuggestion?.reason ?? "";
  const history = stale ? [] : draft?.conversation ?? [];
  const latestMessage = history.at(-1);

  const candidateIds = snapshot?.context.personal?.candidateTaskIds ?? [];
  const candidatePool = candidateIds
    .map((id) => snapshot?.context.tasks.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t));
  const unscheduledCandidates = candidatePool.filter(
    (t) =>
      t.id !== suggestedId &&
      (!t.executionDate || t.executionDate !== snapshot?.context.date),
  );
  const candidateRows = (
    unscheduledCandidates.length > 0
      ? unscheduledCandidates
      : candidatePool.filter((t) => t.id !== suggestedId)
  ).slice(0, 4);

  function sendReply(message = reply) {
    if (!message.trim() || !enabled || locked || ime.blocked() || schedulingId)
      return;
    const previous = [suggestedTask?.title, nextText]
      .filter(Boolean)
      .join("\n");
    const turn = nextConversation(history, previous, message);
    void generate(turn.input, turn.messages);
  }

  const drawer = (
    <aside
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label="行动助手"
      className={[
        "personal-agent right-pane",
        activeMode === "next" ? "pa-next-drawer" : "pa-decompose-drawer",
        portal ? "is-portal" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="pa-shell">
        <header className="pa-header">
          <div className="pa-header-title">
            <span className="pa-header-mark" aria-hidden="true">
              <TaskPanelIcon name="spark" />
            </span>
            <h2>
              {independentOnly ? "杂事助手" : planningNewGoal
                ? "整理成计划"
                : activeMode === "decompose"
                  ? "拆成步骤"
                  : "现在做什么"}
            </h2>
            {!planningNewGoal && snapshot?.context.project?.name && (
              <span className="pa-project-pill">
                {snapshot.context.project.name}
              </span>
            )}
          </div>
          <div className="pa-header-actions">
            {mode === "next" && activeMode === "decompose" && !projectId && !independentOnly && (
              <button
                type="button"
                className="pa-icon-btn"
                disabled={working}
                onClick={() => void switchPanelMode("next")}
              >
                返回建议
              </button>
            )}
            <button
              type="button"
              className="pa-close"
              aria-label="关闭行动助手"
              title="收起助手"
              onClick={onClose}
            >
              <TaskPanelIcon name="close" />
            </button>
          </div>
        </header>

        {(projectId || independentOnly) && !draft?.receipt && !draft?.pending && (
          <div className="pa-mode-switch" role="tablist" aria-label="行动助手模式">
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "decompose"}
              className={activeMode === "decompose" ? "is-active" : ""}
              disabled={working || loading || coldBusy || schedulingId !== null}
              onClick={() => {
                if (activeMode !== "decompose") void switchPanelMode("decompose");
              }}
            >
              {independentOnly ? "整理杂事" : "拆成步骤"}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "next"}
              className={activeMode === "next" ? "is-active" : ""}
              disabled={working || loading || coldBusy || schedulingId !== null}
              onClick={() => {
                if (activeMode !== "next") void switchPanelMode("next");
              }}
            >
              现在做什么
            </button>
          </div>
        )}

        <div className="pa-body">
          {loading && (
            <p className="pa-status" role="status">
              正在读取…
            </p>
          )}
          {notice && !draft?.receipt && (
            <p className="pa-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="pa-error" role="alert">
              {feedbackMessage(error)}
            </p>
          )}

          {activeMode === "next" && snapshot && (
            <div className="pa-next-view">
              {latestMessage?.role === "user" && (
                <p className="pa-user-message" aria-label="你的要求">
                  {latestMessage.text}
                </p>
              )}

              <section
                className="pa-next-hero"
                aria-label="下一步建议"
                aria-live="polite"
              >
                <div className="pa-next-head">
                  <span className="pa-next-kicker">{proposal ? "AI 建议" : "推荐先做"}</span>
                  {snapshot.suggestions.length > 1 &&
                    !proposal &&
                    !unresolved && (
                      <button
                        type="button"
                        className="pa-next-swap"
                        disabled={schedulingId !== null}
                        onClick={() =>
                          setLocalPick(
                            (n) => (n + 1) % snapshot.suggestions.length,
                          )
                        }
                      >
                        换一个
                      </button>
                    )}
                </div>

                {unresolved ? (
                  <div className="pa-running-bar">
                    <span role="status">
                      {working ? "正在调整建议…" : "上次调整还没有返回结果。"}
                    </span>
                    {!working && (
                      <button
                        type="button"
                        className="pa-btn"
                        onClick={() => void generate()}
                      >
                        重试
                      </button>
                    )}
                    <button
                      type="button"
                      className="pa-btn pa-btn-ghost"
                      disabled={busyRef.current}
                      onClick={() => void cancel()}
                    >
                      停止
                    </button>
                  </div>
                ) : suggestedTask || nextText ? (
                  <div className="pa-ai-pick-card">
                    {suggestedTask &&
                      (onOpenTask ? (
                        <button
                          type="button"
                          className="pa-next-title"
                          onClick={() => onOpenTask(suggestedTask.id)}
                        >
                          {suggestedTask.title}
                        </button>
                      ) : (
                        <h3 className="ai-task-name pa-ai-pick-task">
                          {suggestedTask.title}
                        </h3>
                      ))}
                    {(nextText || suggestedTask?.deadlineDate) && (
                      <div className="pa-next-meta">
                        {nextText && (
                          <p className="ai-reason pa-ai-pick-summary">
                            {nextText}
                          </p>
                        )}
                        {suggestedTask?.deadlineDate && (
                          <small className="pa-deadline-note num">
                            截止 {suggestedTask.deadlineDate}
                          </small>
                        )}
                      </div>
                    )}
                    {suggestedTask && renderNextTaskActions(suggestedTask.id)}
                  </div>
                ) : (
                  <div className="pa-cold-start">
                    <p className="ai-reason pa-empty">
                      目前没有可直接开始的任务，写下一件此刻想做的事：
                    </p>
                    <form
                      className="ai-chat-row pa-cold-form"
                      aria-label="快速创建任务"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleColdCreate();
                      }}
                    >
                      <input
                        aria-label="写下想做的事"
                        placeholder="写下你现在想做的一件事…"
                        value={coldTitle}
                        maxLength={300}
                        disabled={coldBusy}
                        onCompositionStart={coldIme.onCompositionStart}
                        onCompositionEnd={coldIme.onCompositionEnd}
                        onKeyDown={coldIme.onKeyDown}
                        onChange={(e) => setColdTitle(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="pa-btn pa-btn-primary pa-cold-submit"
                        disabled={coldBusy || !coldTitle.trim()}
                      >
                        {coldBusy ? "创建中…" : onScheduleToday ? "加入今日" : "创建"}
                      </button>
                    </form>
                    {!projectId && !independentOnly && (
                      <button
                        type="button"
                        className="pa-btn pa-cold-decompose"
                        disabled={coldBusy}
                        onClick={() => void switchPanelMode("decompose", coldTitle || undefined)}
                      >
                        把想法整理成计划
                      </button>
                    )}
                  </div>
                )}

                {run?.status === "failed" && (
                  <p className="pa-error" role="alert">
                    {run.error?.message ?? "调整失败，请重试。"}
                  </p>
                )}
                {run?.status === "cancelled" && (
                  <p className="pa-muted-hint" role="status">
                    已停止调整。
                  </p>
                )}
              </section>

              {enabled && suggestedTask && !unresolved && !reply.trim() && (
                <div className="pa-shortcuts" role="group" aria-label="请 AI 帮忙">
                  {([
                    ["只有 10 分钟", "我只有 10 分钟。选一件能推进的事，告诉我这 10 分钟具体做到哪一步。"],
                    ["帮我开个头", "就这件事，给我一个两分钟内能动手的具体动作和停止条件。"],
                  ] as const).map(([label, prompt]) => (
                    <button
                      key={label}
                      type="button"
                      className="chip-btn"
                      disabled={locked || schedulingId !== null}
                      onClick={() => sendReply(prompt)}
                    >
                      <TaskPanelIcon name="spark" />
                      {label}
                    </button>
                  ))}
                </div>
              )}

              {(localSuggestion || proposal?.question) &&
                (enabled ? (
                  <form
                    className="ai-chat-row pa-next-chat"
                    aria-label="对话调整建议"
                    onSubmit={(event) => {
                      event.preventDefault();
                      sendReply();
                    }}
                  >
                    <input
                      aria-label="调整建议"
                      placeholder="告诉 AI 你的时间或困难…"
                      value={reply}
                      maxLength={2000}
                      disabled={locked || schedulingId !== null}
                      onCompositionStart={ime.onCompositionStart}
                      onCompositionEnd={ime.onCompositionEnd}
                      onKeyDown={ime.onKeyDown}
                      onChange={(event) => setReply(event.target.value)}
                    />
                    <button
                      type="submit"
                      className="pa-chat-submit"
                      disabled={
                        locked || schedulingId !== null || !reply.trim()
                      }
                    >
                      发送
                    </button>
                  </form>
                ) : (
                  enabled === false && !loading && (
                    <p className="pa-muted-hint">
                      连接 AI 后可按当前状态调整建议。
                    </p>
                  )
                ))}

              {candidateRows.length > 0 && (
                <details className="pa-candidates">
                  <summary className="section-label">
                    <span>
                      {unscheduledCandidates.length > 0
                        ? "待安排候选"
                        : "其他候选"}
                    </span>
                    <span className="num">{candidateRows.length}</span>
                  </summary>
                  <div className="pa-candidate-list">
                    {candidateRows.map((c) => {
                      const resolvedProjectId =
                        projectId ?? projectMeta.taskProjects[c.id] ?? null;
                      const projectName = resolvedProjectId
                        ? (projectMeta.names[resolvedProjectId] ??
                          snapshot.context.project?.name ??
                          null)
                        : null;
                      const swatchColor = resolvedProjectId
                        ? (projectMeta.colors[resolvedProjectId] ??
                          PROJECT_SWATCH_VARS[0])
                        : null;
                      const alreadyToday = isTaskToday(c.id);

                      return (
                        <div className="pa-candidate-row" key={c.id}>
                          <div className="pa-candidate-main">
                            {onOpenTask ? (
                              <button
                                type="button"
                                className="pa-candidate-title"
                                onClick={() => onOpenTask(c.id)}
                              >
                                {c.title}
                              </button>
                            ) : (
                              <div className="pa-candidate-title-text">
                                {c.title}
                              </div>
                            )}
                            <span className="pa-candidate-source">
                              {projectName ? (
                                <>
                                  <span
                                    className="proj-swatch"
                                    style={{
                                      background: swatchColor ?? undefined,
                                    }}
                                    aria-hidden="true"
                                  />
                                  <span>{projectName}</span>
                                </>
                              ) : (
                                <span>独立杂事</span>
                              )}
                            </span>
                          </div>
                          {onScheduleToday && (
                            <div className="pa-candidate-action">
                              {alreadyToday ? (
                                <span className="pa-today-tag">已在今日</span>
                              ) : (
                                <button
                                  type="button"
                                  className="chip-btn"
                                  disabled={working || schedulingId !== null}
                                  onClick={() => void scheduleNextTask(c.id)}
                                >
                                  {schedulingId === c.id ? "加入中…" : "+ 今日"}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          )}

          {activeMode === "decompose" && draft && (
            <div className="pa-decompose-view">
              {hasDraftResult && !editingGoal && !draft.receipt ? (
                <div className="pa-goal-bar ai-well">
                  <span className="pa-goal-preview" title={draft.input}>
                    {draft.input}
                  </span>
                  {(!launchSource || stale) && (
                    <button
                      type="button"
                      className="pa-icon-btn"
                      disabled={locked || (stale && !enabled)}
                      onClick={() => stale ? void generate() : setEditingGoal(true)}
                    >
                      {stale ? "重新生成" : independentOnly ? "修改内容" : "修改目标"}
                    </button>
                  )}
                </div>
              ) : (
                !draft.receipt && (
                  <div className="pa-goal-editor ai-well">
                    <span className="pa-goal-label">
                      {launchSource
                        ? "待整理的原文"
                        : planningNewGoal
                          ? independentOnly ? "写下几件杂事" : "想法或目标"
                          : "阶段目标"}
                    </span>
                    <textarea
                      aria-label={independentOnly ? "杂事内容" : "项目目标"}
                      placeholder={
                        planningNewGoal
                          ? independentOnly ? "例如：取快递、约洗牙、给猫买粮…" : "写下模糊想法或想实现的目标，整理成可执行步骤…"
                          : "写下这一阶段想推进的目标，自动拆成清晰步骤…"
                      }
                      rows={3}
                      maxLength={8000}
                      value={draft.input}
                      readOnly={Boolean(launchSource)}
                      disabled={locked}
                      onChange={(e) => patchDraft({ input: e.target.value })}
                      onKeyDown={(e) => {
                        if (
                          (e.ctrlKey || e.metaKey) &&
                          e.key === "Enter" &&
                          enabled &&
                          !locked &&
                          draft.input.trim()
                        ) {
                          e.preventDefault();
                          void generate();
                        }
                      }}
                    />
                    <div className="pa-goal-actions">
                      {unresolved ? (
                        <>
                          <span className="pa-muted-hint" role="status">
                            {working ? "正在整理步骤…" : "结果待确认"}
                          </span>
                          <button
                            type="button"
                            className="pa-btn"
                            disabled={working}
                            onClick={() => void query()}
                          >
                            查询进度
                          </button>
                          <button
                            type="button"
                            className="pa-btn pa-btn-ghost"
                            disabled={busyRef.current}
                            onClick={() => void cancel()}
                          >
                            停止
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="pa-btn pa-btn-primary"
                            disabled={
                              !enabled ||
                              working ||
                              !!draft.pending ||
                              !!draft.receipt ||
                              (!planningNewGoal && !snapshot?.canDecompose) ||
                              !draft.input.trim()
                            }
                            onClick={() => void generate()}
                          >
                            {planningNewGoal
                              ? independentOnly ? "生成杂事草稿" : "整理成步骤草稿"
                              : "生成步骤草稿"}
                          </button>
                          {editingGoal && hasDraftResult && (
                            <button
                              type="button"
                              className="pa-btn pa-btn-ghost"
                              disabled={working}
                              onClick={() => setEditingGoal(false)}
                            >
                              取消
                            </button>
                          )}
                          {enabled === false && !loading && (
                            <span className="pa-muted-hint">
                              AI 暂不可用，可先手动添加任务。
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )
              )}

              {!planningNewGoal && snapshot && !snapshot.canDecompose && (
                <p className="pa-warn" role="status">
                  {snapshot.facts.truncated
                    ? "当前项目任务超过 100 项，请手动管理或拆分成子项目。"
                    : "项目当前未处于进行中状态，暂不可拆解。"}
                </p>
              )}

              {run?.status === "failed" && (
                <p className="pa-error" role="alert">
                  {run.error?.message ?? "生成失败，请重试。"}
                </p>
              )}
              {run?.status === "cancelled" && (
                <p className="pa-muted-hint" role="status">
                  已停止生成
                </p>
              )}

              {run?.proposal?.question && !draft.receipt && (
                <div className="pa-clarify-card" role="status">
                  <p className="pa-clarify-q">
                    {cleanAiProse(run.proposal.question)}
                  </p>
                  <div className="ai-chat-row pa-clarify-row">
                    <input
                      aria-label="补充回答"
                      placeholder="简单回答一句即可继续拆解…"
                      value={clarifyAnswer}
                      disabled={working}
                      onChange={(e) => setClarifyAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          answerAndRegenerate();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="pa-btn pa-btn-primary"
                      disabled={working || !enabled || !clarifyAnswer.trim()}
                      onClick={answerAndRegenerate}
                    >
                      补充并重新生成
                    </button>
                  </div>
                </div>
              )}

              {run?.proposal && tasks.length > 0 && (
                <section className="pa-draft" aria-label="AI生成内容">
                  {planningNewGoal && !draft.receipt && (
                    <label className="pa-create-project-toggle">
                      <input
                        type="checkbox"
                        checked={draft.createProject}
                        disabled={locked}
                        onChange={(e) =>
                          patchDraft({ createProject: e.target.checked })
                        }
                      />
                      <span>归入新建项目</span>
                    </label>
                  )}
                  {creatingProject && (
                    <div className="pa-project-hero">
                      <input
                        className="pa-project-name"
                        aria-label="项目名称"
                        placeholder="项目名称"
                        required
                        maxLength={120}
                        disabled={locked}
                        value={draft.projectName}
                        onChange={(e) =>
                          patchDraft({ projectName: e.target.value })
                        }
                      />
                      <input
                        className="pa-project-outcome"
                        aria-label="预期成果（可选）"
                        placeholder="预期成果（可选）"
                        maxLength={2000}
                        disabled={locked}
                        value={draft.projectOutcome}
                        onChange={(e) =>
                          patchDraft({ projectOutcome: e.target.value })
                        }
                      />
                    </div>
                  )}

                  {run.proposal.summary && !draft.receipt && (
                    <p className="pa-summary">{run.proposal.summary}</p>
                  )}

                  {run.proposal.suggestedTaskId && (
                    <div className="pa-reuse-bar">
                      <span>已有相似任务可直接推进：</span>
                      <button
                        type="button"
                        className="pa-icon-btn is-active"
                        onClick={() => {
                          onClose();
                          onOpenTask?.(run.proposal!.suggestedTaskId!);
                        }}
                      >
                        {source?.tasks.find(
                          (t) => t.id === run.proposal?.suggestedTaskId,
                        )?.title ?? "查看任务"}
                      </button>
                    </div>
                  )}

                  {stale && (
                    <p className="pa-warn" role="alert">
                      {draft.pending
                        ? "数据有更新，请点下方按钮核对原创建结果。"
                        : "日期或任务有变化，请重新生成后再创建。"}
                    </p>
                  )}

                  <div className="pa-tree">
                    {rootTasks.map((t) => renderTaskRow(t, false))}
                  </div>

                  {!draft.receipt && (
                    <button
                      type="button"
                      className="pa-add-root"
                      disabled={locked || tasks.length >= AI_MAX_TASKS}
                      onClick={() =>
                        patchTasks(
                          addPersonalAgentTask(draftRef.current!.tasks, null),
                        )
                      }
                    >
                      + 添加步骤
                    </button>
                  )}
                </section>
              )}
            </div>
          )}
        </div>

        {activeMode === "decompose" && draft && (hasDraftResult || draft.receipt) && (
          <footer className="pa-footer">
            {draft.receipt ? (
              <div className="pa-receipt-bar">
                <span className="pa-receipt-ok" role="status">
                  <TaskPanelIcon name="check" />
                  <span>
                    {notice || `已创建 ${draft.receipt.taskIds.length} 项任务`}
                  </span>
                </span>
                <div className="pa-footer-btns">
                  <button
                    type="button"
                    className="pa-btn pa-btn-ghost"
                    disabled={working}
                    onClick={startAgain}
                  >
                    {independentOnly ? "继续整理杂事" : "继续拆新目标"}
                  </button>
                  {creatingProject && draft.receipt.projectId && onOpenProject ? (
                    <button
                      type="button"
                      className="pa-btn pa-btn-primary"
                      onClick={() => onOpenProject(draft.receipt!.projectId!)}
                    >
                      打开新项目
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pa-btn pa-btn-primary"
                      onClick={onClose}
                    >
                      完成
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {readyLeaves.length > 0 && (
                  <div className="pa-today-row">
                    <label className="pa-today-toggle">
                      <input
                        type="checkbox"
                        checked={draft.addFirstStepToToday}
                        disabled={locked}
                        onChange={(e) =>
                          patchDraft({
                            addFirstStepToToday: e.target.checked,
                            firstStepTaskId:
                              draft.firstStepTaskId ??
                              readyLeaves[0]?.id ??
                              null,
                          })
                        }
                      />
                      <span>把第一步加入今日安排</span>
                    </label>
                    {draft.addFirstStepToToday &&
                      (readyLeaves.length === 1 ? (
                        <span className="pa-today-chip">
                          将安排：{chosenFirstStep?.key}{" "}
                          {chosenFirstStep?.title || "未命名步骤"}
                        </span>
                      ) : (
                        <select
                          aria-label="加入今日的第一步"
                          className="pa-today-select"
                          value={chosenFirstStep?.id ?? ""}
                          disabled={locked}
                          onChange={(e) =>
                            patchDraft({ firstStepTaskId: e.target.value })
                          }
                        >
                          {readyLeaves.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.key} {item.title || "未命名步骤"}
                            </option>
                          ))}
                        </select>
                      ))}
                  </div>
                )}
                <div className="pa-footer-actions">
                  <button
                    type="button"
                    className="pa-btn pa-btn-ghost"
                    disabled={working || !!draft.pending}
                    onClick={startAgain}
                  >
                    重新开始
                  </button>
                  <button
                    type="button"
                    className="pa-btn pa-btn-primary"
                    disabled={
                      working ||
                      (stale && !draft.pending) ||
                      !port.canApply ||
                      (!selected.length && !draft.pending) ||
                      (creatingProject &&
                        !draft.projectName.trim() &&
                        !draft.pending) ||
                      run?.status !== "ready"
                    }
                    onClick={() => void apply()}
                  >
                    {draft.pending
                      ? "核对并重试创建"
                      : creatingProject
                        ? `确认创建项目与 ${selected.length} 项任务${willScheduleToday ? "（含第一步加入今日）" : ""}`
                        : `确认创建 ${selected.length} 项任务${willScheduleToday ? "（含第一步加入今日）" : ""}`}
                  </button>
                </div>
              </>
            )}
          </footer>
        )}
      </div>
    </aside>
  );
  return portal ? createPortal(drawer, document.body) : drawer;
}
