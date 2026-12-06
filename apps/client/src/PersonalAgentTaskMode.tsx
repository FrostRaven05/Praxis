import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { feedbackMessage } from "./feedback-message";
import {
  assignPomodoroTask,
  readPomodoroState,
  writePomodoroState,
} from "./pomodoro";
import {
  applyInspirationRefine,
  applyInspirationSubtasks,
  loadTaskInspiration,
  type InspirationTurn,
  type TaskInspiration,
} from "./task-subtask-split";
import { TaskPanelIcon } from "./TaskPanelIcon";
import { useImeSubmit } from "./useImeSubmit";

const failText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type TaskTurnEntry =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "assistant"; result: TaskInspiration };

interface EditableTaskStep {
  id: string;
  title: string;
  detail: string;
  selected: boolean;
}

const QUICK_REFINEMENTS = ["拆更细", "精简成 3 步", "换个思路"];

function summarizeResult(result: TaskInspiration): string {
  if (result.kind === "question") {
    return [result.summary, result.question].filter(Boolean).join(" ");
  }
  const parts: string[] = [];
  if (result.summary) parts.push(result.summary);
  if (result.steps.length) {
    parts.push(
      `建议步骤：${result.steps.map((step, i) => `${i + 1}. ${step.title}`).join("；")}`,
    );
  }
  if (result.question) parts.push(`追问：${result.question}`);
  return parts.join(" ");
}

function toHistory(entries: TaskTurnEntry[]): InspirationTurn[] {
  return entries.map((entry) =>
    entry.role === "user"
      ? { role: "user", text: entry.text }
      : { role: "assistant", text: summarizeResult(entry.result) },
  );
}

