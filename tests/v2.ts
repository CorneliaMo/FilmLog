import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database, synchronize } from "../lib/store.ts";
import {
  snapshot,
  encode,
  decode,
  restore,
  hash,
  get,
  put,
} from "../lib/backup.ts";
import { run, list, settings } from "../lib/dav.ts";
import { createServer } from "node:http";
const temp = mkdtempSync(join(tmpdir(), "filmlog-"));
process.env.FILMLOG_DB = join(temp, "test.db");
const db = database();
test.after(() => {
  db.$client.close();
  rmSync(temp, { recursive: true });
});
test("离线装卷、退卷、重新装卷与归档", () => {
  function send(data: object, kind = "roll") {
    const base = snapshot(db).rolls[0] || null;
    synchronize(db, {
      base,
      target: 55,
      uuid: crypto.randomUUID(),
      time: Date.now(),
      today: "2026-12-25",
      location: { error: "offline" },
      kind,
      data,
    });
    return snapshot(db).rolls[0].status;
  }
  assert.equal(
    send({
      code: "001",
      price: null,
      opened: null,
      total: 36,
      left: 36,
      modelId: 1,
      notes: "",
    }),
    "未开封",
  );
  assert.equal(send({ left: 24 }, "frames"), "拍摄中");
  for (const status of ["已退卷", "拍摄中", "已退卷", "拍摄中"])
    assert.equal(send({ status }), status);
  assert.equal(send({ left: 0 }, "frames"), "已拍完");
  for (const status of ["冲扫中", "已归档"])
    assert.equal(send({ status }), status);
});
test("加密恢复、错误密钥、损坏和事务回滚", () => {
  const data = snapshot(db),
    buf = encode(data, "pw");
  assert.throws(() => decode(buf, "bad"));
  const d = decode(buf, "pw");
  assert.deepEqual(d, data);
  buf[55] ^= 1;
  assert.throws(() => decode(buf, "pw"));
  assert.throws(() =>
    restore(db, { ...d, logs: [...d.logs, ...d.logs] }, hash(data)),
  );
  assert.deepEqual(snapshot(db), data);
  restore(db, d, hash(data));
  assert.ok(get(db, "epoch"));
  assert.deepEqual(snapshot(db), data);
});
test("WebDAV 写入、读回、清理及无变更跳过", async () => {
  let mode = "normal",
    fallback = 0;
  const files = new Map<string, Buffer>();
  const server = createServer(async (req, res) => {
    const path = req.url!,
      method = req.method;
    if (method === "PUT") {
      if (!path.endsWith(".tmp")) {
        assert.equal(req.headers["if-none-match"], "*");
        fallback++;
      }
      const arr = [];
      for await (const c of req) arr.push(c);
      files.set(path, Buffer.concat(arr));
    }
    if (method === "MOVE") {
      const dest = String(req.headers.destination);
      if (mode === "blocked" || (mode === "proxy" && !dest.startsWith("/"))) {
        res.writeHead(502).end();
        return;
      }
      files.set(new URL(dest, "http://localhost").pathname, files.get(path)!);
      files.delete(path);
    }
    if (method === "DELETE") files.delete(path);
    res.end(
      method === "GET"
        ? files.get(path)
        : method === "PROPFIND"
          ? Array.from(files.keys(), (n) => "<D:href>" + n + "</D:href>").join(
              "",
            )
          : "",
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    process.env.FILMLOG_WEBDAV_URL =
      "http://127.0.0.1:" + (server.address() as { port: number }).port;
    put(
      db,
      "schedule",
      JSON.stringify({ ...settings(), enabled: true, keep: 1 }),
    );
    await run(true);
    mode = "proxy";
    await run(true);
    assert.equal(fallback, 0);
    mode = "blocked";
    await run(true);
    assert.equal(fallback, 1);
    assert.deepEqual(
      decode(files.get("/FilmLog/" + get(db, "file"))!),
      snapshot(db),
    );
    assert.equal(files.size, 1);
    assert.equal((await list()).length, 1);
    put(db, "checked", "");
    await run();
    assert.match(get(db, "message"), /跳过/);
  } finally {
    server.close();
  }
});
