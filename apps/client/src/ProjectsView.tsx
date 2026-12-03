import { feedbackMessage } from "./feedback-message";
import { PersonalTodoHome } from "./PersonalTodoHome";
import { PersonalProjectForm } from "./PersonalProjectForm";
import { desktopProjectSave } from "./personal-project-storage";
import { personalTasks } from "./personal-task-storage";
import { personalProjectList, projectStates, type WorkSnapshot } from "@praxis/application";
import { useLanRefresh } from "./useLanRefresh";
import { ProjectIcon, projectSwatchColor } from "./ProjectIcon";
import { KanbanView } from "./KanbanView";
import { TaskActionMenu } from "./TaskActionMenu";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Projects, type Project, type ProjectTask } from "@praxis/application";
import { projectStorage } from "./storage";
import { ProjectTaskPanel } from "./ProjectTaskPanel";
import { ProjectTaskPanelContext } from "./project-task-panel-context";

export const projects = new Projects(projectStorage);
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ProjectsView({
  selectedId,
  onSelect: setSelectedId,
  onProjectsChanged,
  navigationRevision,
  onBusyChange,
  form,
  onFormChange: setForm,
  onSettings,
  onCancelForm,
  onOpenPersonalAgent,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onProjectsChanged: () => void;
  navigationRevision: number;
  onBusyChange: (busy: boolean) => void;
  form: "new" | "edit" | null;
  onFormChange: (form: "new" | "edit" | null) => void;
  onSettings: () => void;
  onCancelForm: () => void;
  onOpenPersonalAgent?: (
    mode: "decompose" | "next",
    projectId?: string,
    initialInput?: string,
  ) => void;
}) {
  const [work, setWork] = useState<WorkSnapshot | null>(null);
  const [formLocked, setFormLocked] = useState(false);
  const [mode, setMode] = useState<"tasks" | "board">("tasks");
  const [showCancelled, setShowCancelled] = useState(false);
  const [taskBusy, setTaskBusy] = useState(false);
  const [viewBusy, setViewBusy] = useState(false);
  const [panelTaskId, setPanelTaskId] = useState<string | null>(null);
  const [panelLocked, setPanelLocked] = useState(false);
  const [panelRevision, setPanelRevision] = useState(0);
  const panelFlush = useRef<() => Promise<boolean>>(() =>
    Promise.resolve(true),
  );
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const panelRequest = useRef(0);
  const [items, setItems] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const locked = taskBusy || formLocked || viewBusy || panelLocked;

  useEffect(() => {
    panelRequest.current++;
    setPanelTaskId(null);
    setPanelLocked(false);
    panelFlush.current = () => Promise.resolve(true);
  }, [selectedId, navigationRevision, form]);

  useLanRefresh(
    () =>
      Promise.all([
        projectStorage.listProjects(),
        selectedId
          ? projectStorage.projectTasks(selectedId)
          : Promise.resolve([]),
        personalTasks.read(),
      ]),
    ([next, rows, personal]) => {
      setWork(personal.work);
      setItems(next);
      setTasks(rows);
    },
    locked || form !== null,
    selectedId,
  );

  useEffect(() => {
    onBusyChange(locked);
    return () => onBusyChange(false);
  }, [locked, onBusyChange]);

  const query = useRef(0);
  const selected = items.find((p) => p.id === selectedId);
  const panelTask = tasks.find((task) => task.taskId === panelTaskId);
  const activeIds = useMemo(
    () =>
      items
        .filter((p) => p.status !== "archived" && !p.archivedAt)
        .map((p) => p.id),
    [items],
  );

  const progress = useMemo(() => {
    if (!selected) return { done: 0, total: 0, pct: 0, overdue: 0 };
    if (work) {
      const row = personalProjectList(work, new Date()).find(
        (item) => item.project.id === selected.id,
      );
      if (row?.progress) {
        return {
          done: row.progress.done,
          total: row.progress.total,
          pct: row.progress.percentage ?? 0,
          overdue: row.progress.overdue,
        };
      }
    }
    const root = tasks.filter(
      (task) => !task.parentTaskId && task.status !== "cancelled",
    );
    const done = root.filter((task) => task.status === "completed").length;
    const total = root.length;
    return {
      done,
      total,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
      overdue: 0,
    };
  }, [selected, work, tasks]);

  async function openTask(taskId: string, trigger: HTMLButtonElement) {
    if (viewBusy || loading) return;
    const request = ++panelRequest.current;
    if (!(await panelFlush.current()) || request !== panelRequest.current)
      return;
    panelTrigger.current = trigger;
    setPanelTaskId((current) => (current === taskId ? null : taskId));
    setPanelLocked(false);
  }

  function closeTask() {
    panelRequest.current++;
    setPanelTaskId(null);
    setPanelLocked(false);
    panelFlush.current = () => Promise.resolve(true);
    if (panelTrigger.current?.isConnected) panelTrigger.current.focus();
    else
      document
        .querySelector<HTMLInputElement>(
          ".is-project-tasks [data-personal-capture]",
        )
        ?.focus();
  }

  const refresh = useCallback(
    async (id: string | null, reportFailure = false) => {
      const token = ++query.current;
      setLoading(true);
      try {
        const [next, rows, personal] = await Promise.all([
          projectStorage.listProjects(),
          id ? projectStorage.projectTasks(id) : Promise.resolve([]),
          personalTasks.read(),
        ]);
        if (token === query.current) {
          setWork(personal.work);
          setItems(next);
          onProjectsChanged();
          setTasks(rows);
          setError("");
        }
      } catch (e) {
        if (token === query.current) setError(errorText(e));
        if (reportFailure) throw e;
      } finally {
        if (token === query.current) setLoading(false);
      }
    },
    [onProjectsChanged],
  );

  useEffect(() => {
    setTasks([]);
    void refresh(selectedId);
    const focus = () => window.dispatchEvent(new Event("praxis-lan-sync"));
    window.addEventListener("focus", focus);
    return () => {
      query.current++;
      window.removeEventListener("focus", focus);
    };
  }, [selectedId, refresh]);

  const canModifySelected =
    selected !== undefined &&
    (selected.status === undefined || selected.status === "active") &&
    !selected.archivedAt;

  return (
    <ProjectTaskPanelContext.Provider
      value={{
        selectedTaskId: panelTaskId,
        disabled: locked || loading,
        open: openTask,
      }}
    >
      <section
        className="today projects-view simple-project-workspace"
        aria-labelledby="projects-heading"
      >
        <div className="today-content focus-measure wide focus-measure-wide">
          <h1 id="projects-heading" className="sr-only">
            项目
          </h1>
          {error && (
            <p role="alert" className="error">
              {feedbackMessage(error)}{" "}
              <button
                type="button"
                disabled={loading}
                onClick={() => void refresh(selectedId)}
              >
                重新读取项目
              </button>
            </p>
          )}
          <div className="project-body">
            {form && (
              <PersonalProjectForm
                key={form === "new" ? "new" : selectedId}
                initial={form === "edit" ? (selected ?? null) : null}
                createSave={() =>
                  desktopProjectSave(form === "edit" ? (selected ?? null) : null)
                }
                modal
                onBusyChange={setFormLocked}
                onCancel={onCancelForm}
                {...(form === "new" && onOpenPersonalAgent
                  ? {
                      onSwitchToAi: (seed: string) => {
                        onCancelForm();
                        onOpenPersonalAgent("decompose", undefined, seed);
                      },
                    }
                  : {})}
                onSaved={async (id) => {
                  await refresh(id, true);
                  setSelectedId(id);
                  setForm(null);
                }}
              />
            )}
            {form !== "new" && selected && (
              <>
                {(selected.status === "archived" || !!selected.archivedAt) && (
                  <button
                    type="button"
                    className="project-back-button btn-ghost"
                    onClick={onSettings}
                  >
                    <ProjectIcon name="arrow" />
                    <span>返回归档项目</span>
                  </button>
                )}
                <header className="project-summary proj-hero">
                  <div className="proj-hero-top">
                    <div className="proj-hero-info">
                      <div className="project-heading">
                        <span
                          className="proj-swatch proj-swatch-lg"
                          style={{
                            background: projectSwatchColor(
                              selected.id,
                              activeIds,
                            ),
                          }}
                          aria-hidden="true"
                        />
                        <h2>{selected.name}</h2>
                        {selected.status && selected.status !== "active" && (
                          <span
                            className="proj-state-note"
                            data-state={selected.status}
                          >
                            {projectStates[selected.status] ?? selected.status}
                          </span>
                        )}
                        <button
                          type="button"
                          className="project-settings-button icon-btn"
                          aria-label="项目设置"
                          title="项目设置"
                          disabled={locked || loading}
                          onClick={() => setForm("edit")}
                        >
                          <ProjectIcon name="settings" />
                        </button>
                      </div>
                      {selected.outcome && (
                        <p className="project-outcome">{selected.outcome}</p>
                      )}
                      <div className="proj-hero-meta">
                        <div
                          className="progress-track"
                          aria-label="项目任务进度"
                        >
                          <div
                            className="progress-fill"
                            style={{ width: `${progress.pct}%` }}
                          />
                        </div>
                        <span className="proj-progress-count num">
                          {progress.total > 0
                            ? `${progress.done}/${progress.total}`
                            : "0/0"}
                        </span>
                        {progress.overdue > 0 && (
                          <span className="proj-overdue-note num">
                            逾期 {progress.overdue}
                          </span>
                        )}
                        {selected.targetDate && (
                          <span className="proj-target-date num">
                            目标 {selected.targetDate}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="project-summary-aside proj-hero-actions">
                      <div className="project-view-controls">
                        <div
                          className="project-view-tabs seg"
                          role="tablist"
                          aria-label="项目视图"
                        >
                          {(
                            [
                              ["tasks", "列表"],
                              ["board", "看板"],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              type="button"
                              role="tab"
                              aria-label={label}
                              title={label}
                              key={key}
                              id={"project-view-" + key}
                              aria-controls="project-view-content"
                              className={mode === key ? "active" : undefined}
                              disabled={locked}
                              tabIndex={mode === key ? 0 : -1}
                              aria-selected={mode === key}
                              onClick={() => setMode(key)}
                              onKeyDown={(event) => {
                                if (
                                  locked ||
                                  ![
                                    "ArrowLeft",
                                    "ArrowRight",
                                    "Home",
                                    "End",
                                  ].includes(event.key)
                                )
                                  return;
                                event.preventDefault();
                                const keys = ["tasks", "board"] as const;
                                const index =
                                  event.key === "Home"
                                    ? 0
                                    : event.key === "End"
                                      ? keys.length - 1
                                      : (keys.indexOf(key) +
                                          (event.key === "ArrowRight"
                                            ? 1
                                            : keys.length - 1)) %
                                        keys.length;
                                const next = keys[index]!;
                                setMode(next);
                                document
                                  .getElementById("project-view-" + next)
                                  ?.focus();
                              }}
                            >
                              <ProjectIcon name={key} />
                              <span>{label}</span>
                            </button>
                          ))}
                        </div>
                        {mode === "board" &&
                          tasks.some((task) => task.status === "cancelled") && (
                            <TaskActionMenu label="任务筛选" disabled={locked}>
                              {(close) => (
                                <button
                                  type="button"
                                  aria-pressed={showCancelled}
                                  onClick={() => {
                                    setShowCancelled(!showCancelled);
                                    close();
                                  }}
                                >
                                  {showCancelled
                                    ? "隐藏已取消任务"
                                    : "显示已取消任务"}
                                </button>
                              )}
                            </TaskActionMenu>
                          )}
                      </div>
                      {onOpenPersonalAgent && (
                        <div className="ai-planner-launch-group">
                          <button
                            type="button"
                            className="btn-iris-soft ai-planner-launch"
                            disabled={locked || loading || !canModifySelected}
                            onClick={() =>
                              onOpenPersonalAgent("decompose", selected.id)
                            }
                          >
                            <ProjectIcon name="spark" />
                            <span>AI 拆成步骤</span>
                          </button>
                          <button
                            type="button"
                            className="chip-btn proj-copilot-btn"
                            disabled={locked || loading || !canModifySelected}
                            onClick={() =>
                              onOpenPersonalAgent("next", selected.id)
                            }
                          >
                            <ProjectIcon name="spark" />
                            <span>助手</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </header>
                <section
                  className="project-tasks-card project-tasks-surface"
                  aria-label="项目任务工作区"
                >
                  {loading && (
                    <p className="project-loading" role="status">
                      正在读取任务…
                    </p>
                  )}
                  <div
                    id="project-view-content"
                    role="tabpanel"
                    aria-labelledby={"project-view-" + mode}
                  >
                    {mode === "board" && (
                      <KanbanView
                        key={"board:" + selected.id}
                        projectId={selected.id}
                        canCreate={canModifySelected}
                        tasks={tasks}
                        showCancelled={showCancelled}
                        disabled={loading || panelLocked}
                        onBusyChange={setViewBusy}
                        onAddTask={(title) => projects.add(selected.id, title)}
                        onSaved={() => refresh(selected.id, true)}
                      />
                    )}
                    {mode === "tasks" && (
                      <PersonalTodoHome
                        key={selected.id}
                        projectId={selected.id}
                        embedded
                        revision={work?.tasks
                          .map((t) => t.id + ":" + t.version)
                          .join("|")}
                        externalBusy={
                          loading || viewBusy || panelLocked || formLocked
                        }
                        onBusyChange={setTaskBusy}
                        onOpenProject={setSelectedId}
                        onChanged={() => void refresh(selected.id)}
                      />
                    )}
                  </div>
                </section>
              </>
            )}
            {!selected && !form && !loading && !error && (
              <p className="project-empty-hint" role="status">
                该项目已移除，请从侧栏选择项目。
              </p>
            )}
          </div>
        </div>
      </section>
      {!form && selected && panelTask && (
        <ProjectTaskPanel
          key={panelTask.taskId + ":" + panelRevision}
          task={panelTask}
          projectName={selected.name}
          projectId={selected.id}
          flush={panelFlush}
          onSaved={() => refresh(selected.id, true)}
          onClose={closeTask}
          onLockedChange={setPanelLocked}
          onReload={() => setPanelRevision((revision) => revision + 1)}
        />
      )}
    </ProjectTaskPanelContext.Provider>
  );
}
