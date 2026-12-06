import {
  operationId,
  recoverRead,
  replayOperation,
} from "./operation-recovery";

export type NativeInvoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;
const reads = new Set([
  "account_status",
  "read_theme_color",
  "list_day",
  "list_inbox",
  "list_projects",
  "project_tasks",
  "task_details",
  "day_load",
  "productivity_snapshot",
  "content_snapshot",
  "recurrence_snapshot",
  "review_snapshot",
  "view_snapshot",
  "view_query",
  "trash_snapshot",
  "backup_list",
  "lan_sync_status",
  "lan_entity_snapshot",
  "lan_entity_conflicts",
  "ai_project_snapshot",
  "ai_receipt",
]);
const replayable = new Set([
  "capture_task",
  "capture_task_on_date",
  "change_completion",
  "edit_task",
  "set_capacity",
  "capture_inbox",
  "schedule_task",
  "accept_suggestion",
  "save_project",
  "add_project_tasks",
  "assign_project",
  "save_task_details",
  "add_subtasks",
  "project_workspace",
  "productivity_command",
  "content_command",
  "recurrence_command",
  "review_command",
  "trash_command",
  "lan_entity_edit",
]);
const syncMutations = new Set([
  ...replayable,
  "update_plan",
  "unschedule_task",
  "view_command",
  "cultivation_command",
  "ai_apply",
  "ai_undo",
  "lan_entity_resolve",
]);

function notifyLocalMutation() {
  if (typeof window !== "undefined" && typeof Event === "function") {
    window.dispatchEvent(new Event("praxis-local-mutation"));
  }
}

export function createRecoveringInvoke(raw: NativeInvoke): NativeInvoke {
  const scope = async () => {
    const status = await raw<{ baseUrl: string; user: { id: string } | null }>(
      "account_status",
    );
    if (
      !status ||
      typeof status.baseUrl !== "string" ||
      (status.user !== null && typeof status.user?.id !== "string")
    )
      return null;
    return JSON.stringify([status.baseUrl, status.user?.id ?? "local"]);
  };
  return async <T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> => {
    if (reads.has(command)) return recoverRead(() => raw<T>(command, args));
    const payload = args?.command ?? args;
    const result =
      !replayable.has(command) || !operationId(payload)
        ? await raw<T>(command, args)
        : await (async () => {
            const frozen = args ? structuredClone(args) : undefined;
            // Capture ownership before sending. An account switch must never replay a write.
            const owner = await scope().catch(() => null);
            return replayOperation(
              () => raw<T>(command, frozen),
              async () => owner !== null && (await scope()) === owner,
            );
          })();
    if (syncMutations.has(command)) notifyLocalMutation();
    return result;
  };
}
