export type ProjectIconName =
  | "tasks"
  | "gantt"
  | "board"
  | "folder"
  | "plus"
  | "settings"
  | "archive"
  | "arrow"
  | "edit"
  | "spark"
  | "play"
  | "check"
  | "close"
  | "chart"
  | "clock";

export function projectSwatchColor(
  projectId: string,
  orderedIds?: readonly string[],
): string {
  if (orderedIds && orderedIds.length > 0) {
    const index = orderedIds.indexOf(projectId);
    if (index >= 0) return `var(--proj-${(index % 3) + 1})`;
  }
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return `var(--proj-${(hash % 3) + 1})`;
}

export function ProjectIcon({ name }: { name: ProjectIconName }) {
  return (
    <svg
      className="project-icon svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "plus" ? (
        <path d="M12 5v14M5 12h14" />
      ) : name === "settings" ? (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </>
      ) : name === "archive" ? (
        <>
          <rect x="3" y="4" width="18" height="4" rx="1" />
          <path d="M5 8v12h14V8M9 12h6" />
        </>
      ) : name === "arrow" ? (
        <path d="m9 5 7 7-7 7" />
      ) : name === "edit" ? (
        <path d="m15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14Z" />
      ) : name === "folder" ? (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      ) : name === "tasks" ? (
        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
      ) : name === "gantt" ? (
        <path d="M4 3v18M8 6h8M12 12h9M8 18h6" />
      ) : name === "spark" ? (
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      ) : name === "play" ? (
        <polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none" />
      ) : name === "check" ? (
        <polyline points="5 12 10 17 19 7" />
      ) : name === "close" ? (
        <path d="M18 6 6 18M6 6l12 12" />
      ) : name === "chart" ? (
        <path d="M4 19h16M7 16v-5M12 16V8M17 16v-8" />
      ) : name === "clock" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      ) : (
        <>
          <rect x="3" y="4" width="5" height="16" rx="1" />
          <rect x="10" y="4" width="5" height="10" rx="1" />
          <rect x="17" y="4" width="4" height="13" rx="1" />
        </>
      )}
    </svg>
  );
}
