import { feedbackMessage } from "./feedback-message";
import { useEffect, useRef, useState } from "react";
import { Subtasks, type ProjectTask } from "@praxis/application";
import { subtaskStorage } from "./storage";
import "./task-editor.css";

const subtasks = new Subtasks(subtaskStorage);

export function SubtaskComposer({
  task,
  onSaved,
}: {
  task: ProjectTask;
  onSaved: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [base, setBase] = useState(task);
  const draftRef = useRef({ open: false, text: "", confirmed: false, busy: false, base: task });
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  draftRef.current = { open, text, confirmed, busy, base };

  function submitDraft() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    const currentText = text;
    draftRef.current.text = "";
    void subtasks
      .add(base, currentText, confirmed)
      .then(async () => {
        await onSaved();
        setText("");
        setOpen(false);
        setConfirmed(false);
      })
      .catch((e) => {
        draftRef.current.text = currentText;
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setBusy(false));
  }

  useEffect(() => {
    return () => {
      const current = draftRef.current;
      if (
        current.open &&
        !current.busy &&
        current.text.trim() &&
        (!current.base.executionDate || current.confirmed)
      ) {
        const pending = current.text;
        draftRef.current.text = "";
        void subtasks
          .add(current.base, pending, current.confirmed)
          .then(() => onSavedRef.current())
          .catch(() => undefined);
      }
    };
  }, [task.taskId]);

  return (
    <div className={open ? "subtask-composer open" : "subtask-composer"}>
      <button
        type="button"
        disabled={busy || task.status !== "todo"}
        title={task.status === "completed" ? "先撤销完成后再拆分" : undefined}
        onClick={() => {
          setBase(task);
          setOpen(!open);
        }}
      >
        拆分子任务
      </button>
      {open && (
        <form
          aria-label="添加子任务"
          onSubmit={(e) => {
            e.preventDefault();
            submitDraft();
          }}
        >
          <label>
            子任务（每行一条）
            <div className="subtask-composer-input-row">
              <textarea
                value={text}
                rows={3}
                disabled={busy}
                placeholder="写下子任务标题，多条可换行…"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    submitDraft();
                  }
                }}
              />
              {text.trim() && (
                <button
                  type="submit"
                  className="task-subtask-add-btn"
                  disabled={busy}
                >
                  添加
                </button>
              )}
            </div>
          </label>
          {base.executionDate && (
            <label className="summary-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={busy}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              父任务已安排在 {base.executionDate}
              。确认转为汇总项，原安排退出执行清单，历史保留；子任务需单独安排。
            </label>
          )}
          {error && (
            <p role="alert" className="error">
              {feedbackMessage(error)}
            </p>
          )}
          <button type="submit" disabled={busy}>
            保存子任务
          </button>
        </form>
      )}
    </div>
  );
}
