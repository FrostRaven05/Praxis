import { ConflictChoices } from "../ConflictChoices";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SyncButton } from "../SyncButton";
import { feedbackMessage } from "../feedback-message";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { mobileStorage, mobileDatabaseName } from "../mobile-storage";
import {
  WorkspaceRejectedError,
  type EntityCommand,
  type EntityPage,
  type WorkspaceEntity,
  type WorkspaceCommand,
} from "@praxis/storage-mobile";
const native = registerPlugin<{
  status(): Promise<{
    configured: boolean;
    baseUrl: string;
    ownerId: string;
    deviceId: string;
    databaseName: string;
  }>;
  request(options: {
    method: string;
    path: string;
    body?: unknown;
    databaseName: string;
  }): Promise<{ status: number; body: unknown }>;
  startStream?(options: { databaseName: string }): Promise<void>;
  stopStream?(): Promise<void>;
  addListener?(
    eventName: "remoteChange",
    listener: (data: { cursor?: number; generation?: string }) => void,
  ): Promise<{ remove(): Promise<void> }>;
}>("LanSync");
const accountRequest = async (options: {
  method: string;
  path: string;
  body?: unknown;
}) => native.request({ ...options, databaseName: await mobileDatabaseName() });
type State = Awaited<ReturnType<typeof mobileStorage.entityState>>;
export function LanSyncPanel({
  refresh,
  buttonSlot,
}: {
  refresh: () => Promise<void>;
  buttonSlot: HTMLDivElement | null;
}) {
  const [message, setMessage] = useState(""),
    [state, setState] = useState<State | null>(null);
  const running = useRef<Promise<string> | null>(null),
    pushQueued = useRef(false),
    lastRevision = useRef(""),
    refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const resolution = useRef<Parameters<
    typeof mobileStorage.entityResolve
  > | null>(null);
  const [pending, setPending] = useState(false);
  const [repairDraft, setRepairDraft] = useState("");
  const repairBase = useRef<WorkspaceEntity[] | null>(null);
  const repairPending = useRef<WorkspaceCommand | null>(null);
  async function snapshot() {
    let all: WorkspaceEntity[] = [],
      cursor: number | undefined,
      generation = "",
      afterId = "";
    for (let i = 0; i < 1000; i++) {
      const suffix =
        cursor === undefined
          ? ""
          : `&at=${cursor}&afterId=${afterId}&generation=${generation}`;
      const r = await accountRequest({
        method: "GET",
        path: `/v1/entities/snapshot?limit=100${suffix}`,
      });
      if (r.status !== 200) throw Error(`快照读取失败 ${r.status}`);
      const page = r.body as {
        entities: WorkspaceEntity[];
        cursor: number;
        generation: string;
        hasMore: boolean;
        nextId: string;
      };
      if (
        cursor !== undefined &&
        (cursor !== page.cursor || generation !== page.generation)
      )
        throw Error("快照已变化，请重试");
      cursor = page.cursor;
      generation = page.generation;
      all.push(...page.entities);
      if (!page.hasMore) {
        await mobileStorage.entityRebase(all, cursor, generation);
        return;
      }
      if (!page.nextId || page.nextId === afterId) throw Error("快照分页无效");
      afterId = page.nextId;
    }
    throw Error("快照超出支持范围");
  }
  async function pull() {
    for (let i = 0; i < 50; i++) {
      const current = await mobileStorage.entityState();
      const r = await accountRequest({
        method: "GET",
        path: `/v1/entities/changes?after=${current.cursor}&limit=25`,
      });
      if (
        r.status === 400 &&
        (r.body as { error?: string }).error === "INVALID_CURSOR"
      ) {
        await snapshot();
        continue;
      }
      if (r.status !== 200) throw Error(`服务返回 ${r.status}`);
      const page = r.body as EntityPage;
      if (!current.generation || page.generation !== current.generation) {
        await snapshot();
        continue;
      }
      await mobileStorage.entityPull(page);
      if (!page.hasMore) return;
    }
    throw Error("同步积压较多，将继续读取");
  }
  async function runSync(manual: boolean) {
    let refreshNeeded = manual;
    try {
      if (!Capacitor.isNativePlatform()) return "已刷新本机预览数据";
      const config = await native.status();
      if (config.databaseName !== (await mobileDatabaseName())) {
        return "账号已切换，请重新打开工作空间";
      }
      if (!config.configured) {
        return "尚未连接同步账号";
      }
      await mobileStorage.lanBind({ ...config, workspaceId: "local" });
      let current = await mobileStorage.entityState();
      const beforeRevision = `${current.generation ?? ""}:${current.cursor}:${current.conflicts.length}:${current.rejected ? 1 : 0}`;
      setState(current);
      if (!current.active) {
        return "当前工作空间未接入同步";
      }
      await pull();
      let recoveredGeneration = false;
      // A manual pass also drains offline edits spanning more than ten projects.
      for (let i = 0; manual || i < 10; i++) {
        const command = await mobileStorage.entityPrepare();
        if (!command) break;
        const generation = (await mobileStorage.entityState()).generation;
        const r = await accountRequest({
          method: "POST",
          path: `/v1/entities/commands?generation=${generation}`,
          body: command,
        });
        if (r.status === 409) {
          const code = (r.body as { error?: string }).error ?? "CONFLICT";
          if (code === "GENERATION_CHANGED") {
            if (recoveredGeneration) throw Error("服务持续变化，请稍后重试");
            await snapshot();
            recoveredGeneration = true;
            continue;
          }
          await mobileStorage.entityReject(
            code === "INVALID_GRAPH" ? code : undefined,
          );
          await pull();
          refreshNeeded = true;
          throw Error("远端内容或关联已变化，已保留本机内容，请处理冲突后重试");
        }
        if (r.status !== 200) throw Error(`服务返回 ${r.status}`);
        const receipt = r.body as {
          entities: WorkspaceEntity[];
          generation: string;
        };
        if (receipt.generation !== generation)
          throw Error("服务已变化，请重新同步");
        await mobileStorage.entityAck(command, receipt.entities);
      }
      await pull();
      current = await mobileStorage.entityState();
      setState(current);
      const afterRevision = `${current.generation ?? ""}:${current.cursor}:${current.conflicts.length}:${current.rejected ? 1 : 0}`;
      if (afterRevision !== beforeRevision || afterRevision !== lastRevision.current) {
        lastRevision.current = afterRevision;
        refreshNeeded = true;
      }
      return current.rejected
        ? "有一批修改需要修复"
        : current.conflicts.length
          ? `已刷新，${current.conflicts.length} 批修改有冲突`
          : "同步完成";
    } catch (e) {
      const nextState = await mobileStorage.entityState().catch(() => null);
      setState(nextState);
      if (nextState) {
        const afterRevision = `${nextState.generation ?? ""}:${nextState.cursor}:${nextState.conflicts.length}:${nextState.rejected ? 1 : 0}`;
        if (afterRevision !== lastRevision.current) {
          lastRevision.current = afterRevision;
          refreshNeeded = true;
        }
      }
      return feedbackMessage(e);
    } finally {
      if (refreshNeeded) await refreshRef.current();
    }
  }
  function sync(manual = false, forceQueue = false): Promise<string> {
    if (!manual && running.current) {
      if (forceQueue) pushQueued.current = true;
      return running.current;
    }
    if (!manual && !forceQueue && document.visibilityState === "hidden")
      return Promise.resolve("");
    const next = (running.current ?? Promise.resolve())
      .then(() => runSync(manual))
      .catch(feedbackMessage);
    running.current = next;
    void next.then((result) => {
      setMessage(result);
      if (running.current === next) {
        running.current = null;
        if (pushQueued.current) {
          pushQueued.current = false;
          void sync(false, false);
        }
      }
    });
    return next;
  }
  useEffect(() => {
    void sync();
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    let pushTimer: ReturnType<typeof setTimeout> | null = null;
    const schedulePush = () => {
      if (!active) return;
      if (pushTimer) clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        pushTimer = null;
        void sync(false, true);
      }, 250);
    };
    const startNativeStream = async () => {
      try {
        const databaseName = await mobileDatabaseName();
        if (active) await native.startStream?.({ databaseName });
      } catch {
        /* older APK without SSE stream falls back to polling */
      }
    };
    void startNativeStream();
    const timer = setInterval(() => void sync(), 3000);
    const resume = () => {
      if (document.visibilityState === "hidden") return;
      void startNativeStream();
      void sync(false, true);
    };
    window.addEventListener("praxis-local-mutation", schedulePush);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const remoteListener = native.addListener?.("remoteChange", () => {
      if (active) void sync(false, true);
    });
    const listener = App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) {
        void startNativeStream();
        void sync(false, true);
      } else {
        void native.stopStream?.().catch(() => undefined);
      }
    });
    return () => {
      active = false;
      if (pushTimer) clearTimeout(pushTimer);
      clearInterval(timer);
      window.removeEventListener("praxis-local-mutation", schedulePush);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      void native.stopStream?.().catch(() => undefined);
      void remoteListener?.then((h) => h.remove()).catch(() => undefined);
      void listener.then((h) => h.remove());
    };
  }, []);
  async function retry() {
    const args = resolution.current;
    if (!args) return;
    try {
      await mobileStorage.entityResolve(...args);
      resolution.current = null;
      setPending(false);
      await sync(true);
    } catch (e) {
      setMessage(String(e));
      if (
        e instanceof WorkspaceRejectedError ||
        (e instanceof Error && /已变化|请切回|无效/.test(e.message))
      ) {
        resolution.current = null;
        setPending(false);
      }
    }
  }
  async function repair() {
    try {
      if (!repairPending.current) {
        const changes = (
          JSON.parse(
            repairDraft || String(state?.rejected?.payload),
          ) as EntityCommand
        ).changes;
        const entities = repairBase.current ?? state?.rejectedLocal ?? [];
        repairPending.current = {
          operationId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          changes: changes.map((c) => {
            const e = entities.find((x) => x.id === c.id);
            if (!e || e.kind !== c.kind) throw Error("修复条目身份无效");
            return {
              id: e.id,
              kind: e.kind,
              expectedVersion: e.version,
              data: c.data,
              deleted: c.deleted,
            };
          }),
        };
      }
      await mobileStorage.entityRepair(repairPending.current);
      repairPending.current = null;
      repairBase.current = null;
      setRepairDraft("");
      await sync(true);
    } catch (e) {
      setMessage(String(e));
      if (e instanceof WorkspaceRejectedError) repairPending.current = null;
    }
  }
  return (
    <>
      {buttonSlot &&
        createPortal(
          <SyncButton mobile sync={() => sync(true)} status={message} />,
          buttonSlot,
        )}
      {(state?.rejected || !!state?.conflicts.length || pending) && (
        <details className="pm-lan-sync">
          <summary>处理同步冲突</summary>
          {message && <p role="status">{message}</p>}
          {pending && (
            <button onClick={() => void retry()}>重试冲突处理</button>
          )}
          <div>
            {state?.rejected && (
              <div>
                <p>
                  关联校验失败，本机数据已保留。可返回相应页面修改，或在下面修复这一批内容；不得更改编号和类型。
                </p>
                <textarea
                  aria-label="修复同步内容"
                  value={repairDraft || String(state.rejected.payload)}
                  onChange={(e) => {
                    repairBase.current ??= state.rejectedLocal;
                    setRepairDraft(e.target.value);
                  }}
                />
                <button onClick={() => void repair()}>保存修复并重试</button>
              </div>
            )}
            {state?.conflicts.map((c) => (
              <ConflictChoices
                key={c.operationId + c.expected}
                local={c.local}
                remote={c.batch.entities}
                bases={c.bases}
                disabled={pending}
                onSave={(entities) => {
                  if (resolution.current) return;
                  resolution.current = [
                    c.operationId,
                    true,
                    c.expected,
                    crypto.randomUUID(),
                    entities,
                  ];
                  setPending(true);
                  void retry();
                }}
              />
            ))}
          </div>
        </details>
      )}
    </>
  );
}
