import { settings, run, list, download, schedule } from "../../../lib/dav";
import { database } from "../../../lib/store";
import {
  snapshot,
  get,
  put,
  hash,
  encode,
  decode,
  restore,
  csv,
  pass,
} from "../../../lib/backup";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  if (
    req.headers.get("x-film") !== "2" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  const db = database(),
    url = new URL(req.url),
    action = url.searchParams.get("a"),
    env = process.env;
  const result = (v: unknown) =>
    Response.json(v, { headers: { "Cache-Control": "no-store" } });
  const file = (b: Buffer | string, name: string) =>
    new Response(typeof b === "string" ? b : new Uint8Array(b), {
      headers: {
        "Content-Disposition": "attachment; filename=" + name,
        "Cache-Control": "no-store",
        "Content-Type": "application/octet-stream",
      },
    });
  try {
    const data = snapshot(db);
    function counts(d: typeof data) {
      return [
        d.rolls.length,
        d.models.length,
        d.logs.length,
        d.logs.filter(
          (l) =>
            l.rollId &&
            l.before &&
            l.after &&
            JSON.parse(l.before).left > JSON.parse(l.after).left,
        ).length,
      ];
    }
    if (action === "info")
      return result({
        counts: counts(data),
        cfg: settings(),
        configured: !!env.FILMLOG_WEBDAV_URL,
        encrypted: !!pass(),
        success: Number(get(db, "success")),
        message: get(db, "message"),
      });
    if (action === "export")
      return file(
        encode(data),
        "filmlog-" + Date.now() + ".json.gz" + (pass() ? ".enc" : ""),
      );
    if (action === "csv") {
      const k = url.searchParams.get("table");
      if (k === "footprints")
        return file(
          csv(
            data.logs.flatMap((l) => {
              const r = data.rolls.find((x) => x.id === l.rollId),
                from = JSON.parse(l.before || "{}").left,
                to = JSON.parse(l.after || "{}").left;
              return r &&
                from > to &&
                JSON.parse(l.after!).measurement !== false
                ? [
                    {
                      code: r.code,
                      time: l.time,
                      from,
                      to,
                      lat: "",
                      lng: "",
                      accuracy: "",
                      error: "",
                      ...JSON.parse(l.location),
                      name: "",
                      note: "",
                      excluded: false,
                      ...JSON.parse(r.pins || "{}")[l.operationId || l.id],
                    },
                  ]
                : [];
            }),
          ),
          "footprints.csv",
        );
      if (k === "rolls" || k === "models" || k === "logs")
        return file(csv(data[k]), k + ".csv");
    }
    if (action === "list") return result(await list());
    if (action === "download") {
      const n = url.searchParams.get("name") || "";
      return file(await download(n), n);
    }
    if (
      !env.FILMLOG_ADMIN_KEY ||
      req.headers.get("x-admin") !== env.FILMLOG_ADMIN_KEY
    )
      return new Response(null, { status: 403 });
    if (action === "run") await run(true);
    else if (action === "settings") {
      put(db, "schedule", JSON.stringify(schedule.parse(await req.json())));
      put(db, "checked", "");
    } else if (action === "preview" || action === "restore") {
      const input = decode(Buffer.from(await req.arrayBuffer()));
      if (action === "preview")
        return result({
          counts: counts(input),
          current: counts(data),
          expected: hash(data),
          digest: hash(input),
        });
      if (req.headers.get("x-digest") !== hash(input)) throw Error();
      restore(db, input, req.headers.get("x-expected") || "");
    } else throw Error();
    return result(true);
  } catch {
    return new Response(null, { status: 400 });
  }
}
