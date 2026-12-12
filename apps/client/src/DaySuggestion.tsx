import type { WorkTask } from "@praxis/application";
import { PraxisIcon } from "./PersonalTaskComposer";

export function DaySuggestion({
  task,
  disabled,
  onAdd,
  onFocus,
}: {
  task: WorkTask;
  disabled: boolean;
  onAdd: () => void;
  onFocus: () => void;
}) {
  return (
    <section className="day-suggestion" aria-label="建议任务">
      <PraxisIcon name="spark" size={14} />
      <span>可以先做</span>
      <strong title={task.title}>{task.title}</strong>
      <button
        type="button"
        className="chip-btn"
        aria-label={`加入今日：${task.title}`}
        disabled={disabled}
        onClick={onAdd}
      >
        <PraxisIcon name="plus" size={14} />
        今日
      </button>
      <button
        type="button"
        className="chip-btn"
        aria-label={`开始专注：${task.title}`}
        disabled={disabled}
        onClick={onFocus}
      >
        <PraxisIcon name="play" size={14} />
        开始专注
      </button>
    </section>
  );
}
