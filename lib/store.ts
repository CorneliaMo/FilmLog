import { covers } from "./covers.ts";
import { catalogImports } from "./schema.ts";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { eq, and, isNull, desc, lt } from "drizzle-orm";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { models, rolls, logs } from "./schema.ts";
export function connect(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: "drizzle" });
  return db;
}
type DB = ReturnType<typeof connect>;
let cached: DB | undefined;
export function database() {
  if (!cached) {
    const db = connect(process.env.FILMLOG_DB || "data/filmlog.db");
    installCatalog(db);
    cached = db;
  }
  return cached;
}
export function inventory() {
  const db = database();
  return {
    models: db
      .select()
      .from(models)
      .where(isNull(models.deleted))
      .orderBy(models.name)
      .all(),
    rolls: db
      .select()
      .from(rolls)
      .where(isNull(rolls.deleted))
      .orderBy(desc(rolls.usedAt), desc(rolls.id))
      .all(),
  };
}
export function history(rollId?: number, kind?: string, cursor?: number) {
  return database()
    .select()
    .from(logs)
    .where(
      and(
        rollId ? eq(logs.rollId, rollId) : undefined,
        kind ? eq(logs.kind, kind) : undefined,
        cursor ? lt(logs.id, cursor) : undefined,
      ),
    )
    .orderBy(desc(logs.id))
    .limit(30)
    .all();
}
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
const edit = z
  .object(version)
  .partial()
  .refine((v) => !!v.id === !!v.updated);
const model = z.object({
  name: z.string().trim().min(1),
  iso: id,
  notes: z.string(),
  cover: z
    .string()
    .max(500000)
    .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/)
    .nullable(),
});
const roll = z.object({
  code: z.string().min(1).toUpperCase(),
  modelId: id,
  notes: z.string(),
  total: id,
  left: count,
  price: count.nullable(),
  opened: z.iso.date().nullable(),
});
export class Conflict extends Error {}
function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Conflict(msg);
}
export function write(db: DB, raw: unknown) {
  const req = z
    .object({
      kind: z.enum(["model", "roll", "frames", "deleteModel", "deleteRoll"]),
      data: z.record(z.string(), z.unknown()),
      location,
      today: z.iso.date(),
    })
    .parse(raw);
  const { kind, data, today } = req;
  const key = edit.parse(data);
  if (kind !== "model" && kind !== "roll") z.object(version).parse(data);
  return db.transaction(
    (tx) => {
      const time = Date.now();
      function audit(
        kind: string,
        modelId: number,
        rollId: number | null,
        before: unknown,
        after: unknown,
      ) {
        tx.insert(logs)
          .values({
            kind,
            time,
            modelId,
            rollId,
            before: before ? JSON.stringify(before) : null,
            after: after ? JSON.stringify(after) : null,
            location: JSON.stringify(req.location),
          })
          .run();
      }
      const stale = "记录已变更，请刷新后重试";
      if (kind === "model" || kind === "deleteModel") {
        const old = key.id
          ? tx.select().from(models).where(eq(models.id, key.id)).get()
          : undefined;
        if (key.id)
          check(old && !old.deleted && old.updated === key.updated, stale);
        if (kind === "deleteModel")
          check(
            !tx
              .select()
              .from(rolls)
              .where(and(eq(rolls.modelId, key.id!), isNull(rolls.deleted)))
              .get(),
            "仍有胶卷使用此型号",
          );
        const updated = Math.max(time, (old?.updated ?? 0) + 1);
        const values =
          kind === "model" ? model.parse(data) : { ...old!, deleted: time };
        const saved = old
          ? tx
              .update(models)
              .set({ ...values, updated })
              .where(eq(models.id, old.id))
              .returning()
              .get()
          : tx
              .insert(models)
              .values({ ...values, created: time, updated })
              .returning()
              .get();
        audit(
          saved.deleted ? "删除型号" : old ? "修改型号" : "新增型号",
          saved.id,
          null,
          old,
          saved.deleted ? null : saved,
        );
        return saved.id;
      }
      const old = key.id
        ? tx.select().from(rolls).where(eq(rolls.id, key.id)).get()
        : undefined;
      if (key.id)
        check(old && !old.deleted && old.updated === key.updated, stale);
      const values = roll.parse(
        kind === "roll"
          ? data
          : { ...old, left: kind === "frames" ? data.left : old?.left },
      );
      check(values.left <= values.total, "剩余张数不能超过总张数");
      const dup = tx
        .select()
        .from(rolls)
        .where(eq(rolls.code, values.code))
        .get();
      check(!dup || dup.id === old?.id, "胶卷编号已存在");
      const getModel = (n: number) =>
        tx.select().from(models).where(eq(models.id, n)).get();
      const m = getModel(values.modelId);
      check(m && !m.deleted, "请选择有效型号");
      if (values.left < values.total && !values.opened)
        values.opened = old?.opened || today;
      const usedAt =
        (!old?.opened && values.opened) || (old && old.left !== values.left)
          ? time
          : (old?.usedAt ?? null);
      const updated = Math.max(time, (old?.updated ?? 0) + 1);
      const saved = old
        ? tx
            .update(rolls)
            .set({
              ...values,
              updated,
              usedAt,
              deleted: kind === "deleteRoll" ? time : null,
            })
            .where(eq(rolls.id, old.id))
            .returning()
            .get()
        : tx
            .insert(rolls)
            .values({ ...values, created: time, updated, usedAt })
            .returning()
            .get();
      audit(
        saved.deleted
          ? "删除胶卷"
          : !old
            ? "新增胶卷"
            : kind === "frames"
              ? "更新剩余张数"
              : "修改胶卷",
        m.id,
        saved.id,
        old && { ...old, name: getModel(old.modelId)?.name },
        saved.deleted ? null : { ...saved, name: m.name },
      );
      return saved.id;
    },
    { behavior: "immediate" },
  );
}

