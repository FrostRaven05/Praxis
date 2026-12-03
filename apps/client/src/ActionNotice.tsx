import "./action-notice.css";

export function ActionNotice({
  message,
  actionLabel,
  onAction,
  onDismiss,
  disabled = false,
}: {
  message: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  onDismiss: () => void;
  disabled?: boolean;
}) {
  if (!message) return null;
  return (
    <div className="action-notice" role="status" aria-live="polite">
      <span>{message}</span>
      {onAction && (
        <button type="button" disabled={disabled} onClick={onAction}>
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        className="action-notice-dismiss"
        aria-label="关闭操作提示"
        onClick={onDismiss}
      >
        <svg
          className="svg-icon"
          viewBox="0 0 24 24"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