export function PersonalAgentTaskMode({
  taskId,
  portal = false,
  allowFocus = false,
  onClose,
  onChanged,
  onRefined,
  onStartPomodoro,
  onStartedPomodoro,
}: {
  taskId: string;
  portal?: boolean;
  allowFocus?: boolean;
  onClose: () => void;
  onChanged?: () => Promise<unknown> | void;
  onRefined?: (value: { title: string; notes: string }) => void;
  onStartPomodoro?: (task: { id: string; title: string }) => void;
  onStartedPomodoro?: () => void;
}) {
  const [entries, setEntries] = useState<TaskTurnEntry[]>([]);
  const [steps, setSteps] = useState<EditableTaskStep[]>([]);
  const [reply, setReply] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"refine" | "split" | "focus" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [applied, setApplied] = useState({ refine: false, split: false });

  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const ime = useImeSubmit();

  const latestAssistantIndex = (() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i]?.role === "assistant") return i;
    }
    return -1;
  })();

  const latestAssistantEntry =
    latestAssistantIndex >= 0 ? entries[latestAssistantIndex] : undefined;
  const latestAssistant =
    latestAssistantEntry?.role === "assistant"
      ? latestAssistantEntry.result
      : null;

  const latestReady = (() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const entry = entries[i];
      if (entry?.role === "assistant" && entry.result.kind === "ready") {
        return entry.result;
      }
    }
    return null;
  })();

  const taskTitle = latestAssistant?.taskTitle || latestReady?.taskTitle || "";
  const selectedSteps = steps.filter((s) => s.selected && s.title.trim());
  const waitingForAnswer =
    !loading &&
    (latestAssistant?.kind === "question" || Boolean(latestAssistant?.question));

  function scrollToBottom() {
    requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  async function requestTurn(history: InspirationTurn[], reset = false) {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError("");
    setNotice("");
    if (reset) {
      setEntries([]);
      setSteps([]);
      setApplied({ refine: false, split: false });
    }
    try {
      const next = await loadTaskInspiration(taskId, {
        history,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const entry: TaskTurnEntry = {
        id: crypto.randomUUID(),
        role: "assistant",
        result: next,
      };
      setEntries((prev) => (reset ? [entry] : [...prev, entry]));
      if (next.kind === "ready") {
        setSteps(
          next.steps.map((step, index) => ({
            id: `${entry.id}-${index}`,
            title: step.title,
            detail: step.detail,
            selected: true,
          })),
        );
        setApplied({ refine: false, split: false });
      }
      scrollToBottom();
      if (next.kind === "question" || next.question) {
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setError(failText(caught));
      scrollToBottom();
    } finally {
      if (abortRef.current === controller) setLoading(false);
    }
  }

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    void requestTurn([], true);
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing
      )
        return;
      event.preventDefault();
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      abortRef.current?.abort();
      window.removeEventListener("keydown", onKey);
      if (
        previous &&
        previous.isConnected &&
        panelRef.current?.contains(document.activeElement)
      ) {
        previous.focus();
      }
    };
  }, [taskId]);

  function sendFollowUp(overrideText?: string) {
    const content = (overrideText ?? reply).trim();
    if (!content || loading || busy !== null || ime.blocked()) return;
    const userEntry: TaskTurnEntry = {
      id: crypto.randomUUID(),
      role: "user",
      text: content,
    };
    const nextEntries = [...entries, userEntry];
    setEntries(nextEntries);
    if (overrideText === undefined) setReply("");
    scrollToBottom();
    void requestTurn(toHistory(nextEntries), false);
  }

  async function applyRefine(draft: TaskInspiration) {
    if (!draft.summary || busy) return;
    setBusy("refine");
    setError("");
    try {
      await applyInspirationRefine(taskId, draft.title, draft.summary);
      onRefined?.({ title: draft.title, notes: draft.summary });
      await onChanged?.();
      setApplied((value) => ({ ...value, refine: true }));
      setNotice("已更新任务说明");
    } catch (caught) {
      setError(failText(caught));
    } finally {
      setBusy(null);
    }
  }

  async function applySubtasks() {
    const titles = selectedSteps.map((s) => s.title.trim()).filter(Boolean);
    if (!titles.length || busy) return;
    setBusy("split");
    setError("");
    try {
      const created = await applyInspirationSubtasks(taskId, titles);
      await onChanged?.();
      setApplied((value) => ({ ...value, split: true }));
      setNotice(`已添加 ${created.length} 项子任务`);
    } catch (caught) {
      setError(failText(caught));
    } finally {
      setBusy(null);
    }
  }

  async function focusFirstStep() {
    const first = selectedSteps[0];
    if (!first || busy) return;
    setBusy("focus");
    setError("");
    try {
      const created = await applyInspirationSubtasks(taskId, [first.title.trim()]);
      await onChanged?.();
      if (created[0]) {
        if (onStartPomodoro) {
          onStartPomodoro(created[0]);
        } else {
          writePomodoroState(
            assignPomodoroTask(readPomodoroState(), created[0], Date.now()),
          );
          onStartedPomodoro?.();
        }
        onClose();
      }
    } catch (caught) {
      setError(failText(caught));
    } finally {
      setBusy(null);
    }
  }

  const content = (
    <aside
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label="行动助手"
      className={`personal-agent right-pane pa-decompose-drawer pa-task-drawer${portal ? " is-portal" : ""}`}
    >
      <div className="pa-shell">
        <header className="pa-header">
          <div className="pa-header-title">
            <span className="pa-header-mark" aria-hidden="true">
              <TaskPanelIcon name="spark" />
            </span>
            <h2>拆成步骤</h2>
            {taskTitle && (
              <span className="pa-project-pill" title={taskTitle}>
                {taskTitle}
              </span>
            )}
          </div>
          <div className="pa-header-actions">
            <button
              type="button"
              className="pa-icon-btn"
              disabled={loading || busy !== null}
              onClick={() => void requestTurn([], true)}
            >
              重拆
            </button>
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

        <div className="pa-body" ref={bodyRef}>
          {notice && !applied.split && (
            <p className="pa-notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <div className="pa-error-bar" role="alert">
              <span>{feedbackMessage(error)}</span>
              <button
                type="button"
                className="pa-icon-btn"
                disabled={loading}
                onClick={() =>
                  void requestTurn(toHistory(entries), entries.length === 0)
                }
              >
                重试
              </button>
            </div>
          )}

          {entries.map((entry, index) => {
            if (entry.role === "user") {
              return (
                <p key={entry.id} className="pa-user-message" aria-label="你的要求">
                  {entry.text}
                </p>
              );
            }

            const result = entry.result;
            const isLatest = index === latestAssistantIndex;

            if (result.kind === "question") {
              return (
                <div key={entry.id} className="pa-clarify-card" role="status">
                  {result.summary && (
                    <p className="pa-muted-hint">{result.summary}</p>
                  )}
                  <p className="pa-clarify-q">{result.question}</p>
                  {isLatest && !loading && (
                    <p className="pa-muted-hint">
                      在下方输入框回复一句，我会结合你的回答继续拆成步骤。
                    </p>
                  )}
                </div>
              );
            }

            if (!isLatest) {
              return (
                <div key={entry.id} className="pa-task-history">
                  <span className="pa-muted-hint">上一轮建议</span>
                  {result.steps.length > 0 && (
                    <p className="pa-muted-hint">
                      {result.steps.map((s, i) => `${i + 1}. ${s.title}`).join(" · ")}
                    </p>
                  )}
                </div>
              );
            }

            return (
              <div key={entry.id} className="pa-task-result">
                {result.summary && (
                  <div className="pa-task-refine-strip ai-well">
                    <div className="pa-task-refine-head">
                      <span className="pa-goal-label">执行要点</span>
                      <button
                        type="button"
                        className={`pa-icon-btn${applied.refine ? " is-active" : ""}`}
                        disabled={busy !== null || applied.refine}
                        onClick={() => void applyRefine(result)}
                      >
                        {busy === "refine"
                          ? "写入中…"
                          : applied.refine
                            ? "已写入备注"
                            : "写入任务备注"}
                      </button>
                    </div>
                    {result.title && result.title !== result.taskTitle && (
                      <p className="pa-task-suggested-title">
                        建议标题：<strong>{result.title}</strong>
                      </p>
                    )}
                    <p className="pa-summary">{result.summary}</p>
                  </div>
                )}

                {steps.length > 0 && (
                  <section className="pa-draft" aria-label="建议子任务">
                    <div className="pa-tree">
                      {steps.map((step, stepIndex) => (
                        <div
                          key={step.id}
                          className={`pa-item step-draft is-root${step.selected ? "" : " is-muted"}`}
                        >
                          <div className="pa-item-main">
                            <input
                              type="checkbox"
                              className="pa-check"
                              aria-label={`选择步骤 ${stepIndex + 1}`}
                              checked={step.selected}
                              disabled={busy !== null || applied.split}
                              onChange={() =>
                                setSteps((prev) =>
                                  prev.map((item) =>
                                    item.id === step.id
                                      ? { ...item, selected: !item.selected }
                                      : item,
                                  ),
                                )
                              }
                            />
                            <span className="pa-step-badge num">
                              {stepIndex + 1}
                            </span>
                            <input
                              className="pa-title-input"
                              aria-label={`步骤 ${stepIndex + 1}`}
                              value={step.title}
                              maxLength={200}
                              disabled={busy !== null || applied.split}
                              onChange={(e) =>
                                setSteps((prev) =>
                                  prev.map((item) =>
                                    item.id === step.id
                                      ? { ...item, title: e.target.value }
                                      : item,
                                  ),
                                )
                              }
                            />
                          </div>
                          {step.detail && step.detail !== step.title.trim() && (
                            <p className="pa-task-step-detail">{step.detail}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {result.question && (
                  <p className="pa-muted-hint">追问：{result.question}</p>
                )}

                {!loading && !applied.split && (
                  <div className="pa-quick-chips" aria-label="快捷微调">
                    {QUICK_REFINEMENTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        className="pa-icon-btn"
                        disabled={busy !== null}
                        onClick={() => sendFollowUp(prompt)}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <p className="pa-status" role="status">
              {entries.length > 0 ? "正在按你的要求调整步骤…" : "正在拆解步骤…"}
            </p>
          )}
        </div>

        <footer className="pa-footer">
          {!applied.split && (
            <form
              className="ai-chat-row"
              onSubmit={(e) => {
                e.preventDefault();
                sendFollowUp();
              }}
            >
              <input
                ref={inputRef}
                aria-label="继续调整步骤"
                placeholder={
                  waitingForAnswer
                    ? "回复一句，继续拆成步骤…"
                    : "继续调整：补充背景或拆分粒度…"
                }
                value={reply}
                maxLength={1000}
                disabled={loading || busy !== null}
                onCompositionStart={ime.onCompositionStart}
                onCompositionEnd={ime.onCompositionEnd}
                onKeyDown={ime.onKeyDown}
                onChange={(e) => setReply(e.target.value)}
              />
              <button
                type="submit"
                className="pa-btn"
                disabled={loading || busy !== null || !reply.trim()}
              >
                发送
              </button>
            </form>
          )}

          {applied.split ? (
            <div className="pa-receipt-bar">
              <span className="pa-receipt-ok" role="status">
                <TaskPanelIcon name="check" />
                <span>{notice || "已添加子任务"}</span>
              </span>
              <button
                type="button"
                className="pa-btn pa-btn-primary"
                onClick={onClose}
              >
                完成
              </button>
            </div>
          ) : (
            steps.length > 0 && (
              <div className="pa-footer-actions">
                {allowFocus && (
                  <button
                    type="button"
                    className="pa-btn pa-btn-ghost"
                    disabled={loading || busy !== null || selectedSteps.length === 0}
                    onClick={() => void focusFirstStep()}
                  >
                    <TaskPanelIcon name="play" />
                    <span>{busy === "focus" ? "启动中…" : "专注第一步"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="pa-btn pa-btn-primary"
                  disabled={loading || busy !== null || selectedSteps.length === 0}
                  onClick={() => void applySubtasks()}
                >
                  {busy === "split"
                    ? "添加中…"
                    : `添加 ${selectedSteps.length} 项子任务`}
                </button>
              </div>
            )
          )}
        </footer>
      </div>
    </aside>
  );

  return portal ? createPortal(content, document.body) : content;
}
