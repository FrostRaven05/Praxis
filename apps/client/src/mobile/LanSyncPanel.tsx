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
    refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const resolution = useRef<Parameters<
    typeof mobileStorage.entityResolve
  > | null>(null);
  const [pending, setPending] = useState(false);
  const [mergeDrafts, setMergeDrafts] = useState<Record<string, string>>({});
  const [repairDraft, setRepairDraft] = useState("");
  const repairBase = useRef<WorkspaceEntity[] | null>(null);
  const mergeBases = useRef<Record<string, string>>({});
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
      setState(current);
      if (!current.active) {
        return "当前工作空间未接入同步";
      }
      // Pulls commit page by page. Show committed pages even if a later upload fails.
      refreshNeeded = true;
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
      return current.rejected
        ? "有一批修改需要修复"
        : current.conflicts.length
          ? `已刷新，${current.conflicts.length} 批修改有冲突`
          : "同步完成";
    } catch (e) {
      setState(await mobileStorage.entityState().catch(() => null));
      return feedbackMessage(e);
    } finally {
      if (refreshNeeded) await refreshRef.current();
    }
  }
  function sync(manual = false): Promise<string> {
    if (!manual && (running.current || document.visibilityState === "hidden"))
      return running.current ?? Promise.resolve("");
    const next = (running.current ?? Promise.resolve())
      .then(() => runSync(manual))
      .catch(feedbackMessage);
    running.current = next;
    void next.then((result) => {
      setMessage(result);
      if (running.current === next) running.current = null;
    });
    return next;
  }
  useEffect(() => {
    void sync();
    if (!Capacitor.isNativePlatform()) return;
    const timer = setInterval(() => void sync(), 5000);
    const resume = () => void sync();
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    const listener = App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) void sync();
    });
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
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
  function resolve(c: NonNullable<State>["conflicts"][number], keep: boolean) {
    if (
      resolution.current ||
      !confirm(
        keep
          ? "保留本机这一批内容，并基于远端版本重新上传？远端版本将留在同步活动历史。"
          : "采用远端这一批内容？本机版本将留在同步活动历史。",
      )
    )
      return;
    resolution.current = [c.operationId, keep, c.expected, crypto.randomUUID()];
    setPending(true);
    void retry();
  }
  function mergeConflict(c: NonNullable<State>["conflicts"][number]) {
    if (resolution.current) return;
    try {
      const entities = JSON.parse(
        mergeDrafts[c.operationId] ?? JSON.stringify(c.batch.entities),
      ) as WorkspaceEntity[];
      resolution.current = [
        c.operationId,
        true,
        mergeBases.current[c.operationId] ?? c.expected,
        crypto.randomUUID(),
        entities,
      ];
      setPending(true);
      void retry();
    } catch {
      setMessage("合并内容不是有效 JSON，请检查后重试");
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
              <div key={c.operationId} data-testid="entity-sync-conflict">
                <p>{c.batch.entities.length} 项关联内容存在冲突</p>
                <p>本机版本</p>
                <pre>{JSON.stringify(c.local, null, 2)}</pre>
                <p>远端版本</p>
                <pre>
                  {JSON.stringify(
                    c.batch.entities.map((e) => ({
                      kind: e.kind,
                      data: e.data,
                      deleted: e.deleted,
                    })),
                    null,
                    2,
                  )}
                </pre>
                <button onClick={() => resolve(c, true)}>保留本机版本</button>
                <button onClick={() => resolve(c, false)}>采用服务端</button>
                <details>
                  <summary>逐项编辑合并内容</summary>
                  <p>
                    编辑 data 与 deleted
                    保留双方需要的字段；条目编号、类型及创建时间保持不变。
                  </p>
                  <textarea
                    aria-label="合并冲突内容"
                    value={
                      mergeDrafts[c.operationId] ??
                      JSON.stringify(c.batch.entities, null, 2)
                    }
                    onChange={(e) => {
                      mergeBases.current[c.operationId] ??= c.expected;
                      setMergeDrafts({
                        ...mergeDrafts,
                        [c.operationId]: e.target.value,
                      });
                    }}
                  />
                  <button onClick={() => mergeConflict(c)}>保存合并版本</button>
                </details>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
