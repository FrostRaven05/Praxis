import { StartFocusButton } from "./StartFocusButton";
import { useEffect, useRef, useState } from "react";
import {
  formatPomodoroClock,
  pausePomodoro,
  pomodoroModeLabels,
  pomodoroModes,
  pomodoroRemainingMs,
  restorePomodoroState,
  selectPomodoroMode,
  setPomodoroDuration,
  startPomodoro,
  pomodoroChanged,
  stopPomodoro,
  tickPomodoro,
  type PomodoroMode,
  type PomodoroState,
} from "./pomodoro";
import {
  playPomodoroAmbience,
  playPomodoroChime,
  pomodoroAmbienceLabels,
  stopPomodoroAmbience,
  warmPomodoroAudio,
  type PomodoroAmbience,
} from "./pomodoro-sound";

const storageKey = "praxis.pomodoro.v1";
const ambiences = Object.keys(pomodoroAmbienceLabels) as PomodoroAmbience[];

function readStored(now: number) {
  try {
    return restorePomodoroState(
      JSON.parse(localStorage.getItem(storageKey) || "null"),
      now,
    );
  } catch {
    return restorePomodoroState(null, now);
  }
}

function statusLabel(state: PomodoroState, finished: PomodoroMode | null) {
  if (state.phase.kind === "running") {
    if (state.phase.mode === "focus") return "专注中";
    if (state.phase.mode === "short") return "小憩中";
    if (state.phase.mode === "long") return "长休中";
    return "计时中";
  }
  if (state.phase.kind === "paused") return "已暂停";
  if (finished === "focus") return "专注完成";
  if (finished) return "本轮结束";
  return "待开始";
}

function barLabel(state: PomodoroState) {
  if (state.phase.kind === "running") return "暂停";
  if (state.phase.kind === "paused") return "继续";
  if (state.mode === "focus") return "开始专注";
  if (state.mode === "short") return "开始小憩";
  if (state.mode === "long") return "开始长休";
  return "开始计时";
}

