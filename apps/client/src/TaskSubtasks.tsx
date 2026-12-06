import { feedbackMessage } from "./feedback-message";
import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import type {
  PersonalTaskChange,
  PersonalTaskRead,
  WorkTask,
} from "@praxis/application";
import { personalTasks } from "./personal-task-storage";
import { parentToAutoComplete } from "./next-step-handoff";
import { reorderIds } from "./subtask-order";
import { TaskPanelIcon } from "./TaskPanelIcon";
import "./task-editor.css";

const limit = 20;

const conflicted = (caught: unknown) => {
  const message = caught instanceof Error ? caught.message : String(caught);
  return /STATE_CONFLICT|内容已更新|任务已改变|请重新预览|请重新打开/.test(
    message,
  );
};

export function TaskSubtasks({
  taskId,
  disabled = false,
  revision = 0,
  onChanged,
  flushRef,
  skipAutoCommitRef,
}: {
  taskId: string;
  disabled?: boolean;
  /** Bumps when the open task is saved, so this list drops its stale snapshot. */
  revision?: number;
  onChanged?: (() => void | Promise<void>) | undefined;
  flushRef?: MutableRefObject<(() => Promise<boolean>) | null> | undefined;
  skipAutoCommitRef?: MutableRefObject<boolean> | undefined;
}) {
  const [base, setBase] = useState<PersonalTaskRead | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [optimistic, setOptimistic] = useState<{ id: string; title: string }[]>([]);
  const [preview, setPreview] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);
  const [saving, setSaving] = useState(0);
  const alive = useRef(true);
  const baseRef = useRef<PersonalTaskRead | null>(null);
  const savingRef = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusOnCommit = useRef(false);
  const tail = useRef(Promise.resolve());
  const titleDraftRef = useRef("");
  const taskIdRef = useRef(taskId);
  const countRef = useRef(0);
  const onChangedRef = useRef(onChanged);
  const composingRef = useRef(false);
  baseRef.current = base;
  taskIdRef.current = taskId;
  onChangedRef.current = onChanged;

  function updateDraft(next: string) {
    titleDraftRef.current = next;
    setTitle(next);
  }

  function holdFocus() {
    focusOnCommit.current = true;
    inputRef.current?.focus();
  }

  function enqueue(work: () => Promise<void>) {
    savingRef.current += 1;
    if (alive.current) setSaving((count) => count + 1);
    const run = tail.current.then(work, work);
    tail.current = run.then(
      () => undefined,
      () => undefined,
    );
    void run.finally(() => {
      savingRef.current = Math.max(0, savingRef.current - 1);
      if (alive.current) setSaving((count) => Math.max(0, count - 1));
    });
    return run;
  }

  async function readLatest() {
    const next = await personalTasks.read();
    baseRef.current = next;
    if (alive.current) setBase(next);
    return next;
  }

  async function reload() {
    const next = await readLatest();
    window.dispatchEvent(new Event("praxis-lan-sync"));
    try {
      await onChangedRef.current?.();
    } catch {
      /* 子任务已经保存，列表刷新失败时保留面板里的结果 */
    }
    return next;
  }

  function showFailure(caught: unknown) {
    if (!alive.current) return;
    if (conflicted(caught)) {
      void readLatest().catch(() => undefined);
      setError("列表已更新，请再试一次");
      return;
    }
    setError(caught instanceof Error ? caught.message : String(caught));
  }

  function commitDraft(raw: string, keepFocus: boolean): Promise<boolean> {
    const text = raw.trim();
    const targetTaskId = taskIdRef.current;
    const currentSnapshot = baseRef.current;
    const ownerRow = currentSnapshot?.work.tasks.find((item) => item.id === targetTaskId);
    if (!text || !currentSnapshot || !ownerRow || ownerRow.parentId || countRef.current >= limit) {
      return Promise.resolve(false);
    }
    const id = crypto.randomUUID();
    titleDraftRef.current = "";
    if (inputRef.current) inputRef.current.value = "";
    if (alive.current) {
      setTitle("");
      setOptimistic((items) => [...items, { id, title: text }]);
      if (keepFocus) holdFocus();
    }
    return new Promise<boolean>((resolve) => {
      void enqueue(async () => {
        const draft = {
          taskId: id,
          title: text,
          notes: "",
          deadline: null,
        };
        try {
          const current = baseRef.current;
          const owner = current?.work.tasks.find((item) => item.id === targetTaskId);
          if (!current || !owner) throw Error("父任务已不存在，请重新读取");
          const create = (
            snapshot: PersonalTaskRead,
            projectId: string | null,
            parentId: string,
          ) =>
            personalTasks.create(snapshot, { ...draft, projectId, parentId });
          try {
            await create(current, owner.projectId, owner.id);
          } catch (caught) {
            if (!conflicted(caught)) throw caught;
            const next = await readLatest();
            const refreshedOwner = next.work.tasks.find((item) => item.id === targetTaskId);
            if (!refreshedOwner) throw Error("父任务已不存在，请重新读取");
            await create(next, refreshedOwner.projectId, refreshedOwner.id);
          }
          if (alive.current) setError("");
          await reload();
          if (keepFocus && alive.current) holdFocus();
          resolve(true);
        } catch (caught) {
          if (alive.current) {
            showFailure(caught);
            if (!titleDraftRef.current.trim()) {
              titleDraftRef.current = text;
              setTitle(text);
            }
            if (keepFocus) holdFocus();
          }
          resolve(false);
        } finally {
          if (alive.current) {
            setOptimistic((items) => items.filter((item) => item.id !== id));
          }
        }
      });
    });
  }

  const commitRef = useRef(commitDraft);
  commitRef.current = commitDraft;

  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = () => {
      if (skipAutoCommitRef?.current) return Promise.resolve(true);
      if (!titleDraftRef.current.trim()) return Promise.resolve(true);
      return commitRef.current(titleDraftRef.current, false);
    };
    return () => {
      flushRef.current = null;
    };
  }, [flushRef, skipAutoCommitRef]);

  useEffect(() => {
    alive.current = true;
    titleDraftRef.current = "";
    setTitle("");
    setBase(null);
    setError("");
    setOptimistic([]);
    setPreview(null);
    void personalTasks
      .read()
      .then((next) => {
        if (!alive.current) return;
        baseRef.current = next;
        setBase(next);
      })
      .catch(() => {
        if (alive.current) setBase(null);
      });
    return () => {
      alive.current = false;
      if (!skipAutoCommitRef?.current && titleDraftRef.current.trim()) {
        void commitRef.current(titleDraftRef.current, false);
      }
    };
  }, [taskId, skipAutoCommitRef]);

  useEffect(() => {
    if (!baseRef.current) return;
    let active = true;
    void personalTasks
      .read()
      .then((next) => {
        if (!active) return;
        baseRef.current = next;
        setBase(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [revision]);

  useLayoutEffect(() => {
    if (!focusOnCommit.current) return;
    focusOnCommit.current = false;
    inputRef.current?.focus();
  });

  const parent = base?.work.tasks.find((task) => task.id === taskId);
  if (!parent || parent.parentId) {
    countRef.current = 0;
    return null;
  }
  const saved = base!.work.tasks
    .filter((task) => task.parentId === taskId && task.status !== "cancelled")
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    );
  const savedIds = saved.map((task) => task.id);
  const ordered =
    preview &&
    preview.length === saved.length &&
    preview.every((id) => savedIds.includes(id))
      ? preview.flatMap((id) => {
          const task = saved.find((item) => item.id === id);
          return task ? [task] : [];
        })
      : saved;
  const pending = optimistic.filter((item) => !savedIds.includes(item.id));
  const count = ordered.length + pending.length;
  countRef.current = count;
  const slot = Math.min(count + 1, limit);

  async function applyChange(id: string, change: PersonalTaskChange) {
    const first = baseRef.current;
    if (!first) throw Error("请重新读取");
    try {
      await personalTasks.change(first, id, change);
    } catch (caught) {
      if (!conflicted(caught)) throw caught;
      const next = await readLatest();
      await personalTasks.change(next, id, change);
    }
  }

  function add(raw: string) {
    void commitDraft(raw, true);
  }

  function toggle(task: WorkTask) {
    void enqueue(async () => {
      if (!baseRef.current) return;
      try {
        const completing = task.status !== "completed";
        await applyChange(task.id, {
          type: "status",
          status: completing ? "completed" : "todo",
        });
        if (completing) {
          const latest = await readLatest();
          const autoParentId = parentToAutoComplete(task.id, latest.work.tasks);
          if (autoParentId) {
            await personalTasks
              .change(latest, autoParentId, {
                type: "status",
                status: "completed",
              })
              .catch(() => undefined);
          }
        }
        if (alive.current) setError("");
        await reload();
      } catch (caught) {
        showFailure(caught);
      }
    });
  }

  function remove(task: WorkTask) {
    void enqueue(async () => {
      if (!baseRef.current) return;
      try {
        await applyChange(task.id, { type: "delete" });
        if (alive.current) setError("");
        await reload();
      } catch (caught) {
        showFailure(caught);
      }
    });
  }

  function commitOrder(from: string, to: string, after: boolean) {
    const next = reorderIds(
      ordered.map((task) => task.id),
      from,
      to,
      after,
    );
    if (!next || savingRef.current > 0) return;
    setPreview(next);
    void enqueue(async () => {
      try {
        await applyChange(taskId, {
          type: "reorder",
          orderedIds: next,
        });
        if (alive.current) setError("");
        await reload();
      } catch (caught) {
        showFailure(caught);
      } finally {
        if (alive.current) setPreview(null);
      }
    });
  }

  return (
    <div className="task-panel-field task-subtasks">
      <TaskPanelIcon name="branch" />
      <div className="task-panel-field-body">
        <span className="task-panel-field-label">
          子任务{count > 0 ? <span className="num"> ({count})</span> : null}
        </span>
        {(ordered.length > 0 || pending.length > 0) && (
          <ul className="task-subtask-list">
            {ordered.map((task) => (
              <li
                key={task.id}
                draggable={!disabled && saving === 0}
                className={[
                  dragging === task.id ? "is-dragging" : "",
                  drop?.id === task.id
                    ? drop.after
                      ? "drop-after"
                      : "drop-before"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onDragStart={(event) => {
                  if (event.target instanceof Element && event.target.closest("button")) {
                    event.preventDefault();
                    return;
                  }
                  event.dataTransfer.setData("text/plain", task.id);
                  event.dataTransfer.effectAllowed = "move";
                  setDragging(task.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDrop(null);
                }}
                onDragOver={(event) => {
                  if (!dragging || dragging === task.id || disabled) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  const box = event.currentTarget.getBoundingClientRect();
                  const after = event.clientY > box.top + box.height / 2;
                  setDrop((current) =>
                    current?.id === task.id && current.after === after
                      ? current
                      : { id: task.id, after },
                  );
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const from = dragging;
                  const after =
                    drop?.id === task.id
                      ? drop.after
                      : event.clientY >
                        event.currentTarget.getBoundingClientRect().top +
                          event.currentTarget.getBoundingClientRect().height / 2;
                  setDragging(null);
                  setDrop(null);
                  if (from) commitOrder(from, task.id, after);
                }}
              >
                <span
                  className="task-subtask-grip"
                  title="拖拽排序"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="task-subtask-check"
                  aria-label={`${task.status === "completed" ? "重新打开" : "完成"}：${task.title}`}
                  aria-pressed={task.status === "completed"}
                  disabled={disabled || saving > 0}
                  onClick={() => toggle(task)}
                >
                  {task.status === "completed" ? <TaskPanelIcon name="check" /> : null}
                </button>
                <span
                  className={
                    task.status === "completed"
                      ? "task-subtask-title completed"
                      : "task-subtask-title"
                  }
                >
                  {task.title}
                </span>
                <button
                  type="button"
                  className="task-subtask-delete"
                  aria-label={`删除子任务：${task.title}`}
                  disabled={disabled || saving > 0}
                  onClick={() => remove(task)}
                >
                  <TaskPanelIcon name="close" />
                </button>
              </li>
            ))}
            {pending.map((item) => (
              <li key={item.id} className="is-pending">
                <span className="task-subtask-grip" aria-hidden="true" />
                <span className="task-subtask-check" aria-hidden="true" />
                <span className="task-subtask-title">{item.title}</span>
              </li>
            ))}
          </ul>
        )}
        {count < limit && (
          <div className="task-subtask-add-row">
            <input
              ref={inputRef}
              className="task-subtask-input"
              aria-label={`添加子任务：${parent.title}`}
              placeholder={`写下第一步（回车或点添加）… (${slot}/20)`}
              value={title}
              disabled={disabled}
              onCompositionStart={() => {
                composingRef.current = true;
              }}
              onCompositionEnd={() => {
                composingRef.current = false;
              }}
              onChange={(event) => updateDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.nativeEvent.isComposing ||
                  composingRef.current
                )
                  return;
                event.preventDefault();
                event.stopPropagation();
                add(event.currentTarget.value);
              }}
            />
            {title.trim() && (
              <button
                type="button"
                className="task-subtask-add-btn"
                disabled={disabled}
                onClick={() => add(titleDraftRef.current)}
              >
                添加
              </button>
            )}
          </div>
        )}
        {error && <p role="alert">{feedbackMessage(error)}</p>}
      </div>
    </div>
  );
}
