import { useEffect, useState } from "react";
import {
  formatPomodoroClock,
  pausePomodoro,
  pomodoroChanged,
  pomodoroRemainingMs,
  readPomodoroTick,
  startPomodoro,
  stopPomodoro,
  tickPomodoro,
  writePomodoroState,
  type PomodoroState,
} from "./pomodoro";

export function FocusBar() {
  const [initial] = useState(() => readPomodoroTick());
  const [state, setState] = useState(initial.state);
  const [finished, setFinished] = useState(Boolean(initial.finished));
  const [now, setNow] = useState(Date.now);
  const running = state.phase.kind === "running";

  useEffect(() => {
    if (initial.finished) writePomodoroState(initial.state);
    const sync = (event: Event) => {
      setState((event as CustomEvent<PomodoroState>).detail);
      setNow(Date.now());
      setFinished(false);
    };
    window.addEventListener(pomodoroChanged, sync);
    return () => window.removeEventListener(pomodoroChanged, sync);
  }, [initial]);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const time = Date.now();
      const next = tickPomodoro(state, time);
      setNow(time);
      if (next.finished) {
        writePomodoroState(next.state);
        setFinished(true);
      }
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running, state]);

  if (!finished && state.phase.kind === "idle") return null;
  return (
    <aside className="focus-bar" aria-label="任务专注">
      <strong>
        {finished
          ? "计时结束"
          : formatPomodoroClock(pomodoroRemainingMs(state, now))}
      </strong>
      <span>{state.task?.title ?? "专注"}</span>
      {!finished && (
        <button
          type="button"
          aria-label={running ? "暂停" : "继续"}
          title={running ? "暂停" : "继续"}
          onClick={() =>
            writePomodoroState(
              running
                ? pausePomodoro(state, Date.now())
                : startPomodoro(state, Date.now()),
            )
          }
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d={running ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2 1l9 5-9 5z"} />
          </svg>
        </button>
      )}
      <button
        type="button"
        aria-label={finished ? "收起" : "结束"}
        title={finished ? "收起" : "结束"}
        onClick={() =>
          writePomodoroState({
            ...stopPomodoro(state),
            task: null,
          })
        }
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          {finished ? (
            <path
              d="M3 6l5 5 5-5"
              stroke="currentColor"
              strokeWidth="1.6"
              fill="none"
            />
          ) : (
            <rect
              x="3"
              y="3"
              width="10"
              height="10"
              rx="2"
              fill="currentColor"
            />
          )}
        </svg>
      </button>
    </aside>
  );
}
