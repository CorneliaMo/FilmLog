import { database } from "./store.ts";
import { encode, snapshot, get, put, hash, pass } from "./backup.ts";
import { z } from "zod";
class DavError extends Error {
  status: number;
  constructor(method: string, status: number) {
    super(method + " HTTP " + status);
    this.status = status;
  }
}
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
  pathOnly = false,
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
      ...(method === "PUT" && valid.test(name) ? { "If-None-Match": "*" } : {}),
      ...(dest
        ? {
            Destination: pathOnly
              ? new URL(dest, base).pathname
              : new URL(dest, base).href,
            Overwrite: "F",
          }
        : {}),
    },
    body: body ? new Uint8Array(body) : undefined,
  });
  if (!response.ok && !(method === "MKCOL" && response.status === 405)) {
    await response.body?.cancel();
    throw new DavError(method, response.status);
  }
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
// A TLS-terminating proxy can leave mod_dav comparing two different schemes.
// Keep MOVE atomic where possible. Never replace an existing final file.
async function publish(name: string, buf: Buffer) {
  const tmp = name + ".tmp";
  for (const pathOnly of [false, true]) {
    try {
      await dav("MOVE", tmp, undefined, name, pathOnly);
      break;
    } catch (error) {
      if (!(error instanceof DavError)) throw error;
      if (!pathOnly && error.status === 502) continue;
      if (error.status !== 412) {
        if (
          ![405, 501, 502].includes(error.status) &&
          !(pathOnly && error.status === 400)
        )
          throw error;
        try {
          await dav("PUT", name, buf);
        } catch (e) {
          if (!(e instanceof DavError && e.status === 412)) throw e;
        }
      }
      // A previous attempt may have succeeded but lost its response.
      if (!buf.equals(await download(name))) throw Error("远端文件内容不一致");
      await dav("DELETE", tmp).catch(() => {});
      return;
    }
  }
  if (!buf.equals(await download(name))) throw Error("远端文件内容不一致");
}
export async function run(manual = false) {
  const db = database(),
    cfg = settings(),
    now = Date.now();
  const day = 86400000,
    offset = 8 * 3600000;
  let slot =
    Math.floor((now + offset) / day) * day -
    offset +
    (cfg.hour * 60 + cfg.minute) * 60000;
  if (slot > now) slot -= day;
  if (cfg.day >= 0)
    slot -= ((new Date(slot + offset).getUTCDay() - cfg.day + 7) % 7) * day;
  if (!manual && (!cfg.enabled || Number(get(db, "checked")) >= slot)) return;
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
        await publish(name, buf);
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
    put(
      db,
      "message",
      e instanceof DavError
        ? "备份失败 · " + e.message
        : "备份失败，请检查 WebDAV",
    );
    put(db, "checked", token);
    throw e;
  } finally {
    if (get(db, "lock") === token) put(db, "lock", "");
  }
}
