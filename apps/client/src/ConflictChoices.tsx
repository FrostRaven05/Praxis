import { useId, useState } from "react";

type Entity = {
  id: string;
  kind: string;
  data: Record<string, unknown>;
  deleted: boolean;
};
type Side = "local" | "remote";
type Diff = { path: string[]; local: unknown; remote: unknown };
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const equal = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((v, i) => equal(v, b[i]))) ||
  (object(a) &&
    object(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && equal(a[k], b[k])));
const labels: Record<string, string> = {
  task: "任务",
  project: "项目",
  section: "分区",
  plan: "每日安排",
  record: "记录",
  desktop_row: "关联记录",
  capture: "收件箱",
  habit: "习惯",
  settings: "设置",
  title: "标题",
  name: "名称",
  notes: "备注",
  body: "正文",
  status: "状态",
  priority: "优先级",
  tags: "标签",
  executionDate: "执行日期",
  execution_date: "执行日期",
  completedAt: "完成时间",
  completed_at: "完成时间",
  dueDate: "截止日期",
  startDate: "开始日期",
  projectId: "所属项目",
  sectionId: "所属分区",
  parentId: "父任务",
  timeZone: "时区",
  deleted: "保留状态",
  taskIds: "任务顺序",
  occurred_at: "记录时间",
  revoked_at: "撤销时间",
  is_focus: "重点任务",
  estimated_minutes: "预计分钟",
  daily_plan_items: "每日安排",
  execution_records: "完成记录",
  labels: "标签",
  task_labels: "任务标签",
  rawText: "内容",
  note: "备注",
  desktop: "桌面信息",
  row: "关联信息",
};
const states: Record<string, string> = {
  todo: "待办",
  completed: "已完成",
  waiting: "等待中",
  active: "进行中",
  inbox: "待整理",
};
function describe(v: unknown, key: string, names: Map<string, string>): string {
  if (key === "deleted") return v ? "已删除" : "保留";
  if (v == null || v === "") return "未设置";
  if (typeof v === "boolean") return v ? "是" : "否";
  if (Array.isArray(v))
    return v.map((x) => describe(x, key, names)).join("、") || "无";
  if (object(v))
    return (
      Object.entries(v)
        .map(([k, x]) => (labels[k] ?? k) + " " + describe(x, k, names))
        .join("，") || "无"
    );
  return (
    names.get(String(v)) ??
    (key === "status" ? states[String(v)] : undefined) ??
    String(v)
  );
}
export function compareEntity<T extends Entity>(
  local: T,
  remote: T,
  base: Record<string, unknown> | undefined,
  select?: (path: string[]) => Side | undefined,
) {
  const differences: Diff[] = [];
  const pick = (
    l: unknown,
    r: unknown,
    b: unknown,
    known: boolean,
    path: string[],
  ): unknown => {
    if (equal(l, r)) return l;
    if (known && equal(l, b)) return r;
    if (known && equal(r, b)) return l;
    if (
      path.length === 1 &&
      path[0] === "tags" &&
      Array.isArray(b) &&
      Array.isArray(l) &&
      Array.isArray(r) &&
      [...b, ...l, ...r].every((x) => typeof x === "string")
    )
      return [...new Set([...l, ...r])]
        .filter((x) => !b.includes(x) || (l.includes(x) && r.includes(x)))
        .sort();
    if (object(l) && object(r) && (!known || b === undefined || object(b))) {
      return Object.fromEntries(
        [...new Set([...Object.keys(l), ...Object.keys(r)])]
          .map((k) => [
            k,
            pick(l[k], r[k], object(b) ? b[k] : undefined, known, [...path, k]),
          ])
          .filter(([, v]) => v !== undefined),
      );
    }
    differences.push({ path, local: l, remote: r });
    return select?.(path) === "remote" ? r : l;
  };
  if (local.deleted !== remote.deleted) {
    differences.push({
      path: ["deleted"],
      local: local.deleted,
      remote: remote.deleted,
    });
    pick(local.data, remote.data, undefined, false, []);
    return {
      entity: select?.(["deleted"]) === "remote" ? remote : local,
      differences,
    };
  }
  const data = pick(
    local.data,
    remote.data,
    base,
    base !== undefined,
    [],
  ) as T["data"];
  return { entity: { ...remote, data }, differences };
}
export function ConflictChoices<T extends Entity>({
  local,
  remote,
  bases,
  disabled,
  onSave,
}: {
  local: T[];
  remote: T[];
  bases?: Record<string, Record<string, unknown>> | undefined;
  disabled: boolean;
  onSave: (entities: T[]) => void;
}) {
  const groupId = useId();
  const [choices, setChoices] = useState<Record<string, Side>>({});
  const locals = new Map(local.map((e) => [e.id, e])),
    remotes = new Map(remote.map((e) => [e.id, e]));
  const all = [
    ...new Map([...remote, ...local].map((e) => [e.id, e])).values(),
  ];
  const names = new Map(
    all.map((e) => [
      e.id,
      String(
        e.data.title ??
          e.data.name ??
          e.data.rawText ??
          labels[e.kind] ??
          "记录",
      ),
    ]),
  );
  const key = (id: string, path: string[]) => JSON.stringify([id, ...path]);
  const rows = all.map((e) => {
    const l = locals.get(e.id),
      r = remotes.get(e.id);
    if (!l || !r)
      return {
        entity: e,
        fields: [],
        decisionPaths: [],
        oneSide: l ? "仅保存在本机" : "仅保存在云端",
      };
    const { differences } = compareEntity(l, r, bases?.[e.id]);
    const alias = (path: string[]) => {
      if (path[0] !== "desktop") return path;
      const d = differences.find((a) => equal(a.path, path));
      return (
        differences.find(
          (a) =>
            a.path.length === 1 &&
            a.path[0]?.toLowerCase() ===
              path.at(-1)?.replaceAll("_", "").toLowerCase() &&
            equal(a.local, d?.local) &&
            equal(a.remote, d?.remote),
        )?.path ?? path
      );
    };
    const fields = differences.filter((d) => equal(alias(d.path), d.path));
    const decisionPaths =
      l.deleted !== r.deleted ? [["deleted"]] : fields.map((f) => f.path);
    const result = compareEntity(
      l,
      r,
      bases?.[e.id],
      (p) => choices[key(e.id, alias(p))],
    );
    return { entity: result.entity, fields, decisionPaths, oneSide: null };
  });
  const unresolved = rows.filter((r) => r.fields.length);
  return (
    <section className="conflict-choices" data-testid="entity-sync-conflict">
      {rows
        .filter((r) => r.oneSide)
        .map(({ entity: e, oneSide }) => (
          <p key={e.id}>
            {names.get(e.id)} · {oneSide}
          </p>
        ))}
      {unresolved.map(({ entity: e, fields, decisionPaths }) => {
        const row = object(e.data.row) ? e.data.row : {};
        const title = names.get(String(row.task_id ?? "")) ?? names.get(e.id);
        return (
          <fieldset key={e.id} disabled={disabled}>
            <legend>
              {title}
              {e.kind === "desktop_row"
                ? " · " + (labels[String(e.data.table)] ?? "关联记录")
                : ""}
            </legend>
            <table>
              <thead>
                <tr>
                  <th>差异</th>
                  <th>本机</th>
                  <th>云端</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((d) => {
                  const field = d.path.map((k) => labels[k] ?? k).join(" · ");
                  const group = key(e.id, d.path);
                  return (
                    <tr key={group}>
                      <th scope="row">{field}</th>
                      {(["local", "remote"] as const).map((side) => (
                        <td key={side}>
                          <label>
                            {decisionPaths.some((p) => equal(p, d.path)) && (
                              <input
                                type="radio"
                                name={groupId + group}
                                aria-label={
                                  field +
                                  " · " +
                                  (side === "local" ? "本机" : "云端")
                                }
                                checked={choices[group] === side}
                                onChange={() =>
                                  setChoices({ ...choices, [group]: side })
                                }
                              />
                            )}
                            {describe(d[side], d.path.at(-1)!, names)}
                          </label>
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </fieldset>
        );
      })}
      {!unresolved.length && remote.length > 0 && <p>两端内容可合并。</p>}
      <button
        type="button"
        disabled={
          disabled ||
          !remote.length ||
          rows.some((r) =>
            r.decisionPaths.some((p) => !choices[key(r.entity.id, p)]),
          )
        }
        onClick={() => onSave(rows.map((r) => r.entity))}
      >
        保存合并结果
      </button>
      {!remote.length && <p>正在等待云端版本。</p>}
    </section>
  );
}
