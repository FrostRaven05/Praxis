import { useEffect, useMemo, useRef, useState } from "react";
import type { WorkspaceEntity } from "@praxis/storage-mobile";
import {
  assignPomodoroTask,
  formatPomodoroClock,
  pausePomodoro,
  pomodoroChanged,
  pomodoroModeLabels,
  pomodoroModes,
  pomodoroRemainingMs,
  readPomodoroState,
  restorePomodoroState,
  selectPomodoroMode,
  setPomodoroDuration,
  startPomodoro,
  stopPomodoro,
  tickPomodoro,
  writePomodoroState,
  type PomodoroMode,
  type PomodoroState,
} from "../pomodoro";
import {
  playPomodoroAmbience,
  playPomodoroChime,
  pomodoroAmbienceLabels,
  stopPomodoroAmbience,
  warmPomodoroAudio,
  type PomodoroAmbience,
} from "../pomodoro-sound";
import { MobileNavIcon } from "./MobileNavIcon";
import "./mobile-dashboard.css";

const CURATED_AMBIENCES: PomodoroAmbience[] = [
  "rain",
  "fire",
  "wind",
  "forest",
  "night",
  "waves",
  "cafe",
];

function readStoredState(now: number) {
  try {
    return restorePomodoroState(
      JSON.parse(localStorage.getItem("praxis.pomodoro.v1") || "null"),
      now,
    );
  } catch {
    return { state: readPomodoroState(now), finished: null };
  }
}

function phaseLabel(state: PomodoroState, finished: PomodoroMode | null) {
  if (state.phase.kind === "running") {
    if (state.phase.mode === "focus") return "深度专注中";
    if (state.phase.mode === "short") return "小憩中";
    if (state.phase.mode === "long") return "长休中";
    return "计时中";
  }
  if (state.phase.kind === "paused") return "已暂停";
  if (finished === "focus") return "本轮已完成";
  if (finished) return "休息结束";
  return "深度专注";
}