// Return just the located frame changes, independent of timeline pagination.
export function footprint(rollId: number) {
  return database()
    .select()
    .from(logs)
    .where(eq(logs.rollId, rollId))
    .orderBy(desc(logs.id))
    .all()
    .flatMap((row) => {
      if (!row.before || !row.after) return [];
      const pos = JSON.parse(row.location);
      const from = JSON.parse(row.before).left,
        to = JSON.parse(row.after).left;
      if (pos.error || from === to) return [];
      return [
        {
          lat: Number(pos.lat),
          lng: Number(pos.lng),
          accuracy: Number(pos.accuracy),
          time: row.time,
          from: Number(from),
          to: Number(to),
        },
      ];
    });
}

const catalog = [
  {
    key: "ultramax",
    name: "Kodak UltraMax 400",
    iso: 400,
    aliases: ["ultramax", "柯达ultramax"],
  },
  {
    key: "gold",
    name: "Kodak Gold 200",
    iso: 200,
    aliases: ["gold", "柯达gold", "金", "柯达金"],
  },
  {
    key: "colorplus",
    name: "Kodak ColorPlus 200",
    iso: 200,
    aliases: ["colorplus", "柯达colorplus", "柯达易拍"],
  },
  {
    key: "lucky",
    name: "Lucky Color 200",
    iso: 200,
    aliases: ["乐凯彩色", "乐凯", "lucky", "乐凯color", "乐凯彩色负片"],
  },
] as const;

// Track each import even for renamed or deleted models. Nested writes use
// SQLite savepoints, so an interrupted import never leaves a partial catalog.
export function installCatalog(db: DB) {
  db.$client
    .transaction(() => {
      const existing = db.select().from(models).all();
      for (const { key, name, iso, aliases } of catalog) {
        if (
          !db.insert(catalogImports).values({ key }).onConflictDoNothing().run()
            .changes
        )
          continue;
        const normalize = (s: string) =>
          s
            .normalize("NFKC")
            .toLowerCase()
            .replace(/[\s_-]/g, "")
            .replace(new RegExp("(?:iso)?" + iso + "$"), "");
        const names = new Set([normalize(name), ...aliases]);
        const matches = existing.filter(
          (m) => m.iso === iso && names.has(normalize(m.name)),
        );
        const targets = matches.length
          ? matches.filter((m) => !m.deleted && !m.cover)
          : [{ name, iso, notes: "" }];
        for (const target of targets)
          write(db, {
            kind: "model",
            data: { ...target, cover: covers[key] },
            today: new Date().toISOString().slice(0, 10),
            location: { error: "系统内置型号导入" },
          });
      }
    })
    .immediate();
}
