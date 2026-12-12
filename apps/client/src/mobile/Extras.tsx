import { feedbackMessage } from "../feedback-message";
import { AccountPanel } from "../AccountPanel";
import { AppUpdate } from "../AppUpdate";
import { useEffect, useState } from "react";
import { WorkspaceRejectedError } from "@praxis/storage-mobile";
import type {
  WorkspaceEntity,
  WorkspaceSnapshot,
  WorkspaceChange,
  WorkspaceCommand,
} from "@praxis/storage-mobile";
import { mobileStorage } from "../mobile-storage";
import "./extras.css";
import { MobileNavIcon } from "./MobileNavIcon";
import { ruleAt, preserveRuleHistory } from "./schedule-rules";

type Props = {
  snapshot: WorkspaceSnapshot;
  refresh: () => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
};
const str = (v: unknown) => (typeof v === "string" ? v : "");
const title = (e: WorkspaceEntity) => str(e.data.title) || "未命名";
const iso = () => new Date().toISOString();
const calendarDay = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
};
const addDay = (date: string, n: number) => {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const change = (
  e: WorkspaceEntity,
  data = e.data,
  deleted = false,
): WorkspaceChange => ({
  id: e.id,
  kind: e.kind,
  expectedVersion: e.version,
  data,
  deleted,
});
const labels: Record<string, string> = {
  task: "任务",
  project: "项目",
  record: "记录",
  recurrence: "重复",
  review: "回顾",
  strategy: "策略",
  decision: "决策",
  view: "视图",
  focus: "专注",
  section: "分区",
  plan: "安排",
  settings: "设置",
};
export function Extras({ snapshot, refresh, onBusyChange }: Props) {
  const visibleEntities = snapshot.entities.filter(
    (e) => e.kind !== "habit" && e.kind !== "habit_check",
  );
  const live = visibleEntities.filter((e) => !e.deleted),
    settings = live.find((e) => e.kind === "settings");
  const timeZone = str(settings?.data.timeZone) || "Asia/Hong_Kong";
  const day = (date = new Date()) => calendarDay(date, timeZone);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [pending, setPending] = useState<WorkspaceCommand | null>(null);
  useEffect(() => {
    onBusyChange?.(busy || !!pending);
  }, [busy, pending, onBusyChange]);
  async function run(changes: WorkspaceChange[]) {
    const cmd = pending ?? {
      operationId: crypto.randomUUID(),
      occurredAt: iso(),
      changes,
    };
    setPending(cmd);
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    let uncertain = false;
    try {
      await mobileStorage.workspaceCommand(cmd);
      setPending(null);
      await refresh();
      setMessage("已保存到本机");
    } catch (e) {
      if (e instanceof WorkspaceRejectedError) {
        setPending(null);
      } else uncertain = true;
      setError(e instanceof Error ? e.message : "保存失败，请重试");
    } finally {
      setBusy(false);
      onBusyChange?.(uncertain);
    }
  }
  const tomorrow = addDay(day(), 1);
  const rules = live.filter(
    (e) => e.kind === "recurrence" && ruleAt(e, tomorrow).active,
  );
  const trash = visibleEntities.filter(
    (e) => e.deleted && ["task", "project"].includes(e.kind),
  );
  return (
    <section className="mobile-extras pm-dashboard">
      <AccountPanel compact />
      <details className="pm-settings-group">
        <summary>
          <MobileNavIcon name="trash" />
          回收站（{trash.length}）
        </summary>
        {!trash.length && <p>回收站为空</p>}
        {trash.map((e) => (
          <article key={e.id}>
            <small>{labels[e.kind]}</small>
            <h3>{title(e)}</h3>
            <button
              disabled={busy || !!pending}
              onClick={() => void run([change(e)])}
            >
              恢复
            </button>
          </article>
        ))}
      </details>
      {rules.length > 0 && (
        <details className="pm-settings-group">
          <summary>已有重复规则</summary>
          {rules.map((e) => (
            <article key={e.id}>
              <h3>{title(e)}</h3>
              <button
                disabled={busy || !!pending}
                onClick={() => {
                  if (
                    window.confirm("从明日起停止这条规则？已生成的任务将保留。")
                  )
                    void run([
                      change(
                        e,
                        preserveRuleHistory(e, {
                          ...ruleAt(e, tomorrow),
                          effectiveDate: tomorrow,
                          active: false,
                        }),
                      ),
                    ]);
                }}
              >
                明日起停止
              </button>
            </article>
          ))}
        </details>
      )}
      <details className="pm-settings-group">
        <summary>
          <MobileNavIcon name="update" />
          软件更新
        </summary>
        <AppUpdate />
      </details>
      {error && (
        <div className="mx-error" role="alert">
          {feedbackMessage(error)}
          {pending && (
            <button disabled={busy} onClick={() => void run(pending.changes)}>
              重试同一操作
            </button>
          )}
        </div>
      )}
      {message && (
        <p role="status" className="mx-muted">
          {message}
        </p>
      )}
    </section>
  );
}
