import { feedbackMessage } from "./feedback-message";
import { useEffect, useMemo, useState } from "react";
import {
  personalProjectList,
  projectStates,
  type WorkSnapshot,
} from "@praxis/application";
import { ProjectIcon, projectSwatchColor } from "./ProjectIcon";
import "./personal-projects.css";

function useProjectRows(work: WorkSnapshot) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  return useMemo(() => personalProjectList(work, now), [work, now]);
}

export function PersonalProjectProgress({
  work,
  projectId,
}: {
  work: WorkSnapshot;
  projectId: string;
}) {
  const row = useProjectRows(work).find((r) => r.project.id === projectId);
  return row ? (
    <ProjectProgress
      row={row}
      hasTasks={work.tasks.some((t) => t.projectId === projectId)}
    />
  ) : null;
}

function ProjectProgress({
  row,
  hasTasks,
}: {
  row: ReturnType<typeof personalProjectList>[number];
  hasTasks: boolean;
}) {
  const p = row.progress;
  const pct = p?.percentage ?? 0;
  return (
    <div className="personal-project-progress" aria-label="项目任务进度">
      {p ? (
        <>
          {p.total > 0 && (
            <div className="progress-track" aria-label="完成比例">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          )}
          <span className="num">
            {p.total
              ? `${p.done}/${p.total} (${pct}%)`
              : hasTasks
                ? "暂无计入进度的任务"
                : "还没有任务"}
          </span>
          {p.overdue ? (
            <span className="personal-project-overdue num">
              逾期 {p.overdue}
            </span>
          ) : null}
        </>
      ) : (
        <span role="alert">
          {feedbackMessage(row.error)}，请打开原项目检查。
        </span>
      )}
    </div>
  );
}

export function PersonalProjectList({
  work,
  disabled,
  onOpen,
  onCreate,
  onAiCreate,
  onEdit,
}: {
  work: WorkSnapshot;
  disabled: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onAiCreate?: () => void;
  onEdit?: (id: string) => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const rows = useProjectRows(work);
  const visible = rows.filter(
    (r) =>
      showArchived ||
      !(r.project.archivedAt || r.project.status === "archived"),
  );
  const activeIds = rows
    .filter((r) => !(r.project.archivedAt || r.project.status === "archived"))
    .map((r) => r.project.id);

  return (
    <section className="personal-project-list" aria-label="个人项目列表">
      <header>
        <div>
          <h2>我的项目</h2>
          <small>项目是任务的主题分组，在项目里拆解任务</small>
        </div>
        <div className="personal-project-header-actions">
          {onAiCreate && (
            <button
              type="button"
              className="btn-iris-soft ai-planner-launch"
              disabled={disabled}
              onClick={onAiCreate}
            >
              <ProjectIcon name="spark" />
              <span>AI 拆解新建</span>
            </button>
          )}
          <button
            type="button"
            className="primary btn-primary"
            disabled={disabled}
            onClick={onCreate}
          >
            新建项目
          </button>
        </div>
      </header>
      {rows.some(
        (r) => r.project.archivedAt || r.project.status === "archived",
      ) && (
        <label className="personal-project-archive">
          <input
            type="checkbox"
            checked={showArchived}
            disabled={disabled}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          显示已归档项目
        </label>
      )}
      {visible.map((row) => {
        const isArchived = !!row.project.archivedAt;
        const statusLabel = isArchived
          ? "已归档"
          : row.project.status !== "active"
            ? (projectStates[row.project.status] ?? row.project.status)
            : "";
        return (
          <article
            className="personal-project-card"
            key={row.project.id}
            data-project-id={row.project.id}
          >
            <button
              type="button"
              className="personal-project-open"
              disabled={disabled}
              onClick={() => onOpen(row.project.id)}
            >
              <span className="personal-project-title-wrap">
                <span
                  className="proj-swatch"
                  style={{
                    background: projectSwatchColor(row.project.id, activeIds),
                  }}
                  aria-hidden="true"
                />
                <strong>{row.project.name}</strong>
              </span>
              {statusLabel && (
                <span className="personal-project-state-note">
                  {statusLabel}
                </span>
              )}
            </button>
            {row.project.outcome && <p>{row.project.outcome}</p>}
            {row.project.targetDate && (
              <small className="num">目标日期 {row.project.targetDate}</small>
            )}
            <ProjectProgress
              row={row}
              hasTasks={work.tasks.some((t) => t.projectId === row.project.id)}
            />
            {onEdit && (
              <div className="personal-project-card-actions">
                <button
                  type="button"
                  className="chip-btn"
                  disabled={disabled}
                  onClick={() => onEdit(row.project.id)}
                >
                  编辑基本信息
                </button>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