export function PomodoroDock({
  variant = "dock",
  visible = true,
  onClose,
  onCompleteTask,
}: {
  variant?: "dock" | "page" | "overlay";
  visible?: boolean;
  onClose?: () => void;
  onCompleteTask?: (taskId: string) => void;
} = {}) {
  const dock = useRef<HTMLDivElement>(null);
  const stateRef = useRef<PomodoroState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [state, setState] = useState<PomodoroState>(
    () => readStored(Date.now()).state,
  );
  const [finished, setFinished] = useState<PomodoroMode | null>(
    () => readStored(Date.now()).finished,
  );
  const [expanded, setExpanded] = useState(false);
  const [soundsOpen, setSoundsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sound, setSound] = useState<PomodoroAmbience | null>(null);
  const soundRequest = useRef(0);
  const [announce, setAnnounce] = useState("");
  stateRef.current = state;

  function commit(next: PomodoroState) {
    stateRef.current = next;
    setState(next);
  }

  useEffect(() => {
    const baseTitle = document.title.replace(/^\d+:\d{2} · [^·]+ · /, "");
    const id = window.setInterval(() => {
      const nextNow = Date.now();
      setNow(nextNow);
      const current = stateRef.current;
      if (!current) return;
      const result = tickPomodoro(current, nextNow);
      if (stateRef.current !== current) return;
      if (result.finished) {
        stateRef.current = result.state;
        setState(result.state);
        setFinished(result.finished);
        setAnnounce(
          result.finished === "focus"
            ? `专注完成，今天已完成 ${result.state.completedCount} 个番茄`
            : "本轮结束",
        );
        void playPomodoroChime().catch(() => {});
      } else if (result.state !== current) {
        stateRef.current = result.state;
        setState(result.state);
      }
      const shown =
        result.finished || result.state !== current ? result.state : current;
      document.title =
        shown.phase.kind === "running"
          ? `${formatPomodoroClock(pomodoroRemainingMs(shown, nextNow))} · ${pomodoroModeLabels[shown.phase.mode]} · Praxis`
          : baseTitle;
    }, 250);
    return () => {
      window.clearInterval(id);
      document.title = baseTitle;
      stopPomodoroAmbience();
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* 隐私模式写不进本地记录时，这一轮仍可继续计时。 */
    }
  }, [state]);

  useEffect(() => {
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<PomodoroState>).detail;
      if (!detail) return;
      if (!detail.enabled) stopPomodoroAmbience();
      if (detail.phase.kind === "running") {
        setFinished(null);
        setExpanded(false);
      }
      setState(detail);
    };
    window.addEventListener(pomodoroChanged, sync);
    return () => window.removeEventListener(pomodoroChanged, sync);
  }, []);

  useEffect(() => {
    if (!expanded && !soundsOpen && !settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!dock.current?.contains(event.target as Node)) {
        setExpanded(false);
        setSoundsOpen(false);
        setSettingsOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setExpanded(false);
      setSoundsOpen(false);
      setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [expanded, soundsOpen, settingsOpen]);

  const remaining = pomodoroRemainingMs(state, now);
  const clock = formatPomodoroClock(remaining);
  const running = state.phase.kind === "running";
  const startFocus = state.phase.kind === "idle" && state.mode === "focus";
  const locked = state.phase.kind !== "idle";
  const activeMode =
    state.phase.kind === "idle" ? state.mode : state.phase.mode;

  function begin() {
    const nextNow = Date.now();
    warmPomodoroAudio();
    setNow(nextNow);
    setFinished(null);
    setAnnounce("");
    setExpanded(false);
    if (running) commit(pausePomodoro(state, nextNow));
    else commit(startPomodoro(state, nextNow));
  }

  function chooseSound(next: PomodoroAmbience | null) {
    warmPomodoroAudio();
    if (!next || next === sound) {
      soundRequest.current += 1;
      setSound(null);
      stopPomodoroAmbience();
      if (!next) setSoundsOpen(false);
      return;
    }
    startSound(next);
  }

  function startSound(next: PomodoroAmbience) {
    const request = ++soundRequest.current;
    setSound(next);
    void playPomodoroAmbience(next).catch(() => {
      if (request !== soundRequest.current) return;
      setSound(null);
      setAnnounce("环境音播放失败，请重新选择音轨");
    });
  }

  if (variant !== "page" && variant !== "overlay" && (!state.enabled || (!visible && !locked && !finished))) return null;

  if (variant === "overlay") {
    const totalMs = Math.max(1, state.durations[activeMode] * 60_000);
    const progress = Math.max(0, Math.min(1, remaining / totalMs));
    const radius = 114;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - progress);

    return (
      <div
        className="pomodoro-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="专注模式"
        ref={dock}
        onPointerDown={() => warmPomodoroAudio()}
      >
        <p className="sr-only" role="status">
          {statusLabel(state, finished)}，今日完成 {state.completedCount}{" "}
          个番茄。{announce}
        </p>

        <header className="pomodoro-overlay-bar">
          <button
            type="button"
            className="pomodoro-overlay-icon"
            aria-label="收起专注页面"
            onClick={onClose}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
            <span>收起</span>
          </button>
          <button
            type="button"
            className={`pomodoro-overlay-icon${settingsOpen ? " is-active" : ""}`}
            aria-label="调整模式与时长"
            aria-expanded={settingsOpen}
            disabled={locked}
            onClick={() => {
              setSoundsOpen(false);
              setSettingsOpen((open) => !open);
            }}
          >
            <ClockIcon />
            <span>{pomodoroModeLabels[activeMode]}</span>
          </button>
        </header>

        {settingsOpen && !locked && (
          <div className="pomodoro-overlay-drawer">
            <div className="pomodoro-modes" role="group" aria-label="番茄钟模式">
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
            <div className="pomodoro-overlay-stepper">
              <span>{pomodoroModeLabels[activeMode]}时长</span>
              <div className="pomodoro-overlay-stepper-ctrl">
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

        <div className="pomodoro-overlay-center">
          <div className="pomodoro-overlay-task">
            <span className="pomodoro-overlay-status">
              {statusLabel(state, finished)}
            </span>
            <h2 title={state.task?.title || "自由专注"}>
              {state.task?.title || "自由专注"}
            </h2>
          </div>

          <div className="pomodoro-ring" aria-label="专注倒计时">
            <svg viewBox="0 0 260 260" aria-hidden="true">
              <circle
                className="pomodoro-ring-track"
                cx="130"
                cy="130"
                r={radius}
              />
              <circle
                className="pomodoro-ring-progress"
                cx="130"
                cy="130"
                r={radius}
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <p className="pomodoro-overlay-clock num" role="timer">
              {clock}
            </p>
          </div>

          <div className="pomodoro-overlay-actions">
            {startFocus ? (
              <StartFocusButton onClick={() => {
                setSettingsOpen(false);
                begin();
              }} />
            ) : (
              <button
                type="button"
                className="pomodoro-overlay-primary"
                onClick={() => {
                  setSettingsOpen(false);
                  begin();
                }}
              >
                {running ? <PauseIcon /> : <PlayIcon />}
                {barLabel(state)}
              </button>
            )}
            {locked && (
              <div className="pomodoro-overlay-secondary-row">
                <button
                  type="button"
                  className="pomodoro-overlay-ghost"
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
                    className="pomodoro-overlay-complete"
                    onClick={() => {
                      const taskId = state.task!.id;
                      setFinished(null);
                      commit(stopPomodoro(state));
                      onCompleteTask(taskId);
                    }}
                  >
                    <CheckIcon />
                    <span>完成任务</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <footer className="pomodoro-overlay-footer">
          <div className="pomodoro-noise-wrap">
            {soundsOpen && <SoundMenu sound={sound} onChoose={chooseSound} />}
            <button
              type="button"
              className="pomodoro-overlay-noise"
              aria-pressed={sound !== null}
              aria-expanded={soundsOpen}
              onClick={() => {
                setSettingsOpen(false);
                setSoundsOpen((open) => !open);
              }}
            >
              <SpeakerIcon />
              <span>{sound ? pomodoroAmbienceLabels[sound] : "环境音"}</span>
            </button>
          </div>
        </footer>
      </div>
    );
  }

  if (variant === "page") {
    return (
      <div
        className="pomodoro-page"
        ref={dock}
        onPointerDown={() => warmPomodoroAudio()}
      >
        <p className="sr-only" role="status">
          {statusLabel(state, finished)}，今日完成 {state.completedCount}{" "}
          个番茄。{announce}
        </p>
        <section className="pomodoro-page-card" aria-label="番茄钟">
          <p className="pomodoro-clock num" role="timer">
            {clock}
          </p>
          <p className="pomodoro-page-status">{statusLabel(state, finished)}</p>
          {state.task && (
            <p className="pomodoro-task" title={state.task.title}>
              {state.task.title}
            </p>
          )}
          <p className="pomodoro-page-count num">
            今天已完成 {state.completedCount} 个番茄
          </p>
          <div className="pomodoro-modes" role="group" aria-label="番茄钟模式">
            {pomodoroModes.map((mode) => (
              <button
                key={mode}
                type="button"
                className={mode === activeMode ? "is-selected" : undefined}
                aria-pressed={mode === activeMode}
                disabled={locked}
                onClick={() => {
                  setFinished(null);
                  commit(selectPomodoroMode(state, mode));
                }}
              >
                {pomodoroModeLabels[mode]}
              </button>
            ))}
          </div>
          {!locked && (
            <div className="pomodoro-settings">
              {pomodoroModes.map((mode) => (
                <div key={mode}>
                  <span>{pomodoroModeLabels[mode]}</span>
                  <button
                    type="button"
                    aria-label={`${pomodoroModeLabels[mode]}减少五分钟`}
                    onClick={() =>
                      commit(
                        setPomodoroDuration(
                          state,
                          mode,
                          state.durations[mode] - 5,
                        ),
                      )
                    }
                  >
                    −
                  </button>
                  <b className="num">{state.durations[mode]} 分钟</b>
                  <button
                    type="button"
                    aria-label={`${pomodoroModeLabels[mode]}增加五分钟`}
                    onClick={() =>
                      commit(
                        setPomodoroDuration(
                          state,
                          mode,
                          state.durations[mode] + 5,
                        ),
                      )
                    }
                  >
                    +
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="pomodoro-page-controls">
            {locked && (
              <button
                type="button"
                className="pomodoro-end"
                onClick={() => {
                  setFinished(null);
                  commit(stopPomodoro(state));
                }}
              >
                结束
              </button>
            )}
            {startFocus ? (
              <StartFocusButton onClick={begin} />
            ) : (
              <button type="button" className="pomodoro-go" onClick={begin}>
                {running ? <PauseIcon /> : <PlayIcon />}
                <span>{barLabel(state)}</span>
              </button>
            )}
          </div>
          <div className="pomodoro-noise-wrap">
            {soundsOpen && <SoundMenu sound={sound} onChoose={chooseSound} />}
            <button
              type="button"
              className="pomodoro-noise"
              aria-pressed={sound !== null}
              aria-expanded={soundsOpen}
              onClick={() => setSoundsOpen((open) => !open)}
            >
              <SpeakerIcon />
              <span>{sound ? pomodoroAmbienceLabels[sound] : "环境音"}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div
      className={`pomodoro-dock pomo-island${locked ? " running is-running" : " is-idle"}`}
      ref={dock}
      onPointerDown={() => warmPomodoroAudio()}
    >
      <p className="sr-only" role="status">
        {statusLabel(state, finished)}，今日完成 {state.completedCount} 个番茄。
        {announce}
      </p>
      {expanded && !locked && (
        <div className="pomodoro-mode-panel">
          <div className="pomodoro-modes" role="group" aria-label="番茄钟模式">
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
          <div className="pomodoro-settings">
            {pomodoroModes.map((mode) => (
              <div key={mode}>
                <span>{pomodoroModeLabels[mode]}</span>
                <button
                  type="button"
                  aria-label={`${pomodoroModeLabels[mode]}减少五分钟`}
                  onClick={() =>
                    commit(
                      setPomodoroDuration(
                        state,
                        mode,
                        state.durations[mode] - 5,
                      ),
                    )
                  }
                >
                  −
                </button>
                <b className="num">{state.durations[mode]} 分钟</b>
                <button
                  type="button"
                  aria-label={`${pomodoroModeLabels[mode]}增加五分钟`}
                  onClick={() =>
                    commit(
                      setPomodoroDuration(
                        state,
                        mode,
                        state.durations[mode] + 5,
                      ),
                    )
                  }
                >
                  +
                </button>
              </div>
            ))}
          </div>
          <div className="pomodoro-mode-panel-foot">
            <div className="pomodoro-noise-wrap">
              {soundsOpen && <SoundMenu sound={sound} onChoose={chooseSound} />}
              <button
                type="button"
                className="pomodoro-noise pomo-chip"
                aria-pressed={sound !== null}
                aria-expanded={soundsOpen}
                onClick={() => setSoundsOpen((open) => !open)}
              >
                <SpeakerIcon />
                <span>{sound ? pomodoroAmbienceLabels[sound] : "环境音"}</span>
              </button>
            </div>
            <span className="pomo-today-count num">
              今日 {state.completedCount} 番茄
            </span>
          </div>
        </div>
      )}
      <section className="pomodoro-bar" aria-label="番茄钟">
        {!locked ? (
          <>
            <button
              type="button"
              className="pomo-clock-btn"
              aria-label="番茄钟设置"
              aria-expanded={expanded}
              title="切换模式或调整时长"
              onClick={() => {
                setExpanded((open) => !open);
                setSoundsOpen(false);
              }}
            >
              <ClockIcon />
            </button>
            <p className="pomodoro-clock pomo-clock num" role="timer">
              {clock}
            </p>
            <button
              type="button"
              className="pomodoro-go pomo-play-btn"
              aria-label={barLabel(state)}
              title={
                state.task
                  ? `专注：${state.task.title}`
                  : barLabel(state)
              }
              onClick={begin}
            >
              <PlayIcon />
            </button>
          </>
        ) : (
          <>
            <span className="pomo-clock-icon" aria-hidden="true">
              <ClockIcon />
            </span>
            <p className="pomodoro-clock pomo-clock num" role="timer">
              {clock}
            </p>
            <span
              className="pomodoro-task pomo-task-name"
              title={state.task?.title || pomodoroModeLabels[activeMode]}
            >
              {state.task?.title || pomodoroModeLabels[activeMode]}
            </span>
            <div className="pomodoro-noise-wrap">
              {soundsOpen && <SoundMenu sound={sound} onChoose={chooseSound} />}
              <button
                type="button"
                className="pomodoro-noise pomo-chip"
                aria-pressed={sound !== null}
                aria-expanded={soundsOpen}
                onClick={() => {
                  setSoundsOpen((open) => !open);
                  setExpanded(false);
                }}
              >
                <SpeakerIcon />
                <span>{sound ? pomodoroAmbienceLabels[sound] : "环境音"}</span>
              </button>
            </div>
            <button
              type="button"
              className="pomodoro-go pomo-toggle-pill"
              onClick={begin}
            >
              {running ? <PauseIcon /> : <PlayIcon />}
              <span>{running ? "暂停" : "继续"}</span>
            </button>
            <button
              type="button"
              className="pomodoro-end pomo-chip"
              onClick={() => {
                const taskId = state.task?.id;
                setFinished(null);
                commit(stopPomodoro(state));
                if (taskId && onCompleteTask) onCompleteTask(taskId);
              }}
            >
              <CheckIcon />
              <span>{state.task && onCompleteTask ? "完成" : "结束"}</span>
            </button>
          </>
        )}
      </section>
    </div>
  );
}

function PlayIcon() {
  return (
    <svg className="svg-icon pomo-fill-icon" viewBox="0 0 24 24" aria-hidden="true">
      <polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg className="svg-icon pomo-fill-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      className="svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="5 12 10 17 19 7" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg
      className="svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M11 5 6 9H2v6h4l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    </svg>
  );
}

function SoundMenu({
  sound,
  onChoose,
}: {
  sound: PomodoroAmbience | null;
  onChoose: (next: PomodoroAmbience | null) => void;
}) {
  return (
    <div className="pomodoro-sounds" role="menu" aria-label="环境音">
      {ambiences.map((item) => (
        <button
          key={item}
          type="button"
          role="menuitemradio"
          aria-checked={sound === item}
          onClick={() => onChoose(item)}
        >
          <AmbienceIcon kind={item} />
          <span>{pomodoroAmbienceLabels[item]}</span>
        </button>
      ))}
      <button type="button" role="menuitem" onClick={() => onChoose(null)}>
        关闭环境音
      </button>
    </div>
  );
}

function AmbienceIcon({ kind }: { kind: PomodoroAmbience }) {
  return (
    <svg
      className="svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "rain" && (
        <>
          <path d="M7 14.5a4 4 0 0 1-.4-7.6 5 5 0 0 1 9.3-1.1 3.4 3.4 0 0 1 1.6 6.5" />
          <path d="M8 17.5v2M12 17.5v2M16 17.5v2" />
        </>
      )}
      {kind === "thunder" && (
        <>
          <path d="M7 13.5a4 4 0 0 1-.4-7.6 5 5 0 0 1 9.3-1.1 3.4 3.4 0 0 1 1.6 6.5" />
          <path d="M12.2 12.5 10 17h2.6L11 21" />
        </>
      )}
      {kind === "wind" && (
        <path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h5a3 3 0 1 1-3 3" />
      )}
      {kind === "blizzard" && (
        <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 5l3 3 3-3M9 19l3-3 3 3M5 10l4-1-1-4M16 19l-1-4 4-1M5 14l4 1-1 4M16 5l-1 4 4 1" />
      )}
      {kind === "night" && (
        <path d="M20 14a8.5 8.5 0 0 1-10-10A8.5 8.5 0 1 0 20 14Z" />
      )}
      {kind === "fire" && (
        <path d="M12 20.5c3.2 0 4.8-2 4.8-4.4 0-2-1.3-3.3-2-4.8-.4 1.1-1.1 1.7-1.7 1.7-.2-1.5-.8-3-2.1-4.5-1 1.8-1.2 3.2-1.2 4.3-1.5 1.6-.8 7.7 2.2 7.7z" />
      )}
      {kind === "waves" && (
        <>
          <path d="M3 9.5c1.6 1.3 2.6 1.3 4.2 0s2.6-1.3 4.2 0 2.6 1.3 4.2 0 2.6-1.3 4.2 0" />
          <path d="M3 15c1.6 1.3 2.6 1.3 4.2 0s2.6-1.3 4.2 0 2.6 1.3 4.2 0 2.6-1.3 4.2 0" />
        </>
      )}
      {kind === "birds" && (
        <>
          <path d="M3 15c3.5-5 6.5-5.5 9.5-1.5" />
          <path d="M12 13.5c3.2-4.2 6-4.5 9-1" />
        </>
      )}
      {kind === "stream" && (
        <>
          <path d="M12 4c1.8 2.4 1.8 3.8 0 6.2S10.2 14 12 17.5" />
          <path d="M7.5 7c1.6 2 1.6 3.2 0 5.4" />
          <path d="M16.5 7c-1.6 2-1.6 3.2 0 5.4" />
        </>
      )}
      {kind === "forest" && (
        <>
          <path d="M12 3.5 6.2 12h3.1L5.8 18h12.4L14.7 12H17.8Z" />
          <path d="M12 18v2.5" />
        </>
      )}
      {kind === "cafe" && (
        <>
          <path d="M6 8h8.5v5.5a3.5 3.5 0 0 1-3.5 3.5H9.5A3.5 3.5 0 0 1 6 13.5z" />
          <path d="M14.5 9.2h2.2a2 2 0 0 1 0 4h-2.2" />
          <path d="M7 20.5h10" />
        </>
      )}
      {kind === "cat" && (
        <>
          <path d="M8.2 11.4 6.4 6.4 11 9.6" />
          <path d="M15.8 11.4 17.6 6.4 13 9.6" />
          <path d="M7.2 13.2a4.8 4.6 0 1 0 9.6 0 4.8 4.6 0 1 0-9.6 0" />
          <circle className="is-mark" cx="10.3" cy="13.4" r="0.7" />
          <circle className="is-mark" cx="13.7" cy="13.4" r="0.7" />
          <path d="M12 14.4v1" />
        </>
      )}
    </svg>
  );
}
