import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { feedbackMessage } from "./feedback-message";
import { TaskPanelIcon } from "./TaskPanelIcon";
import "./lan-sync.css";

export function SyncButton({
  sync,
  status,
  state,
  mobile = false,
}: {
  sync: () => Promise<string>;
  status?: string;
  state?: string;
  mobile?: boolean;
}) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  async function click() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice("");
    try {
      setNotice(await sync());
    } catch (error) {
      setNotice(feedbackMessage(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const label = ["同步并刷新", busy ? "正在同步" : status]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      <button
        type="button"
        data-testid={mobile ? "lan-sync-now" : "lan-sync-status"}
        className={mobile ? "pm-icon lan-sync-icon" : "lan-sync-icon"}
        data-state={state}
        disabled={busy}
        aria-busy={busy}
        aria-label={label}
        title={label}
        onClick={() => void click()}
      >
        <TaskPanelIcon name="sync" />
        {state && <span className="lan-sync-indicator" aria-hidden="true" />}
      </button>
      {notice &&
        createPortal(
          <div className="lan-sync-notice" role="status">
            {notice}
          </div>,
          document.body,
        )}
    </>
  );
}
