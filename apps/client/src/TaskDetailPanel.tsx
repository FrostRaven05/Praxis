import { feedbackMessage } from "./feedback-message";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  EditTask,
  TaskDetailEditor,
  calendarDate,
  deadlineFromLocal,
  deadlineToLocal,
  parseMinutes,
  validCalendarDate,
  type DailyTask,
  type EditReceipt,
  type TaskDetails,
} from "@praxis/application";
import { editStorage, taskDetailsStorage } from "./storage";
import { TaskPanelIcon } from "./TaskPanelIcon";
import { DatePicker } from "./DatePicker";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { reminderLabel, specificDateLabel } from "./TaskPanelFields";
import { TaskDescription, TaskSubtitle } from "./TaskDescription";
import { TaskProjectControl } from "./TaskProjectControl";
import { TaskSubtasks } from "./TaskSubtasks";
import { TaskPanelActions } from "./TaskPanelActions";
import { assignPomodoroTask, readPomodoroState, writePomodoroState } from "./pomodoro";
import "./task-editor.css";

const scheduleEditor = new EditTask(editStorage);
const detailsEditor = new TaskDetailEditor(taskDetailsStorage);
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
function tomorrow(date: string) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

export function TaskDetailPanel({
  task,
  isFocus,
  planBusy = false,
  onToggleFocus,
  onReturnFromDay,
  onSaved,
  onUpdated,
  onPersisted,
  onClose,
  onComplete,
  onDelete,
  onBusyChange,
  onDirtyChange,
  scheduleTimeZone,
  allowFocus = true,
}: {
  task: DailyTask;
  isFocus?: boolean;
  planBusy?: boolean;
  onToggleFocus?: () => Promise<void>;
  onReturnFromDay?: () => Promise<void>;
  onSaved: (receipt: EditReceipt) => Promise<void>;
  onUpdated: () => Promise<void>;
  onPersisted: () => Promise<void>;
  onClose: () => void;
  onComplete: () => Promise<void>;
  onDelete?: () => Promise<void>;
  onProject: (id: string) => void;
  onBusyChange: (busy: boolean) => void;
  onDirtyChange: (dirty: boolean) => void;
  scheduleTimeZone?: string;
  allowFocus?: boolean;
}) {
  const [base, setBase] = useState<TaskDetails | null>(null);
  const [scheduleBase, setScheduleBase] = useState(task);
  const [title, setTitle] = useState(task.title);
  const [date, setDate] = useState(task.executionDate);
  const [notes, setNotes] = useState("");
  const [criteria, setCriteria] = useState("");
  const [important, setImportant] = useState(false);
  const [deadline, setDeadline] = useState("");
  const [estimate, setEstimate] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [composing, setComposing] = useState(false);
  const [subtaskRevision, setSubtaskRevision] = useState(0);
  const immediate = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const baseRef = useRef(base);
  const scheduleRef = useRef(scheduleBase);
  const draft = { title, date, notes, criteria, important, deadline, estimate };
  const draftRef = useRef(draft);
  const pendingDraft = useRef<typeof draft | null>(null);
  draftRef.current = draft;
  const composingRef = useRef(composing);
  composingRef.current = composing;
  const saveRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const flushRef = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const subtaskFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const skipSubtaskCommitRef = useRef(false);
  const pendingReceipt = useRef<EditReceipt | null>(null);
  const metadataSaved = useRef(false);
  const initialTask = useRef(task);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = calendarDate(new Date(), scheduleTimeZone ?? zone);
  useLayoutEffect(() => {
    const input = titleRef.current;
    if (!input) return;
    input.style.height = "auto";
    const contentHeight = input.scrollHeight + 2;
    input.style.height = Math.min(contentHeight, 160) + "px";
    input.style.overflowY = contentHeight > 160 ? "auto" : "hidden";
  }, [title]);
  useEffect(() => {
    let active = true;
    void taskDetailsStorage
      .read(initialTask.current.taskId)
      .then((value) => {
        if (!active) return;
        if (value.version !== (initialTask.current.version ?? 0))
          throw new Error("任务已更新，请重新加载后再编辑。");
        setBase(value);
        baseRef.current = value;
        setTitle(value.title);
        setNotes(value.notes);
        setCriteria(value.completionCriteria);
        setImportant(value.important);
        setDeadline(deadlineToLocal(value.deadline));
        setEstimate(value.estimatedMinutes?.toString() ?? "");
      })
      .catch((error) => {
        if (active) setError(errorText(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  function hasChanges() {
    const saved = baseRef.current;
    if (!saved) return false;
    const current = draftRef.current;
    let minutes: number | null;
    try {
      minutes = parseMinutes(current.estimate);
    } catch {
      return true;
    }
    return (
      current.title.trim() !== saved.title ||
      current.date !== scheduleRef.current.executionDate ||
      current.notes !== saved.notes ||
      current.criteria !== saved.completionCriteria ||
      current.important !== saved.important ||
      current.deadline !== deadlineToLocal(saved.deadline) ||
      minutes !== saved.estimatedMinutes
    );
  }
  const dirty = hasChanges();
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  function save(): Promise<boolean> {
    if (inFlight.current) return inFlight.current;
    if (!baseRef.current) return Promise.resolve(false);
    if (
      !hasChanges() &&
      !pendingDraft.current &&
      !pendingReceipt.current &&
      !metadataSaved.current
    )
      return Promise.resolve(true);
    immediate.current = false;
    const operation = persist();
    inFlight.current = operation;
    void operation.then(() => {
      inFlight.current = null;
    });
    return operation;
  }
  async function persist(attempt = 0): Promise<boolean> {
    const captured = pendingDraft.current ?? draftRef.current;
    const { title, date, notes, criteria, important, deadline, estimate } =
      captured;
    setBusy(true);
    setError("");
    let currentBase = baseRef.current!;
    let currentSchedule = scheduleRef.current;
    try {
      // Keep title/date last so their existing undo event remains the latest task version.
      if (!title.trim()) throw new Error("请填写任务标题");
      if (!validCalendarDate(date)) throw new Error("请选择有效的安排日期");
      if (task.status === "completed" && date !== currentSchedule.executionDate)
        throw new Error("已完成任务不能改期，请先撤销完成");
      if (currentBase.version !== (currentSchedule.version ?? 0))
        throw new Error("任务已更新，请重新加载后再编辑。");
      const minutes = parseMinutes(estimate);
      const deadlineValue =
        deadline === deadlineToLocal(currentBase.deadline)
          ? currentBase.deadline
          : deadlineFromLocal(deadline);
      const fields = {
        title: currentBase.title,
        notes,
        completionCriteria: criteria,
        important,
        deadline: deadlineValue,
        deadlineTimeZone:
          deadlineValue === null
            ? null
            : deadline === deadlineToLocal(currentBase.deadline)
              ? currentBase.deadlineTimeZone
              : zone,
        estimatedMinutes: minutes,
      };
      // Retain the exact submitted draft for an unacknowledged write retry.
      pendingDraft.current = captured;
      if (
        fields.notes !== currentBase.notes ||
        fields.completionCriteria !== currentBase.completionCriteria ||
        fields.important !== currentBase.important ||
        fields.deadline !== currentBase.deadline ||
        fields.estimatedMinutes !== currentBase.estimatedMinutes
      ) {
        const saved = await detailsEditor.save(currentBase, fields);
        metadataSaved.current = true;
        currentBase = saved;
        baseRef.current = saved;
        setBase(saved);
        currentSchedule = {
          ...currentSchedule,
          version: saved.version,
          title: saved.title,
          important: saved.important,
          deadline: saved.deadline,
        };
        setScheduleBase(currentSchedule);
        scheduleRef.current = currentSchedule;
      }
      if (
        title.trim() !== currentBase.title ||
        date !== currentSchedule.executionDate
      ) {
        const receipt = await scheduleEditor.save(
          currentSchedule,
          title,
          date,
          scheduleTimeZone ?? zone,
        );
        pendingReceipt.current = receipt;
        currentSchedule = receipt.after;
        setScheduleBase(currentSchedule);
        currentBase = {
          ...currentBase,
          title: receipt.after.title,
          version: receipt.after.version ?? 0,
        };
        baseRef.current = currentBase;
        scheduleRef.current = currentSchedule;
        setBase(currentBase);
      }
      if (pendingReceipt.current) {
        await onSaved({ ...pendingReceipt.current, after: currentSchedule });
        pendingReceipt.current = null;
      } else {
        await onPersisted();
      }
      metadataSaved.current = false;
      pendingDraft.current = null;
      return true;
    } catch (error) {
      const message = errorText(error);
      const stale =
        /STATE_CONFLICT|内容已更新|已更新|已变化|重新打开|重新加载|重新读取/.test(
          message,
        );
      if (attempt < 1 && stale) {
        try {
          const fresh = await taskDetailsStorage.read(initialTask.current.taskId);
          baseRef.current = fresh;
          setBase(fresh);
          const schedule = {
            ...scheduleRef.current,
            version: fresh.version,
            title: fresh.title,
            important: fresh.important,
            deadline: fresh.deadline,
          };
          scheduleRef.current = schedule;
          setScheduleBase(schedule);
          return await persist(attempt + 1);
        } catch {
          /* 读不到新版本时，保留草稿并显示原来的失败 */
        }
      }
      setError(
        metadataSaved.current
          ? `部分修改已保存，仍有修改尚未确认：${message}。`
          : stale
            ? "修改还在。点下面的重试再存一次。"
            : message,
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  saveRef.current = save;
  async function flush() {
    if (composingRef.current) return false;
    void subtaskFlushRef.current?.();
    // A save acknowledges only its captured draft. New input stays queued.
    do {
      if (!(await saveRef.current())) return false;
    } while (hasChanges());
    return true;
  }
  flushRef.current = flush;
  function close() {
    void subtaskFlushRef.current?.();
    void flushRef.current();
    onClose();
  }
  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;
  useEffect(() => {
    return () => {
      if (skipSubtaskCommitRef.current) return;
      void subtaskFlushRef.current?.();
      if (baseRef.current && hasChangesRef.current() && !composingRef.current) {
        void flushRef.current();
      }
    };
  }, []);
  function changed<T>(setter: (value: T) => void, value: T, discrete = false) {
    immediate.current = discrete;
    setError("");
    setter(value);
  }
  useEffect(() => {
    if (
      (!dirty && !pendingDraft.current) ||
      loading ||
      busy ||
      error ||
      composing
    )
      return;
    const timer = setTimeout(
      () => void saveRef.current(),
      immediate.current ? 0 : 500,
    );
    return () => clearTimeout(timer);
  }, [
    dirty,
    loading,
    busy,
    error,
    composing,
    title,
    date,
    notes,
    criteria,
    important,
    deadline,
    estimate,
  ]);
  useEffect(() => {
    let active = true;
    let off: (() => void) | undefined;
    const nativeWindow = getCurrentWindow();
    void nativeWindow
      .onCloseRequested(() => {
        void flushRef.current();
      })
      .then((unlisten) => {
        if (active) off = unlisten;
        else unlisten();
      })
      .catch(() => {});
    return () => {
      active = false;
      off?.();
    };
  }, []);
  return (
    <aside
      className="task-detail reference-task-panel right-pane"
      aria-label="任务详情"
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.defaultPrevented ||
          document.querySelector(
            ".date-picker-popover,.task-action-popover,dialog[open]",
          )
        )
          return;
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          event.key === "Enter"
        ) {
          event.preventDefault();
          void saveRef.current();
        } else if (event.key === "Escape") {
          event.preventDefault();
          void close();
        }
      }}
    >
      <header className="task-panel-toolbar">
        <TaskProjectControl
          taskId={task.taskId}
          projectId={task.projectId}
          disabled={busy || loading || !base}
          onChanging={() => flushRef.current()}
          onChanged={() => onUpdated()}
        />
        <div className="task-panel-toolbar-actions">
          <button
            type="button"
            className="task-panel-dismiss"
            aria-label="关闭任务详情"
            title="收起详情"
            onClick={() => close()}
          >
            <TaskPanelIcon name="close" />
          </button>
        </div>
      </header>
      <div className="task-panel-scroll">
        <form
          id="task-panel-editor"
          className="task-panel-form"
          aria-label="编辑任务"
          onSubmit={(event) => {
            event.preventDefault();
            void saveRef.current();
          }}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
        >
          <fieldset disabled={loading || !base}>
            <div className="task-panel-intro">
              <label className="sr-only" htmlFor="panel-title">
                任务标题
              </label>
              <textarea
                ref={titleRef}
                id="panel-title"
                aria-label="编辑任务标题"
                className="task-panel-title"
                rows={1}
                value={title}
                onChange={(event) => changed(setTitle, event.target.value)}
              />
              <TaskSubtitle
                value={notes}
                disabled={loading || !base}
                onChange={(value) => changed(setNotes, value)}
              />
              <div className="task-date-options" aria-label="安排日期快捷选项">
                <button
                  type="button"
                  aria-pressed={date === today}
                  disabled={task.status === "completed"}
                  onClick={() => changed(setDate, today, true)}
                >
                  今天
                </button>
                <button
                  type="button"
                  aria-pressed={date === tomorrow(today)}
                  disabled={task.status === "completed"}
                  onClick={() => changed(setDate, tomorrow(today), true)}
                >
                  明天
                </button>
                <DatePicker
                  value={date}
                  onChange={(value) => changed(setDate, value, true)}
                  label="安排日期"
                  disabled={loading || !base || task.status === "completed"}
                  className={
                    date !== today && date !== tomorrow(today)
                      ? "selected task-date-chip"
                      : "task-date-chip"
                  }
                  display={
                    date === today || date === tomorrow(today)
                      ? "选择日期"
                      : specificDateLabel(date)
                  }
                />
              </div>
              {task.status !== "completed" && (onToggleFocus || onReturnFromDay) && (
                <div className="task-panel-plan-actions" aria-label="当日安排操作">
                  {onToggleFocus && (
                    <button
                      type="button"
                      className={`task-panel-plan-btn${isFocus ? " is-active" : ""}`}
                      aria-label={isFocus ? "取消重点" : "设为重点"}
                      aria-pressed={Boolean(isFocus)}
                      disabled={loading || !base || busy || planBusy}
                      onClick={() => {
                        void (async () => {
                          if (!(await flushRef.current())) return;
                          await onToggleFocus();
                        })();
                      }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path
                          d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"
                          fill={isFocus ? "currentColor" : "none"}
                        />
                      </svg>
                      <span>{isFocus ? "已设重点" : "设为重点"}</span>
                    </button>
                  )}
                  {onReturnFromDay && (
                    <button
                      type="button"
                      className="task-panel-plan-btn"
                      aria-label={task.projectId ? "退回项目" : "退回杂事"}
                      disabled={loading || !base || busy || planBusy}
                      onClick={() => {
                        void (async () => {
                          if (!(await flushRef.current())) return;
                          await onReturnFromDay();
                        })();
                      }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path
                          d="M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10"
                          fill="none"
                        />
                      </svg>
                      <span>{task.projectId ? "退回项目" : "退回杂事"}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="task-panel-field task-reminder">
              <TaskPanelIcon name="clock" />
              <DatePicker
                id="panel-deadline"
                label="提醒"
                mode="datetime"
                clearable
                className="date-picker-field"
                value={deadline}
                disabled={loading || !base}
                display={reminderLabel(deadline)}
                onChange={(value) => changed(setDeadline, value, true)}
              />
            </div>
            <TaskSubtasks
              key={`${task.taskId}:${subtaskRevision}`}
              taskId={task.taskId}
              revision={base?.version ?? 0}
              disabled={loading || !base}
              flushRef={subtaskFlushRef}
              skipAutoCommitRef={skipSubtaskCommitRef}
              onChanged={() => onPersisted()}
            />
            <TaskDescription
              value={notes}
              disabled={loading || !base}
              onChange={(value) => changed(setNotes, value)}
            />
          </fieldset>
        </form>
        {loading && (
          <p className="task-panel-feedback" role="status">
            正在读取任务详情…
          </p>
        )}
        {error && (
          <div className="task-panel-feedback error" role="alert">
            {feedbackMessage(error)}
            {base && (
              <button disabled={busy} onClick={() => void saveRef.current()}>
                重试自动保存
              </button>
            )}
            <button disabled={busy} onClick={() => void onUpdated()}>
              重新加载
            </button>
          </div>
        )}
      </div>
      {(busy || error || dirty) && (
        <footer className="task-panel-footer" role="status" aria-live="polite">
          <span>
            <span className="status-dot" />
            {busy
              ? "正在保存…"
              : error
                ? "保存未完成，修改已保留"
                : "等待自动保存…"}
          </span>
        </footer>
      )}
      <div className={`task-panel-bottom-bar${allowFocus ? "" : " no-focus"}`}>
        {allowFocus && (
          <button
            type="button"
            className="task-panel-focus-btn"
            disabled={loading || !base || task.status === "completed"}
            onClick={() => {
              void subtaskFlushRef.current?.();
              void flushRef.current();
              writePomodoroState(
                assignPomodoroTask(
                  readPomodoroState(),
                  { id: task.taskId, title: title.trim() || task.title },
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
          disabled={loading || !base || busy}
          onClick={() => {
            void subtaskFlushRef.current?.();
            void flushRef.current();
            void onComplete();
          }}
        >
          {task.status === "completed" ? "标为未完成" : "完成"}
        </button>
        <TaskPanelActions
          taskId={task.taskId}
          allowFocus={allowFocus}
          disabled={loading || !base || busy}
          {...(onDelete ? { onDelete } : {})}
          onBeforeDelete={() => {
            skipSubtaskCommitRef.current = true;
          }}
          onDeleteFailed={() => {
            skipSubtaskCommitRef.current = false;
          }}
          onClose={onClose}
          onChanged={async () => {
            setSubtaskRevision((value) => value + 1);
            await onPersisted();
          }}
          onRefined={(value) => {
            setTitle(value.title);
            setNotes(value.notes);
            if (baseRef.current) {
              const next = {
                ...baseRef.current,
                title: value.title,
                notes: value.notes,
                version: baseRef.current.version + 1,
              };
              baseRef.current = next;
              setBase(next);
            }
          }}
        />
      </div>
    </aside>
  );
}
