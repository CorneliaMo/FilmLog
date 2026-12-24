import { z } from "zod";
import type { Roll, Model, LogEntry } from "./schema.ts";
const id = z.int().positive(),
  count = z.int().nonnegative();
const version = { id, updated: count };
const location = z.union([
  z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracy: z.number().nonnegative(),
    timestamp: count,
  }),
  z.object({ error: z.string().max(64) }),
]);
export const edit = z
  .object(version)
  .partial()
  .refine((v) => !!v.id === !!v.updated);
export const model = z.object({
  name: z.string().trim().min(1),
  iso: id,
  notes: z.string(),
  cover: z
    .string()
    .max(500000)
    .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/)
    .nullable(),
});
export const stages = [
  "未开封",
  "拍摄中",
  "已退卷",
  "已拍完",
  "冲扫中",
  "已归档",
] as const;
export const pinSchema = z.record(
  z.string(),
  z.object({
    name: z.string(),
    note: z.string(),
    excluded: z.boolean(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  }),
);
export const roll = z.object({
  status: z.enum(stages).nullable().default(null),
  finishedAt: count.nullable().default(null),
  developingAt: count.nullable().default(null),
  archivedAt: count.nullable().default(null),
  lab: z.string().nullable().default(null),
  developCost: count.nullable().default(null),
  developNotes: z.string().nullable().default(null),
  pins: z.string().nullable().default(null),
  code: z.string().min(1).toUpperCase(),
  modelId: id,
  notes: z.string(),
  total: id,
  left: count,
  price: count.nullable(),
  opened: z.iso.date().nullable(),
});
export class Conflict extends Error {}
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Conflict(msg);
}
export const request = z.object({
  kind: z.enum(["model", "roll", "frames", "deleteModel", "deleteRoll"]),
  data: z.record(z.string(), z.unknown()),
  location,
  today: z.iso.date(),
});
export type Inventory = { models: Model[]; rolls: Roll[] };
export type Snapshot = Inventory & { logs: LogEntry[] };
export const operation = request.extend({
  uuid: z.uuid(),
  target: id,
  time: id.max(8640000000000000),
  base: z.record(z.string(), z.unknown()).nullable(),
});
export type Operation = z.infer<typeof operation>;
export const isModel = (kind: string) =>
  kind === "model" || kind === "deleteModel";
export function lookup(db: Inventory, op: Operation) {
  return (isModel(op.kind) ? db.models : db.rolls).find(
    (x) => x.id === op.target,
  );
}
// Three-way merge only fields the user actually changed. Deletes require
// the whole original record to agree. Never trust a client-supplied version.
export function resolveOperation(db: Inventory, op: Operation) {
  const { kind, target: id, base, data, today } = op;
  const old = lookup(db, op);
  const del = kind.startsWith("delete");
  const schema = isModel(kind) ? model : roll;
  check(
    base ? old && !old.deleted : !old && !del && kind !== "frames",
    base ? "记录已删除" : "编号冲突",
  );
  let merged: Record<string, unknown> = {};
  if (base && old) {
    const current: Record<string, unknown> = schema.parse(old);
    merged = { ...current, id, updated: old.updated };
    for (const field of Object.keys(current)) {
      if (!del && (!(field in data) || base[field] === data[field])) continue;
      check(
        (!(field in base) && del) ||
          current[field] === base[field] ||
          (!del && current[field] === data[field]),
        "同一字段已被修改 · " + field,
      );
      if (!del) merged[field] = data[field];
    }
  } else merged = { ...data };
  if (del) {
    if (kind === "deleteModel")
      check(
        !db.rolls.some((r) => !r.deleted && r.modelId === id),
        "仍有胶卷使用此型号",
      );
    return { id, updated: old!.updated };
  }
  const version = old ? { id, updated: old.updated } : {};
  if (isModel(kind)) return { ...model.parse(merged), ...version };
  const r = roll.parse(merged);
  check(r.left <= r.total, "剩余张数不能超过总张数");
  check(
    !db.rolls.some((x) => x.code === r.code && x.id !== id),
    "胶卷编号已存在",
  );
  check(
    db.models.some((m) => !m.deleted && m.id === r.modelId),
    "请选择有效型号",
  );
  if (r.left < r.total && !r.opened) r.opened = (old as Roll)?.opened || today;
  const prev = old as Roll | undefined;
  if (r.pins) {
    try {
      pinSchema.parse(JSON.parse(r.pins));
    } catch {
      throw new Conflict("足迹格式无效");
    }
  }
  if (
    prev &&
    base?.status &&
    base.status !== prev.status &&
    "left" in data &&
    data.left !== base.left
  )
    throw new Conflict("胶卷状态已修改");
  if (prev && base && "status" in data && base.left !== prev.left)
    throw new Conflict("剩余张数已修改");
  if (!r.status) r.status = !r.left ? "已拍完" : r.opened ? "拍摄中" : "未开封";
  if (
    prev &&
    !("status" in data) &&
    prev.left !== r.left &&
    ["未开封", "拍摄中"].includes(r.status)
  ) {
    check(!base?.status || base.status === prev.status, "胶卷状态已修改");
    r.status = r.left ? "拍摄中" : "已拍完";
  }
  if (r.status === "未开封" && r.opened && !("status" in data))
    r.status = "拍摄中";
  if (r.status === "未开封") {
    check(r.left === r.total, "已使用的胶卷无法标为未开封");
    r.opened = null;
  }
  if (r.status === "拍摄中" || r.status === "已退卷") {
    check(r.left > 0, "没有剩余张数");
    r.opened ??= today;
  }
  if (stages.indexOf(r.status) >= 3) r.finishedAt ??= op.time;
  if (r.status === "冲扫中") r.developingAt ??= op.time;
  if (r.status === "已归档") r.archivedAt ??= op.time;
  return { ...r, ...version };
}
