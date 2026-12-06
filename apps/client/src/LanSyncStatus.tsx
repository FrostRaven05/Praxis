import { ConflictChoices } from "./ConflictChoices";
import { feedbackMessage } from "./feedback-message";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke, isTauri } from "./native-recovery";
import { SyncButton } from "./SyncButton";
type Status = {
  state?: string;
  message?: string;
  lastSuccess?: string;
  entityConflicts?: number;
  entityPending?: number;
  entityCursor?: number;
  generation?: string | null;
};
const dataRevision = (s: Status) =>
  `${s.generation ?? ""}:${s.entityCursor ?? 0}`;
export type SyncedEntity = {
  id: string;
  kind: string;
  version: number;
  data: Record<string, unknown>;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
};
type Conflict = {
  operationId: string;
  local: SyncedEntity[];
  remote: SyncedEntity[];
  bases?: Record<string, Record<string, unknown>>;
  message: string;
  token: string;
};
type Resolution = {
  operationId: string;
  resolutionId: string;
  decision: "local" | "remote" | "merge";
  token: string;
  merged: SyncedEntity[] | null;
};
export function LanSyncStatus({ onRefresh }: { onRefresh: () => void }) {
  const [status, setStatus] = useState<Status>({}),
    [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Resolution | null>(null),
    [open, setOpen] = useState(false);
  const [readError, setReadError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const manualRevision = useRef(0);
  const lastRevision = useRef("");
  function close() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus();
  }
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let polling = false;
    let pushTimer: ReturnType<typeof setTimeout> | null = null;
    let pushing = false;
    let queuedPush = false;

    const applyStatus = async (s: Status, revisionAtStart: number) => {
      if (!active || revisionAtStart !== manualRevision.current) return;
      setStatus(s);
      const revision = dataRevision(s);
      if (s.lastSuccess && revision !== lastRevision.current) {
        lastRevision.current = revision;
        onRefresh();
      }
      if (!s.entityConflicts) {
        setConflicts([]);
        setOpen(false);
      } else if (open) {
        try {
          const c = await invoke<Conflict[]>("lan_entity_conflicts");
          if (active && revisionAtStart === manualRevision.current) {
            setConflicts(c);
            setReadError("");
          }
        } catch {
          if (active && revisionAtStart === manualRevision.current)
            setReadError("冲突详情读取失败，正在重试。");
        }
      }
    };

    const poll = async () => {
      if (polling) return;
      polling = true;
      const revisionAtStart = manualRevision.current;
      try {
        const s = await invoke<Status>("lan_sync_status");
        await applyStatus(s, revisionAtStart);
      } catch {
        if (active && revisionAtStart === manualRevision.current)
          setStatus((previous) => ({
            ...previous,
            state: "offline",
            message: "同步状态暂不可用，本机操作不受影响",
          }));
      } finally {
        polling = false;
      }
    };

    const runPush = async () => {
      if (!active) return;
      if (pushing) {
        queuedPush = true;
        return;
      }
      pushing = true;
      try {
        try {
          await invoke("lan_sync_poke");
        } catch {
          const s = await invoke<Status>("lan_sync_now");
          await applyStatus(s, manualRevision.current);
        }
      } catch {
        /* offline or unpaired; scheduled loop will retry */
      } finally {
        pushing = false;
        if (queuedPush && active) {
          queuedPush = false;
          void runPush();
        }
      }
    };

    const schedulePush = () => {
      if (!active) return;
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        pushTimer = null;
        void runPush();
      }, 250);
    };

    const triggerImmediateSync = () => {
      if (!active || document.visibilityState === "hidden") return;
      void runPush();
    };

    let unlisten: (() => void) | undefined;
    void listen<Status>("praxis-lan-sync", (event) => {
      if (!active || !event.payload) return;
      void applyStatus(event.payload, manualRevision.current);
    })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      })
      .catch(() => undefined);

    void poll();
    const timer = setInterval(() => void poll(), 3000);
    window.addEventListener("praxis-local-mutation", schedulePush);
    window.addEventListener("online", triggerImmediateSync);
    window.addEventListener("focus", triggerImmediateSync);
    document.addEventListener("visibilitychange", triggerImmediateSync);
    return () => {
      active = false;
      if (pushTimer) clearTimeout(pushTimer);
      clearInterval(timer);
      unlisten?.();
      window.removeEventListener("praxis-local-mutation", schedulePush);
      window.removeEventListener("online", triggerImmediateSync);
      window.removeEventListener("focus", triggerImmediateSync);
      document.removeEventListener("visibilitychange", triggerImmediateSync);
    };
  }, [onRefresh, open]);
  async function syncNow() {
    try {
      const s = await invoke<Status>("lan_sync_now");
      ++manualRevision.current;
      setStatus(s);
      lastRevision.current = dataRevision(s);
      if (s.state !== "online")
        return feedbackMessage(s.message ?? "同步服务暂不可用，请重试。");
      if (s.entityConflicts) return `已刷新，${s.entityConflicts} 批修改有冲突`;
      if (s.entityPending) return `已刷新，${s.entityPending} 批修改待上传`;
      return "同步完成";
    } finally {
      onRefresh();
    }
  }
  async function submit(command: Resolution) {
    if (busy) return;
    setBusy(true);
    setError("");
    setPending(command);
    try {
      await invoke("lan_entity_resolve", command);
      setPending(null);
      await invoke<Conflict[]>("lan_entity_conflicts")
        .then(setConflicts)
        .catch(() => undefined);
      onRefresh();
    } catch (e) {
      const message = String(e);
      setError(message);
      if (
        /已变化|已更新|已处理|无效|缺失引用|缺少|不可|约束|constraint failed|STALE|INVALID|CONFLICT_CHANGED/.test(
          message,
        )
      ) {
        setPending(null);
        await invoke<Conflict[]>("lan_entity_conflicts")
          .then(setConflicts)
          .catch(() => undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  const stateLabel =
    status.state === "online"
      ? "已连接"
      : status.state === "unpaired"
        ? "尚未配对"
        : status.state === "starting"
          ? "正在连接"
          : "离线";
  const pendingCount = status.entityPending ?? 0;
  const conflictCount = status.entityConflicts ?? 0;
  const statusLabel = `同步：${stateLabel}；待上传 ${pendingCount}；冲突 ${conflictCount}`;
  const hasConflicts = conflictCount > 0 || conflicts.length > 0;
  useEffect(() => {
    if (open && hasConflicts && dialog.current && !dialog.current.open)
      dialog.current.showModal();
  }, [open, hasConflicts]);
  const iconState = hasConflicts ? "conflict" : (status.state ?? "offline");
  return (
    <aside className="lan-sync" aria-label="局域网同步">
      <SyncButton sync={syncNow} status={statusLabel} state={iconState} />
      {hasConflicts && (
        <button
          type="button"
          ref={trigger}
          className="lan-sync-repair"
          aria-haspopup="dialog"
          aria-controls="lan-sync-detail"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          处理冲突
        </button>
      )}
      {open && hasConflicts && (
        <dialog
          ref={dialog}
          id="lan-sync-detail"
          className="lan-sync-detail"
          aria-label="处理同步冲突"
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <button className="lan-sync-close" autoFocus onClick={close}>
            关闭
          </button>
          <h2>处理同步冲突</h2>
          {status.message && (
            <p role="status">{feedbackMessage(status.message)}</p>
          )}
          {readError && <p role="alert">{readError}</p>}
          {!readError && !conflicts.length && (
            <p role="status">正在读取冲突详情…</p>
          )}
          {error && <p role="alert">{feedbackMessage(error)}</p>}
          {pending && (
            <button disabled={busy} onClick={() => void submit(pending)}>
              重试冲突处理
            </button>
          )}
          {conflicts.map((c) => (
            <section key={c.operationId + c.token}>
              <ConflictChoices
                local={c.local}
                remote={c.remote}
                bases={c.bases}
                disabled={busy || !!pending}
                onSave={(entities) => {
                  const ids = new Set(c.local.map((e) => e.id));
                  void submit({
                    operationId: c.operationId,
                    resolutionId: crypto.randomUUID(),
                    decision: ids.size ? "merge" : "remote",
                    token: c.token,
                    merged: ids.size
                      ? entities.filter((e) => ids.has(e.id))
                      : null,
                  });
                }}
              />
              {(!!error ||
                c.local.some((l) => !c.remote.some((r) => r.id === l.id))) &&
                c.remote.length > 0 && (
                  <button
                    disabled={busy || !!pending}
                    onClick={() => {
                      if (
                        confirm(
                          "采用这一批的云端版本？本机版本会保存在同步历史中。",
                        )
                      )
                        void submit({
                          operationId: c.operationId,
                          resolutionId: crypto.randomUUID(),
                          decision: "remote",
                          token: c.token,
                          merged: null,
                        });
                    }}
                  >
                    采用整批云端版本
                  </button>
                )}
            </section>
          ))}
        </dialog>
      )}
    </aside>
  );
}
