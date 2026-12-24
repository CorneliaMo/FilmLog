import { database } from "./store.ts";
import { encode, snapshot, get, put, hash, pass } from "./backup.ts";
import { z } from "zod";
import dayjs from "dayjs";
import { randomUUID } from "node:crypto";
const env = process.env;
export const schedule = z.object({
  enabled: z.boolean(),
  hour: z.int().min(0).max(23),
  minute: z.int().min(0).max(59),
  day: z.int().min(-1).max(6),
  keep: z.int().min(1).max(3650),
});
export function settings() {
  return JSON.parse(
    get(database(), "schedule") ||
      '{"enabled":false,"hour":3,"minute":0,"day":-1,"keep":30}',
  ) as z.infer<typeof schedule>;
}
const valid = /^filmlog-\d{13}-[a-f0-9-]{36}\.json\.gz(?:\.enc)?$/;
export async function dav(
  method: string,
  name = "",
  body?: Buffer,
  dest?: string,
) {
  const base = new URL(env.FILMLOG_WEBDAV_URL!);
  base.pathname =
    base.pathname.replace(/\/$/, "") +
    "/" +
    (env.FILMLOG_WEBDAV_PATH || "FilmLog").replace(/^\/+|\/+$/g, "") +
    "/";
  const response = await fetch(new URL(name, base), {
    method,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(
          (env.FILMLOG_WEBDAV_USERNAME || "") +
            ":" +
            (env.FILMLOG_WEBDAV_PASSWORD || ""),
        ).toString("base64"),
      ...(method === "PROPFIND" ? { Depth: "1" } : {}),
      ...(dest
        ? { Destination: new URL(dest, base).href, Overwrite: "F" }
        : {}),
    },
    body: body ? new Uint8Array(body) : undefined,
  });
  if (!response.ok && !(method === "MKCOL" && response.status === 405))
    throw Error("WebDAV HTTP " + response.status);
  return response;
}
export async function list() {
  const xml = await (await dav("PROPFIND")).text();
  return [
    ...new Set(
      Array.from(xml.matchAll(/<(?:[\w-]+:)?href[^>]*>([^<]+)</gi), (m) =>
        decodeURIComponent(m[1].split("/").pop() || ""),
      ).filter((n) => valid.test(n)),
    ),
  ]
    .sort()
    .reverse();
}
export async function download(name: string) {
  if (!valid.test(name)) throw Error();
  return Buffer.from(await (await dav("GET", name)).arrayBuffer());
}
export async function run(manual = false) {
  const db = database(),
    cfg = settings(),
    now = Date.now();
  const date = dayjs(
    now + 8 * 3600000 - new Date().getTimezoneOffset() * -60000,
  );
  let slot = date.hour(cfg.hour).minute(cfg.minute).second(0).millisecond(0);
  if (slot.isAfter(date)) slot = slot.subtract(1, "day");
  if (cfg.day >= 0) slot = slot.subtract((slot.day() - cfg.day + 7) % 7, "day");
  if (!manual && (!cfg.enabled || Number(get(db, "checked")) >= slot.valueOf()))
    return;
  const token = String(now);
  if (
    !db.$client
      .transaction(() => {
        if (Number(get(db, "lock")) > now - 600000) return false;
        put(db, "lock", token);
        return true;
      })
      .immediate()
  )
    throw Error("忙");
  try {
    const data = snapshot(db),
      digest = hash(data) + (pass() ? ":enc" : "");
    const buf = encode(data),
      name =
        "filmlog-" +
        now +
        "-" +
        randomUUID() +
        ".json.gz" +
        (pass() ? ".enc" : "");
    for (let i = 0; i < 4; i++) {
      try {
        await dav("MKCOL");
        if (
          !manual &&
          get(db, "lastHash") === digest &&
          (await list()).includes(get(db, "file"))
        ) {
          put(db, "checked", token);
          put(db, "message", "无变化，跳过");
          return;
        }
        await dav("PUT", name + ".tmp", buf);
        if (
          !buf.equals(
            Buffer.from(await (await dav("GET", name + ".tmp")).arrayBuffer()),
          )
        )
          throw Error();
        await dav("MOVE", name + ".tmp", undefined, name);
        if (!buf.equals(await download(name))) throw Error();
        put(db, "file", name);
        put(db, "lastHash", digest);
        put(db, "success", token);
        put(db, "checked", token);
        put(db, "message", "备份成功");
        try {
          for (const old of (await list())
            .filter((x) => x !== name)
            .slice(cfg.keep - 1))
            await dav("DELETE", old);
        } catch {
          put(db, "message", "备份成功，清理失败");
        }
        return;
      } catch (e) {
        if (i === 3) throw e;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
      }
    }
  } catch (e) {
    put(db, "message", "备份失败，请检查 WebDAV");
    put(db, "checked", token);
    throw e;
  } finally {
    if (get(db, "lock") === token) put(db, "lock", "");
  }
}
