import { feedbackMessage } from "./feedback-message";
import { useState } from "react";
import { personalTasks } from "./personal-task-storage";
import { PersonalAgentPanel } from "./LazyPersonalAgentPanel";

const text = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export function TaskPanelActions({
  taskId,
  disabled = false,
  allowFocus = true,
  onDelete,
  onBeforeDelete,
  onDeleteFailed,
  onChanged,
  onClose,
  onRefined,
}: {
  taskId: string;
  disabled?: boolean;
  allowFocus?: boolean;
  onDelete?: (() => Promise<void>) | undefined;
  onBeforeDelete?: (() => void) | undefined;
  onDeleteFailed?: (() => void) | undefined;
  onChanged: () => Promise<unknown> | void;
  onClose: () => void;
  onRefined?: ((value: { title: string; notes: string }) => void) | undefined;
}) {
  const [inspiring, setInspiring] = useState(false);
  const [busy, setBusy] = useState<"delete" | null>(null);
  const [error, setError] = useState("");
  const locked = disabled || busy !== null;

  async function remove() {
    if (locked) return;
    setBusy("delete");
    setError("");
    onBeforeDelete?.();
    try {
      if (onDelete) {
        await onDelete();
        return;
      }
      const base = await personalTasks.read();
      await personalTasks.change(base, taskId, { type: "delete" });
      await onChanged();
      onClose();
    } catch (caught) {
      onDeleteFailed?.();
      setError(text(caught));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="task-panel-actions">
      {inspiring && (
        <PersonalAgentPanel
          mode="task"
          taskId={taskId}
          allowFocus={allowFocus}
          portal
          onClose={() => setInspiring(false)}
          onChanged={onChanged}
          {...(onRefined ? { onRefined } : {})}
        />
      )}
      {error && <p role="alert">{feedbackMessage(error)}</p>}
      <button
        type="button"
        className="task-panel-ai"
        disabled={locked}
        aria-label="拆成步骤"
        title="拆成步骤"
        onClick={() => setInspiring(true)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
        </svg>
        <span className="task-panel-ai-label">拆成步骤</span>
      </button>
      <button
        type="button"
        className="task-panel-delete"
        disabled={locked}
        aria-label={busy === "delete" ? "正在删除" : "删除任务"}
        title={busy === "delete" ? "正在删除" : "删除任务"}
        onClick={() => void remove()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16" />
          <path d="M9 7V4h6v3" />
          <path d="M7 7l1 13h8l1-13" />
          <path d="M10 11v6M14 11v6" />
        </svg>
      </button>
    </div>
  );
}
