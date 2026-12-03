import { useEffect, useMemo, useState } from "react";
import { personalProjectList, type WorkSnapshot } from "@praxis/application";
import { feedbackMessage } from "./feedback-message";
import { readPersonalWork } from "./personal-task-storage";
import { ProjectIcon, projectSwatchColor } from "./ProjectIcon";
import { useProjectList } from "./useProjectList";

export function ProjectNavigation({
  revision,
  dayWorkspace,
  disabled,
  selectedId,
  onSelect,
  onCreate,
}: {
  revision: number;
  dayWorkspace?: WorkSnapshot | null | undefined;
  disabled: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
}) {
  const { items, error, loading, reload } = useProjectList(revision);
  const [separateWorkspace, setWork] = useState<WorkSnapshot | null>(null);

  const shared = dayWorkspace !== undefined;
  const work = shared ? dayWorkspace : separateWorkspace;
  useEffect(() => {
    if (shared) return;
    let active = true;
    let sequence = 0;
    const read = () => {
      const request = ++sequence;
      void readPersonalWork()
        .then((next) => {
          if (active && request === sequence) setWork(next);
        })
        .catch(() => {});
    };
    read();
    window.addEventListener("focus", read);
    window.addEventListener("praxis-lan-sync", read);
    return () => {
      active = false;
      window.removeEventListener("focus", read);
      window.removeEventListener("praxis-lan-sync", read);
    };
  }, [revision, shared]);

  const progressMap = useMemo(() => {
    const map = new Map<string, { done: number; total: number }>();
    if (!work) return map;
    for (const row of personalProjectList(work, new Date())) {
      if (row.progress) {
        map.set(row.project.id, {
          done: row.progress.done,
          total: row.progress.total,
        });
      }
    }
    return map;
  }, [work]);

  const visible = items.filter(
    (project) => project.status !== "archived" && !project.archivedAt,
  );
  const visibleIds = visible.map((project) => project.id);

  return (
    <section className="sidebar-projects proj-section" aria-label="项目导航">
      <div className="sidebar-project-heading proj-head">
        <h2>
          项目 <span className="sidebar-project-count num">{visible.length}</span>
        </h2>
        <button
          type="button"
          className="new-project-button proj-add-mini"
          aria-label="新建项目"
          title="新建项目"
          disabled={disabled}
          onClick={onCreate}
        >
          <ProjectIcon name="plus" />
          <span>新建</span>
        </button>
      </div>
      {error ? (
        <p className="sidebar-project-message" role="alert">
          {feedbackMessage(error)}
          <button type="button" onClick={reload}>
            重试
          </button>
        </p>
      ) : loading && items.length === 0 ? (
        <p className="sidebar-project-message" role="status">
          正在读取…
        </p>
      ) : null}
      <nav className="sidebar-project-list nav-list" aria-label="项目列表">
        {visible.map((project) => {
          const progress = progressMap.get(project.id);
          const remaining = progress
            ? Math.max(0, progress.total - progress.done)
            : 0;
          const tooltip = [project.name, project.outcome.trim()]
            .filter(Boolean)
            .join(" — ");
          const active = selectedId === project.id;
          return (
            <button
              type="button"
              key={project.id}
              title={tooltip}
              aria-current={active ? "page" : undefined}
              disabled={disabled}
              className={
                active
                  ? "project-card nav-item active selected"
                  : "project-card nav-item"
              }
              onClick={() => onSelect(project.id)}
            >
              <span className="nav-left">
                <span
                  className="proj-swatch"
                  style={{
                    background: projectSwatchColor(project.id, visibleIds),
                  }}
                  aria-hidden="true"
                />
                <span className="proj-title">{project.name}</span>
              </span>
              {remaining > 0 && (
                <span
                  className="nav-count sidebar-project-pct num"
                  aria-label={`剩余 ${remaining} 项`}
                >
                  {remaining}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </section>
  );
}
