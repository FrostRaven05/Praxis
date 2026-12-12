import { feedbackMessage } from "./feedback-message";
import { useEffect, useRef, useState } from "react";
import {
  PersonalTaskRejectedError,
  type PersonalTaskDraft,
  type PersonalTaskRead,
} from "@praxis/application";
import type { PersonalTodoPort } from "./PersonalTodoHome";
import { useImeSubmit } from "./useImeSubmit";
import { TaskDeadlinePicker } from "./DatePicker";
import "./personal-task-inline.css";

export type PraxisIconName =
  | "sun"
  | "dawn"
  | "moon"
  | "inbox"
  | "chart"
  | "plus"
  | "close"
  | "settings"
  | "trash"
  | "play"
  | "spark"
  | "chevDown"
  | "clock"
  | "more"
  | "check";

/** Crisp 1.5px-stroke inline SVG icons matching the Alabaster & Deep Iris spec. */
export function PraxisIcon({
  name,
  size = 16,
  className = "",
}: {
  name: PraxisIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className ? `svg-icon ${className}` : "svg-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "sun" ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </>
      ) : name === "dawn" ? (
        <path d="M12 3v3M5.6 7.6l2.1 2.1M18.4 7.6l-2.1 2.1M3 16h18M7 16a5 5 0 0 1 10 0M6 20h12" />
      ) : name === "moon" ? (
        <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
      ) : name === "inbox" ? (
        <>
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </>
      ) : name === "chart" ? (
        <>
          <path d="M4 19h16" />
          <path d="M7 16v-5" />
          <path d="M12 16V8" />
          <path d="M17 16v-8" />
        </>
      ) : name === "plus" ? (
        <path d="M12 5v14M5 12h14" />
      ) : name === "close" ? (
        <path d="M18 6 6 18M6 6l12 12" />
      ) : name === "settings" ? (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </>
      ) : name === "trash" ? (
        <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7" />
      ) : name === "play" ? (
        <polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none" />
      ) : name === "spark" ? (
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      ) : name === "chevDown" ? (
        <polyline points="6 9 12 15 18 9" />
      ) : name === "clock" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      ) : name === "more" ? (
        <>
          <circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </>
      ) : (
        <polyline points="5 12 10 17 19 7" />
      )}
    </svg>
  );
}

const composerDrafts = new Map<string, { title: string; date: string }>();

function composerDraftKey(scopeKey: string, projectId: string | null) {
  return `${scopeKey}:${projectId ?? "independent"}`;
}

export function quickDates() {
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const at = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d;
  };
  const toSat = (6 - at(0).getDay() + 7) % 7 || 7;
  return [
    { label: "今天", date: fmt(at(0)) },
    { label: "明天", date: fmt(at(1)) },
    { label: "本周末", date: fmt(at(toSat)) },
    { label: "下周", date: fmt(at(7)) },
  ];
}

