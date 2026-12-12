export type MobileIconName =
  | "todos"
  | "projects"
  | "tasks"
  | "sun"
  | "dawn"
  | "moon"
  | "calendar"
  | "focus"
  | "clock"
  | "stats"
  | "settings"
  | "history"
  | "zone"
  | "play"
  | "pause"
  | "more"
  | "sparkle"
  | "back"
  | "update"
  | "trash"
  | "edit"
  | "plus"
  | "close"
  | "check"
  | "menu"
  | "chevronDown"
  | "chevronRight"
  | "chevronLeft"
  | "sound"
  | "sliders";

export function MobileNavIcon({
  name,
  size,
  className,
}: {
  name: MobileIconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      width={size}
      height={size}
    >
      {name === "sun" ? (
        <>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </>
      ) : name === "dawn" ? (
        <>
          <path d="M12 4.5v2.5M5.2 8.8l1.7 1.7M18.8 8.8l-1.7 1.7M3 16.5h18" />
          <path d="M7.5 16.5a4.5 4.5 0 0 1 9 0" />
        </>
      ) : name === "moon" ? (
        <path d="M19.5 14.2A7.5 7.5 0 0 1 9.8 4.5a7.5 7.5 0 1 0 9.7 9.7Z" />
      ) : name === "tasks" ? (
        <path d="M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10" />
      ) : name === "todos" ? (
        <>
          <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
          <path d="M14 3.5V8h4.5M8 12.5h8M8 16.5h5" />
        </>
      ) : name === "projects" ? (
        <path d="M3 7a2 2 0 0 1 2-2h4.6l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
      ) : name === "calendar" ? (
        <>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18M7 14h2m6 0h2m-10 4h2m6 0h2" />
        </>
      ) : name === "focus" ? (
        <>
          <circle cx="12" cy="13.5" r="7.5" />
          <path d="M10 3h4m-2 0v3m0 4.5v3l2 1.5" />
        </>
      ) : name === "clock" ? (
        <>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </>
      ) : name === "stats" ? (
        <>
          <path d="M4 20V4m0 16h16M7.5 14l3.5-3.5 3.5 2.5 4.5-6" />
          <path d="M16.5 7h2.5v2.5" />
        </>
      ) : name === "settings" ? (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4.5 20.5v-1.5a7.5 7.5 0 0 1 15 0v1.5" />
        </>
      ) : name === "zone" ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18" />
        </>
      ) : name === "history" ? (
        <>
          <path d="M3.5 11.5a8.5 8.5 0 1 1 2 6.5M3.5 4.5v6.5H10" />
          <path d="M12 7.5v4.5l3 2" />
        </>
      ) : name === "more" ? (
        <>
          <circle cx="5.5" cy="12" r="1" />
          <circle cx="12" cy="12" r="1" />
          <circle cx="18.5" cy="12" r="1" />
        </>
      ) : name === "sparkle" ? (
        <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7Z" />
      ) : name === "back" || name === "chevronLeft" ? (
        <path d="m15 18-6-6 6-6" />
      ) : name === "chevronRight" ? (
        <path d="m9 6 6 6-6 6" />
      ) : name === "chevronDown" ? (
        <path d="m6 9 6 6 6-6" />
      ) : name === "pause" ? (
        <path d="M9 5.5v13M15 5.5v13" />
      ) : name === "update" ? (
        <>
          <path d="M12 3v11m0 0-4-4m4 4 4-4" />
          <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
        </>
      ) : name === "trash" ? (
        <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5" />
      ) : name === "edit" ? (
        <path d="M15 5l4 4M4 20l4.6-1L21 6.6a1.5 1.5 0 0 0 0-2.1l-1.5-1.5a1.5 1.5 0 0 0-2.1 0L5 15.4 4 20z" />
      ) : name === "plus" ? (
        <path d="M12 5v14M5 12h14" />
      ) : name === "close" ? (
        <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
      ) : name === "check" ? (
        <path d="m5 12.5 4.5 4.5L19 7.5" />
      ) : name === "menu" ? (
        <path d="M4 7h16M4 12h16M4 17h16" />
      ) : name === "sound" ? (
        <>
          <path d="M4.5 10H7l4-3v10l-4-3H4.5z" />
          <path d="M15 8.8a4.5 4.5 0 0 1 0 6.4" />
        </>
      ) : name === "sliders" ? (
        <path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 4.5v5M8 14.5v5" />
      ) : (
        <path d="m8 5.5 10 6.5-10 6.5Z" />
      )}
    </svg>
  );
}
