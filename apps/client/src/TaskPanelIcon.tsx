export function TaskPanelIcon({
  name,
}: {
  name:
    | "clock"
    | "work"
    | "check"
    | "box"
    | "folder"
    | "criteria"
    | "close"
    | "inbox"
    | "sun"
    | "sync"
    | "branch"
    | "chevron"
    | "spark"
    | "play"
    | "plus";
}) {
  return (
    <svg
      className="task-panel-icon svg-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "clock" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      ) : name === "work" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v6M12 17h.01" />
        </>
      ) : name === "sync" ? (
        <>
          <path d="M21 12a9 9 0 0 0-9-9 9 9 0 0 0-6.7 3L3 8" />
          <path d="M3 3v5h5" />
          <path d="M3 12a9 9 0 0 0 9 9 9 9 0 0 0 6.7-3L21 16" />
          <path d="M21 21v-5h-5" />
        </>
      ) : name === "box" ? (
        <rect x="4" y="4" width="16" height="16" rx="3" />
      ) : name === "check" ? (
        <polyline points="5 12 10 17 19 7" />
      ) : name === "folder" ? (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
      ) : name === "criteria" ? (
        <path d="m3 7 2 2 3-3M11 7h10m-18 9 2 2 3-3M11 16h10" />
      ) : name === "close" ? (
        <path d="M18 6 6 18M6 6l12 12" />
      ) : name === "chevron" ? (
        <path d="m9 6 6 6-6 6" />
      ) : name === "inbox" ? (
        <>
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </>
      ) : name === "sun" ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </>
      ) : name === "spark" ? (
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      ) : name === "play" ? (
        <polygon points="7 5 19 12 7 19 7 5" fill="currentColor" stroke="none" />
      ) : name === "plus" ? (
        <path d="M12 5v14M5 12h14" />
      ) : (
        <path d="M5 3v13a4 4 0 0 0 4 4h8M5 7h12m0-3 3 3-3 3m0 7 3 3-3 3" />
      )}
    </svg>
  );
}
