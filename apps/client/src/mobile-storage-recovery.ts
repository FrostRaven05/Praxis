import {
  operationId,
  recoverRead,
  replayOperation,
} from "./operation-recovery";

const reads = new Set([
  "workspaceSnapshot",
  "workspaceList",
  "workspaceExport",
  "listDay",
  "listCaptures",
  "captureQueueCount",
  "entityState",
  "lanState",
]);
const replayable = new Set(["workspaceCommand", "saveCapture", "capture"]);
const localMutations = new Set([
  "workspaceCommand",
  "saveCapture",
  "capture",
  "entityResolve",
  "entityRepair",
]);

function notifyLocalMutation() {
  if (typeof window !== "undefined" && typeof Event === "function") {
    window.dispatchEvent(new Event("praxis-local-mutation"));
  }
}

export function createRecoveringMobileStorage<
  T extends { workspaceList(): Promise<{ id: string; active: boolean }[]> },
>(storage: T): T {
  const methods = new Map<PropertyKey, unknown>();
  return new Proxy(storage, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      if (!methods.has(key))
        methods.set(key, async (...args: unknown[]) => {
          const name = String(key);
          const call = () => value.apply(target, args);
          if (reads.has(name)) return recoverRead(call);
          const result =
            !replayable.has(name) || !operationId(args[0])
              ? await call()
              : await (async () => {
                  const frozen = structuredClone(args);
                  const scope = async () =>
                    (await target.workspaceList()).find(
                      (workspace) => workspace.active,
                    )?.id;
                  const workspace = await scope().catch(() => undefined);
                  return replayOperation(
                    () => value.apply(target, frozen),
                    async () =>
                      workspace !== undefined && (await scope()) === workspace,
                  );
                })();
          if (localMutations.has(name)) notifyLocalMutation();
          return result;
        });
      return methods.get(key);
    },
  });
}