export function PersonalTaskComposer({
  base,
  projectId,
  port,
  disabled,
  onDraftChange,
  onLockChange,
  placeholder,
  onCreated,
}: {
  base: PersonalTaskRead;
  projectId: string | null;
  port: PersonalTodoPort;
  disabled: boolean;
  onDraftChange: (dirty: boolean) => void;
  onLockChange?: (locked: boolean) => void;
  placeholder?: string;
  onCreated: (base: PersonalTaskRead, title: string) => void;
}) {
  const draftKey = composerDraftKey(base.scopeKey, projectId);
  const [title, setTitle] = useState(
    () => composerDrafts.get(draftKey)?.title ?? "",
  );
  const [date, setDate] = useState(
    () => composerDrafts.get(draftKey)?.date ?? "",
  );
  const [busy, setBusy] = useState(false),
    [unknown, setUnknown] = useState(false),
    [committed, setCommitted] = useState(false),
    [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null),
    active = useRef(false),
    continuing = useRef(false),
    prevDraftKey = useRef(draftKey);
  const attempt = useRef<{
    base: PersonalTaskRead;
    draft: PersonalTaskDraft;
    committed: boolean;
  } | null>(null);
  const source = useRef(base),
    dirtyScope = useRef<string | null>(null);
  const ime = useImeSubmit();

  useEffect(() => {
    if (prevDraftKey.current === draftKey) return;
    prevDraftKey.current = draftKey;
    const saved = composerDrafts.get(draftKey);
    setTitle(saved?.title ?? "");
    setDate(saved?.date ?? "");
    attempt.current = null;
    setUnknown(false);
    setCommitted(false);
    setError("");
  }, [draftKey]);

  function updateDraft(nextTitle: string, nextDate: string) {
    setTitle(nextTitle);
    setDate(nextDate);
    if (nextTitle || nextDate) {
      composerDrafts.set(draftKey, { title: nextTitle, date: nextDate });
    } else {
      composerDrafts.delete(draftKey);
    }
  }

  function clearDraft() {
    attempt.current = null;
    setUnknown(false);
    setCommitted(false);
    setError("");
    updateDraft("", "");
    input.current?.focus();
  }

  const dirty = !!(title || date || busy || unknown || committed);
  if (!dirty) {
    source.current = base;
    dirtyScope.current = null;
  } else dirtyScope.current ??= source.current.scopeKey;

  useEffect(() => {
    onDraftChange(dirty);
    return () => onDraftChange(false);
  }, [dirty, onDraftChange]);

  const submitLock = busy || unknown || committed;
  useEffect(() => {
    onLockChange?.(submitLock);
    return () => onLockChange?.(false);
  }, [submitLock, onLockChange]);

  const locked = disabled || submitLock;
  useEffect(() => {
    if (continuing.current && !locked) input.current?.focus();
  }, [locked]);
  const canCreate =
    projectId === null ||
    source.current.work.projects.some(
      (p) => p.id === projectId && p.status === "active" && !p.archivedAt,
    );

  async function submit() {
    if (active.current || disabled || ime.blocked()) return;
    if (!title.trim() && !attempt.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      if (!attempt.current)
        attempt.current = {
          base: source.current,
          draft: {
            taskId: crypto.randomUUID(),
            title,
            notes: "",
            deadline: date ? { kind: "date", date } : null,
            projectId,
          },
          committed: false,
        };
      const next = attempt.current;
      if (!next.committed) {
        if (!port.create)
          throw new PersonalTaskRejectedError("当前入口不支持创建任务");
        await port.create(next.base, next.draft);
        next.committed = true;
        setCommitted(true);
        setUnknown(false);
      }
      const fresh = await port.read();
      if (fresh.scopeKey !== next.base.scopeKey)
        throw Error("账号或工作空间已变化，请返回原作用域后重新读取");
      if (!fresh.query.task(next.draft.taskId))
        throw Error("已保存任务暂不可见，请重新读取确认");
      onCreated(fresh, next.draft.title.trim());
      source.current = fresh;
      attempt.current = null;
      dirtyScope.current = null;
      composerDrafts.delete(draftKey);
      setTitle("");
      setDate("");
      setCommitted(false);
      setUnknown(false);
      continuing.current = true;
      requestAnimationFrame(() => input.current?.focus());
    } catch (error) {
      if (
        !attempt.current?.committed &&
        error instanceof PersonalTaskRejectedError
      ) {
        attempt.current = null;
        setUnknown(false);
      } else if (!attempt.current?.committed) setUnknown(true);
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  async function reread() {
    if (active.current || unknown || committed) return;
    active.current = true;
    setBusy(true);
    try {
      const fresh = await port.read();
      if (fresh.scopeKey !== (dirtyScope.current ?? source.current.scopeKey))
        throw Error("账号或工作空间已变化，请返回原作用域后再保存草稿");
      source.current = fresh;
      setError("已重新读取，草稿已保留，可再次保存。");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  const hasTextOrMeta = Boolean(title || date || busy || unknown || committed);
  const showSubmit = Boolean(title.trim() || busy || unknown || committed);

  return (
    <div className="capture-wrap">
      <form
        className="personal-task-composer capture-bar"
        aria-label={projectId ? "添加项目任务" : "添加独立任务"}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="personal-task-capture-line">
          <span className="capture-plus" aria-hidden="true">
            <PraxisIcon name="plus" size={16} />
          </span>
          <input
            ref={input}
            data-personal-capture
            aria-label={projectId ? "项目任务标题" : "新任务标题"}
            placeholder={
              placeholder ??
              (projectId
                ? "添加项目任务，回车即存…"
                : "记下下一步或随手备忘，回车即存…")
            }
            autoComplete="off"
            enterKeyHint="done"
            value={title}
            disabled={locked || !canCreate}
            onChange={(e) => {
              continuing.current = false;
              updateDraft(e.target.value, date);
            }}
            onCompositionStart={ime.onCompositionStart}
            onCompositionEnd={ime.onCompositionEnd}
            onKeyDown={ime.onKeyDown}
          />
          {hasTextOrMeta && (
            <div className="capture-actions is-visible">
              <TaskDeadlinePicker
                value={date}
                onChange={(nextDate) => updateDraft(title, nextDate)}
                disabled={locked || !canCreate}
              />
              {(title || date) && !busy && !unknown && !committed && (
                <button
                  type="button"
                  className="capture-clear-btn"
                  title="清空草稿"
                  aria-label="清空草稿"
                  disabled={disabled}
                  onClick={clearDraft}
                >
                  <PraxisIcon name="close" size={14} />
                </button>
              )}
              {showSubmit && (
                <button
                  type="submit"
                  className="btn-primary primary"
                  disabled={disabled || busy}
                >
                  {busy
                    ? "保存中…"
                    : committed
                      ? "重新读取任务"
                      : unknown
                        ? "重试原操作"
                        : "添加"}
                </button>
              )}
            </div>
          )}
        </div>
        {!canCreate && (
          <p className="personal-task-capture-note">
            项目已结束或暂停；请先通过原项目设置恢复，再添加任务。
          </p>
        )}
        {error && (
          <div className="personal-task-inline-error" role="alert">
            <span>
              {feedbackMessage(error)}
              {committed
                ? "。任务已保存，重新读取不会重复提交。"
                : unknown
                  ? "。保存结果未确认，请重试原操作。"
                  : "。输入已保留。"}
            </span>
            <div className="personal-task-error-actions">
              {!unknown && !committed && (
                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={() => void reread()}
                >
                  重新读取并保留草稿
                </button>
              )}
              {!unknown && !committed && (
                <button
                  type="button"
                  disabled={busy || disabled}
                  onClick={clearDraft}
                >
                  清空草稿
                </button>
              )}
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
