import { feedbackMessage } from "./feedback-message";
import { useLanRefresh } from "./useLanRefresh";
import { useEffect, useState } from "react";
import { RetriableCommands } from "../../../packages/application/src/retriable-commands";
import { invoke } from "./native-recovery";
type Template = {
  id: string;
  title: string;
  projectId: string | null;
  startDate: string;
  timeZone: string;
  intervalDays: number;
  weekdays: string;
  enabled: boolean;
  expandedThrough: string | null;
  version: number;
};
type Command = { operationId: string; occurredAt: string; action: object };
const retry = new RetriableCommands<Command>();
type Row = { template: Template };
export function RepeatView() {
  const [rows, setRows] = useState<Row[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [stop, setStop] = useState<Template | null>(null);
  useLanRefresh(
    () => invoke<{ templates: Row[] }>("recurrence_snapshot"),
    (s) => setRows(s.templates ?? []),
    busy || stop !== null,
  );
  async function refresh() {
    const s = await invoke<{ templates: Row[] }>("recurrence_snapshot");
    setRows(s.templates ?? []);
  }
  useEffect(() => {
    void refresh().catch((e) => setError(String(e)));
  }, []);
  async function run(action: object) {
    setBusy(true);
    setError("");
    try {
      await retry.execute(
        "recurrence",
        (c) => JSON.stringify(c.action) === JSON.stringify(action),
        () => ({
          operationId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          action,
        }),
        (command) => invoke("recurrence_command", { command }),
      );
      await refresh();
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="content-view">
      {error && <p role="alert">{feedbackMessage(error)}</p>}
      {!error && !rows.some(({ template }) => template.enabled) && (
        <p>没有正在运行的重复规则。</p>
      )}
      {rows
        .filter(({ template }) => template.enabled)
        .map(({ template: t }) => (
          <article key={t.id}>
            <h3>{t.title}</h3>
            <button disabled={busy} onClick={() => setStop(t)}>
              停止规则…
            </button>
          </article>
        ))}
      {stop && (
        <div role="dialog" aria-label="停止重复规则">
          <p>
            停止“{stop.title}
            ”后会保留已生成的任务和历史记录。结束项目前，可按安排日期查看并处理后续任务。
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run({
                type: "stop",
                id: stop.id,
                expectedVersion: stop.version,
              }).then((ok) => {
                if (ok) setStop(null);
              })
            }
          >
            确认停止并保留已生成任务
          </button>
          <button disabled={busy} onClick={() => setStop(null)}>
            返回
          </button>
        </div>
      )}
    </section>
  );
}
