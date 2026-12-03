import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import type { WorkspaceEntity } from "@praxis/storage-mobile";
import { MobileNavIcon } from "./MobileNavIcon";
import "./mobile-drawer.css";

type Props = {
  triggerRef: RefObject<HTMLButtonElement | null>;
  section: string;
  projectId: string;
  entities: WorkspaceEntity[];
  today: string;
  timeZone: string;
  onClose: () => void;
  onNavigate: (section: string) => void;
  onProject: (id: string) => void;
  onCreateProject: () => void;
};

export function MobileDrawer(props: Props) {
  const { section, projectId, entities, onClose, onNavigate } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      props.triggerRef.current?.focus({ preventScroll: true });
    };
  }, [props.triggerRef]);

  const live = entities.filter((e) => !e.deleted);
  const projects = live.filter(
    (e) =>
      e.kind === "project" && e.data.status === "active" && !e.data.archivedAt,
  );

  function link(key: string, label: string, icon: ReactNode, count?: number) {
    return (
      <button
        type="button"
        className="pm-drawer-link"
        key={key}
        aria-label={label}
        aria-description={
          count !== undefined && count > 0 ? `${count} 项待处理` : undefined
        }
        aria-current={section === key && !projectId ? "page" : undefined}
        onClick={() => onNavigate(key)}
      >
        {icon}
        <span>{label}</span>
        {count !== undefined && count > 0 && <small className="num">{count}</small>}
      </button>
    );
  }

  return (
    <dialog
      ref={dialog}
      className="pm-drawer"
      aria-label="侧边菜单"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          onClose();
      }}
    >
      <nav className="pm-drawer-layout" aria-label="功能菜单">
        <header className="pm-drawer-heading">
          <span className="pm-drawer-brand">
            <b>P</b>Praxis
          </span>
          <button
            type="button"
            ref={closeButton}
            aria-label="关闭菜单"
            onClick={onClose}
          >
            <MobileNavIcon name="close" size={18} />
          </button>
        </header>
        <div className="pm-drawer-scroll">
          <div className="pm-drawer-primary">
            {link("tasks", "今日", <MobileNavIcon name="sun" size={18} />)}
            {link("todos", "杂事", <MobileNavIcon name="todos" size={18} />)}
            {link("calendar", "日历", <MobileNavIcon name="calendar" size={18} />)}
            {link("stats", "复盘", <MobileNavIcon name="stats" size={18} />)}
          </div>
          <section
            className="pm-drawer-group"
            aria-labelledby="drawer-projects"
          >
            <div className="pm-drawer-group-heading">
              <h2 id="drawer-projects">
                项目 <small className="num">{projects.length}</small>
              </h2>
              <button
                type="button"
                aria-label="新建项目"
                onClick={props.onCreateProject}
              >
                <MobileNavIcon name="plus" size={16} />
              </button>
            </div>
            {link("projects", "全部项目", <MobileNavIcon name="projects" size={18} />)}
            {projects.map((project) => {
              const name = String(project.data.title ?? "未命名项目");
              const projectTasks = live.filter(
                (e) =>
                  e.kind === "task" &&
                  e.data.projectId === project.id &&
                  e.data.status !== "cancelled",
              );
              const doneCount = projectTasks.filter(
                (e) => e.data.status === "completed",
              ).length;
              const openCount = projectTasks.length - doneCount;
              const progressPct = projectTasks.length
                ? Math.round((doneCount / projectTasks.length) * 100)
                : 0;
              return (
                <button
                  key={project.id}
                  type="button"
                  className="pm-drawer-link pm-drawer-project"
                  aria-label={`打开项目：${name}`}
                  aria-current={projectId === project.id ? "page" : undefined}
                  onClick={() => props.onProject(project.id)}
                >
                  <span className="pm-drawer-project-badge" aria-hidden="true">
                    {Array.from(name.trim())[0]?.toUpperCase() || "项"}
                  </span>
                  <div className="pm-drawer-project-info">
                    <span className="pm-drawer-project-name">{name}</span>
                    {projectTasks.length > 0 && (
                      <span className="pm-drawer-project-bar" aria-hidden="true">
                        <i style={{ width: `${progressPct}%` }} />
                      </span>
                    )}
                  </div>
                  <small className="pm-drawer-project-count num">
                    {projectTasks.length > 0
                      ? openCount > 0
                        ? `${openCount}`
                        : "完成"
                      : "0"}
                  </small>
                </button>
              );
            })}
            {!projects.length && (
              <p className="pm-drawer-empty">还没有项目，点击右上角添加</p>
            )}
          </section>
          <section className="pm-drawer-group" aria-label="更多功能">
            {link("repeat", "重复任务", <MobileNavIcon name="history" size={18} />)}
            {link("records", "记录", <MobileNavIcon name="todos" size={18} />)}
            {link("review", "每周回顾", <MobileNavIcon name="sparkle" size={18} />)}
          </section>
        </div>
        <footer className="pm-drawer-footer">
          {link("trash", "回收站", <MobileNavIcon name="trash" size={18} />)}
          {link("settings", "我的", <MobileNavIcon name="settings" size={18} />)}
        </footer>
      </nav>
    </dialog>
  );
}
