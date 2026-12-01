import { useEffect, useState } from "react";
import type { WorkspaceEntity } from "@praxis/storage-mobile";
import type { SyncedEntity } from "./LanSyncStatus";
import { invoke } from "./native-recovery";
import { feedbackMessage } from "./feedback-message";
import { StatisticsView } from "./mobile/StatisticsView";
import { ReviewView } from "./ReviewView";

export function DesktopReview({
  today,
  timeZone,
  onBusyChange,
}: {
  today: string;
  timeZone: string;
  onBusyChange: (busy: boolean) => void;
}) {
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [entities, setEntities] = useState<WorkspaceEntity[] | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    if (writing) return;
    let active = true,
      revision = 0;
    const read = async () => {
      const request = ++revision;
      try {
        const rows = await invoke<SyncedEntity[]>("lan_entity_snapshot");
        if (active && request === revision) {
          setEntities(
            rows.filter(
              (e): e is WorkspaceEntity =>
                e.kind === "task" || e.kind === "focus",
            ),
          );
          setError("");
        }
      } catch (e) {
        if (active && request === revision) setError(feedbackMessage(e));
      }
    };
    void read();
    window.addEventListener("praxis-lan-sync", read);
    return () => {
      active = false;
      window.removeEventListener("praxis-lan-sync", read);
    };
  }, [retry, writing]);
  return (
    <section className="today desktop-review" aria-label="复盘">
      <div className="today-content">
        <h1>复盘</h1>
        {writing ? (
          <>
            <button disabled={busy} onClick={() => setWriting(false)}>
              返回数据复盘
            </button>
            <ReviewView onBusyChange={setBusy} />
          </>
        ) : (
          <>
            {error && (
              <p role="alert">
                {error}{" "}
                <button onClick={() => setRetry((n) => n + 1)}>重试</button>
              </p>
            )}
            {entities ? (
              <StatisticsView
                entities={entities}
                today={today}
                timeZone={timeZone}
                onReview={() => setWriting(true)}
              />
            ) : (
              !error && <p role="status">正在读取复盘数据…</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
