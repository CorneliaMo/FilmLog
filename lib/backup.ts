import { gzipSync, gunzipSync } from "node:zlib";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
  createHash,
  randomUUID,
} from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { roll, model, pinSchema, request } from "./operation.ts";
import { database, loadInventory } from "./store.ts";
import { logs, rolls, models } from "./schema.ts";
type DB = ReturnType<typeof database>;
export function get(db: DB, key: string) {
  return (
    (
      db.$client
        .prepare("SELECT value FROM system_meta WHERE key=?")
        .get(key) as { value: string } | undefined
    )?.value || ""
  );
}
export function put(db: DB, key: string, value: string) {
  db.$client
    .prepare("INSERT OR REPLACE INTO system_meta VALUES(?,?)")
    .run(key, value);
}
export function snapshot(db: DB) {
  return db.transaction(() => ({
    ...loadInventory(db),
    logs: db.select().from(logs).all(),
  }));
}
type Data = ReturnType<typeof snapshot>;
export const hash = (data: Data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export const pass = () => process.env.FILMLOG_BACKUP_PASSWORD;
export function encode(data: Data, password = pass()) {
  const buf = gzipSync(
    JSON.stringify({
      format: "filmlog-backup",
      version: 2,
      createdAt: new Date().toISOString(),
      checksum: hash(data),
      data,
    }),
  );
  if (!password) return buf;
  const salt = randomBytes(16),
    iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv);
  const enc = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.concat([
    Buffer.from("FL02"),
    salt,
    iv,
    cipher.getAuthTag(),
    enc,
  ]);
}
const id = z.int().positive(),
  time = id.nullable(),
  common = { id, created: id, updated: id, deleted: time };
export function decode(buf: Buffer, password = pass()): Data {
  if (buf.toString("ascii", 0, 4) === "FL02") {
    if (!password) throw Error("缺少密钥");
    const cipher = createDecipheriv(
      "aes-256-gcm",
      scryptSync(password, buf.subarray(4, 20), 32),
      buf.subarray(20, 32),
    );
    cipher.setAuthTag(buf.subarray(32, 48));
    buf = Buffer.concat([cipher.update(buf.subarray(48)), cipher.final()]);
  }
  const b = JSON.parse(
    gunzipSync(buf, { maxOutputLength: 128 * 1024 * 1024 }).toString(),
  );
  if (
    b.format !== "filmlog-backup" ||
    b.version !== 2 ||
    hash(b.data) !== b.checksum
  )
    throw Error("校验失败");
  const data = z
    .object({
      models: model.extend(common).array(),
      rolls: roll.extend({ ...common, usedAt: time }).array(),
      logs: z
        .object({
          id,
          time: id,
          operationId: z.uuid().nullable(),
          syncedAt: time,
          rollId: time,
          modelId: id,
          kind: z.string(),
          before: z.string().nullable(),
          after: z.string().nullable(),
          location: z.string(),
        })
        .array(),
    })
    .parse(b.data);
  const ms = new Map(data.models.map((m) => [m.id, m])),
    rs = new Set(data.rolls.map((r) => r.id));
  for (const r of data.rolls) {
    if (
      !r.status ||
      r.left > r.total ||
      !ms.has(r.modelId) ||
      (!r.deleted && ms.get(r.modelId)?.deleted)
    )
      throw Error();
    if (r.pins) pinSchema.parse(JSON.parse(r.pins));
  }
  for (const l of data.logs) {
    if (!ms.has(l.modelId) || (l.rollId && !rs.has(l.rollId))) throw Error();
    request.shape.location.parse(JSON.parse(l.location));
    for (const s of [l.before, l.after])
      if (s)
        z.record(
          z.string(),
          z.union([z.string(), z.number(), z.boolean(), z.null()]),
        ).parse(JSON.parse(s));
  }
  return data;
}
export function restore(db: DB, data: Data, expected: string) {
  db.$client
    .transaction(() => {
      const before = snapshot(db);
      if (hash(before) !== expected) throw Error("数据已变更");
      const path = join(
        dirname(db.$client.name),
        "before-restore-" + randomUUID() + ".json.gz" + (pass() ? ".enc" : ""),
      );
      writeFileSync(path, encode(before), { flag: "wx", mode: 0o600 });
      db.delete(logs).run();
      db.delete(rolls).run();
      db.delete(models).run();
      for (const m of data.models) db.insert(models).values(m).run();
      for (const r of data.rolls) db.insert(rolls).values(r).run();
      for (const l of data.logs) db.insert(logs).values(l).run();
      put(db, "epoch", randomUUID());
      put(db, "lastHash", "");
    })
    .immediate();
}
export function csv(rows: object[]) {
  const keys = Object.keys(rows[0] || {}).filter(
    (k) => !["cover", "pins"].includes(k),
  );
  return (
    "\ufeff" +
    [keys, ...rows.map((r) => keys.map((k) => Reflect.get(r, k)))]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v ?? "")
                .replace(/^[\s]*[=+@-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n")
  );
}
