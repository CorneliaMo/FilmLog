import { get } from "../../../lib/backup";
import {
  database,
  loadInventory,
  synchronize,
  Conflict,
} from "../../../lib/store";
import { logs } from "../../../lib/schema";
import { desc, gt } from "drizzle-orm";
import { ZodError } from "zod";

const headers = { "Cache-Control": "private, no-store" };
export function GET(req: Request) {
  const db = database();
  return db.transaction((tx) => {
    const epoch = get(db, "epoch"),
      same = req.headers.get("x-epoch") === epoch;
    const revision =
      tx.select({ id: logs.id }).from(logs).orderBy(desc(logs.id)).get()?.id ??
      0;
    if (same && req.headers.get("x-filmlog-revision") === String(revision))
      return new Response(null, { status: 204, headers });
    const cursor = Number(req.headers.get("x-filmlog-history") ?? -1);
    const incremental =
      same && Number.isSafeInteger(cursor) && cursor > 0 && cursor <= revision;
    return Response.json(
      {
        epoch,
        incremental,
        ...loadInventory(db),
        logs: tx
          .select()
          .from(logs)
          .where(incremental ? gt(logs.id, cursor) : undefined)
          .orderBy(desc(logs.id))
          .all(),
        revision,
      },
      { headers },
    );
  });
}
export async function POST(req: Request) {
  if (
    req.headers.get("x-filmlog-sync") !== "1" ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(null, { status: 403 });
  try {
    const body = await req.json(),
      db = database();
    return db.$client
      .transaction(() => {
        if ((req.headers.get("x-epoch") || "") !== get(db, "epoch"))
          return new Response(null, { status: 412 });
        return Response.json({ receipt: synchronize(db, body) }, { headers });
      })
      .immediate();
  } catch (e) {
    if (e instanceof Conflict || e instanceof ZodError)
      return Response.json(
        { error: e instanceof Conflict ? e.message : "请检查记录内容" },
        { status: 409, headers },
      );
    throw e;
  }
}