export function FocusView({
  entities = [],
  onMinimize,
  onCompleteTask,
  onStateChange,
}: {
  entities?: WorkspaceEntity[];
  now?: number;
  today?: string;
  timeZone?: string;
  name?: string;
  onName?: (name: string) => void;
  onStart?: (title: string, taskId: string | null) => void;
  onFinish?: (session: WorkspaceEntity, elapsed: number) => void;
  onDelete?: (session: WorkspaceEntity) => void;
  onMinimize?: () => void;
  onCompleteTask?: (taskId: string) => Promise<void> | void;
  onStateChange?: (state: PomodoroState) => void;
}) {
  const [state, setState] = useState<PomodoroState>(() => readStoredState(Date.now()).state);
  const [finished, setFinished] = useState<PomodoroMode | null>(
    () => readStoredState(Date.now()).finished,
  );
  const [now, setNow] = useState(() => Date.now());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sound, setSound] = useState<PomodoroAmbience | null>(null);
  const [soundError, setSoundError] = useState("");
  const [completing, setCompleting] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const soundRequest = useRef(0);

  const activeTasks = useMemo(
    () =>
      entities.filter(
        (e) =>
          !e.deleted &&
          e.kind === "task" &&
          !e.data.archivedAt &&
          !["completed", "cancelled"].includes(String(e.data.status ?? "todo")),
      ),
    [entities],
  );

  function commit(next: PomodoroState) {
    stateRef.current = next;
    setState(next);
    writePomodoroState(next);
    onStateChange?.(next);
  }

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<PomodoroState>).detail;
      if (!detail) return;
      stateRef.current = detail;
      setState(detail);
      setNow(Date.now());
    };
    window.addEventListener(pomodoroChanged, sync);
    return () => window.removeEventListener(pomodoroChanged, sync);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      const nextNow = Date.now();
      setNow(nextNow);
      const current = stateRef.current;
      const result = tickPomodoro(current, nextNow);
      if (stateRef.current !== current) return;
      if (result.finished) {
        setFinished(result.finished);
        commit(result.state);
        void playPomodoroChime().catch(() => {});
      } else if (result.state !== current) {
        commit(result.state);
      }
    }, 250);
    return () => {
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (!onMinimize) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onMinimize();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onMinimize]);

  const running = state.phase.kind === "running";
  const paused = state.phase.kind === "paused";
  const locked = state.phase.kind !== "idle";
  const activeMode = state.phase.kind === "idle" ? state.mode : state.phase.mode;
  const remaining = pomodoroRemainingMs(state, now);
  const clock = formatPomodoroClock(remaining);
  const totalMs = Math.max(1, state.durations[activeMode] * 60_000);
  const progress = Math.max(0, Math.min(1, remaining / totalMs));
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  function toggleRun() {
    const nextNow = Date.now();
    try {
      warmPomodoroAudio();
    } catch {
      /* AudioContext may be unavailable in headless environments */
    }
    setNow(nextNow);
    setFinished(null);
    setSettingsOpen(false);
    if (running) commit(pausePomodoro(state, nextNow));
    else commit(startPomodoro(state, nextNow));
  }

  function chooseSound(next: PomodoroAmbience | null) {
    try {
      warmPomodoroAudio();
    } catch {
      /* ignore */
    }
    setSoundError("");
    if (!next || next === sound) {
      soundRequest.current += 1;
      setSound(null);
      stopPomodoroAmbience();
      return;
    }
    const req = ++soundRequest.current;
    setSound(next);
    void playPomodoroAmbience(next).catch(() => {
      if (req !== soundRequest.current) return;
      setSound(null);
      setSoundError("当前环境无法播放音频");
    });
  }

  function pickTask(nextTaskId: string) {
    if (locked) return;
    if (!nextTaskId) {
      commit({ ...state, task: null });
      return;
    }
    const found = activeTasks.find((t) => t.id === nextTaskId);
    if (!found) return;
    commit({
      ...state,
      task: {
        id: found.id,
        title: String(found.data.title ?? "未命名任务"),
      },
    });
  }

  async function completeCurrentTask() {
    if (!state.task || !onCompleteTask || completing) return;
    const taskId = state.task.id;
    setCompleting(true);
    try {
      setFinished(null);
      commit({ ...stopPomodoro(state), task: null });
      await Promise.resolve(onCompleteTask(taskId));
    } finally {
      setCompleting(false);
    }
  }

  const displayTaskTitle = state.task?.title || "自由专注";
  const roundIndex = state.completedCount + (running || paused ? 1 : 0);

  return (
    <section
      className={`pm-zen-screen${onMinimize ? " is-overlay" : ""}`}
      role={onMinimize ? "dialog" : undefined}
      aria-modal={onMinimize ? "true" : undefined}
      aria-label="禅意专注"
    >
      <header className="pm-zen-topbar">
        {onMinimize ? (
          <button
            type="button"
            className="pm-zen-ghost-pill"
            onClick={onMinimize}
          >
            <MobileNavIcon name="chevronDown" size={14} />
            <span>收起</span>
          </button>
        ) : (
          <span className="pm-zen-spacer" aria-hidden="true" />
        )}
        <span className="pm-zen-status-pill">{phaseLabel(state, finished)}</span>
        <button
          type="button"
          className={`pm-zen-icon-btn${settingsOpen ? " is-active" : ""}`}
          aria-label="调整模式与时长"
          aria-expanded={settingsOpen}
          disabled={locked}
          onClick={() => setSettingsOpen((prev) => !prev)}
        >
          <MobileNavIcon name="sliders" size={16} />
        </button>
      </header>

      {settingsOpen && !locked && (
        <div className="pm-zen-settings">
          <div className="pm-zen-modes" role="group" aria-label="番茄钟模式">
            {pomodoroModes.map((mode) => (
              <button
                key={mode}
                type="button"
                className={mode === activeMode ? "is-selected" : undefined}
                aria-pressed={mode === activeMode}
                onClick={() => {
                  setFinished(null);
                  commit(selectPomodoroMode(state, mode));
                }}
              >
                {pomodoroModeLabels[mode]}
              </button>
            ))}
          </div>
          <div className="pm-zen-stepper">
            <span>{pomodoroModeLabels[activeMode]}时长</span>
            <div className="pm-zen-stepper-ctrl">
              <button
                type="button"
                aria-label={`${pomodoroModeLabels[activeMode]}减少五分钟`}
                onClick={() =>
                  commit(
                    setPomodoroDuration(
                      state,
                      activeMode,
                      state.durations[activeMode] - 5,
                    ),
                  )
                }
              >
                −
              </button>
              <b className="num">{state.durations[activeMode]} 分钟</b>
              <button
                type="button"
                aria-label={`${pomodoroModeLabels[activeMode]}增加五分钟`}
                onClick={() =>
                  commit(
                    setPomodoroDuration(
                      state,
                      activeMode,
                      state.durations[activeMode] + 5,
                    ),
                  )
                }
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="pm-zen-body">
        <div className="pm-zen-task-card">
          <span className="pm-zen-task-kicker">当前专注任务</span>
          <strong className="pm-zen-task-title" title={displayTaskTitle}>
            {displayTaskTitle}
          </strong>
          {!locked && activeTasks.length > 0 && (
            <label className="pm-zen-task-picker">
              <span className="sr-only">切换专注任务</span>
              <select
                aria-label="选择专注任务"
                value={state.task?.id ?? ""}
                onChange={(e) => pickTask(e.target.value)}
              >
                <option value="">自由专注</option>
                {activeTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {String(t.data.title ?? "未命名任务")}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="pm-zen-ring" aria-label="专注倒计时">
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <circle className="pm-zen-ring-track" cx="110" cy="110" r={radius} />
            <circle
              className="pm-zen-ring-progress"
              cx="110"
              cy="110"
              r={radius}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="pm-zen-ring-center">
            <div className="pm-zen-clock num" role="timer" aria-live="off">
              {clock}
            </div>
            <div className="pm-zen-sub">
              <span>第 {Math.max(1, roundIndex)} 个番茄</span>
              <span>
                {running ? "专注中" : paused ? "已暂停" : "准备就绪"}
              </span>
            </div>
          </div>
        </div>

        <div className="pm-zen-sounds" role="group" aria-label="环境音">
          <button
            type="button"
            className={`pm-zen-chip${sound === null ? " active" : ""}`}
            aria-pressed={sound === null}
            onClick={() => chooseSound(null)}
          >
            静音
          </button>
          {CURATED_AMBIENCES.map((kind) => (
            <button
              key={kind}
              type="button"
              className={`pm-zen-chip${sound === kind ? " active" : ""}`}
              aria-pressed={sound === kind}
              onClick={() => chooseSound(kind)}
            >
              <MobileNavIcon name="sound" size={13} />
              <span>{pomodoroAmbienceLabels[kind]}</span>
            </button>
          ))}
        </div>
        {soundError && (
          <p className="pm-zen-sound-note" role="status">
            {soundError}
          </p>
        )}
      </div>

      <footer className="pm-zen-actions">
        <button type="button" className="pm-zen-primary" onClick={toggleRun}>
          <MobileNavIcon name={running ? "pause" : "play"} size={16} />
          <span>
            {running ? "暂停专注" : paused ? "继续专注" : "开始专注"}
          </span>
        </button>
        {locked && (
          <div className="pm-zen-secondary-row">
            <button
              type="button"
              className="pm-zen-secondary"
              onClick={() => {
                setFinished(null);
                commit(stopPomodoro(state));
              }}
            >
              结束计时
            </button>
            {state.task && onCompleteTask && (
              <button
                type="button"
                className="pm-zen-complete"
                disabled={completing}
                onClick={() => void completeCurrentTask()}
              >
                <MobileNavIcon name="check" size={14} />
                <span>{completing ? "完成中…" : "完成此任务"}</span>
              </button>
            )}
          </div>
        )}
      </footer>
    </section>
  );
}

export { assignPomodoroTask };
