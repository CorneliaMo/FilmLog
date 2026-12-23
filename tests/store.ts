import test from "node:test";
import assert from "node:assert/strict";
import { write, connect } from "../lib/store.ts";
import { logs, rolls } from "../lib/schema.ts";
function setup() {
  const db = connect(":memory:");
  const send = (kind: string, data: unknown) =>
    write(db, {
      kind,
      data,
      location: { error: "权限被拒绝" },
      today: "2026-12-23",
    });
  const modelId = send("model", {
    name: "Gold",
    iso: 200,
    notes: "",
    cover: null,
  });
  const roll = {
    code: "a-01",
    modelId,
    price: null,
    opened: null,
    left: 36,
    total: 36,
    notes: "",
  };
  send("roll", roll);
  return { db, send, roll, first: db.select().from(rolls).get()! };
}
test("编号只转换大小写，查重涵盖已删除记录", () => {
  const { send, first, roll } = setup();
  assert.equal(first.code, "A-01");
  send("deleteRoll", first);
  assert.throws(() => send("roll", { ...roll, code: "A-01" }), /已存在/);
  for (const code of ["001", "京都", "ABC"]) send("roll", { ...roll, code });
});
test("张数边界、过期更新及无定位日志", () => {
  const { db, send, first } = setup();
  const set = (left: number) => send("frames", { ...first, left });
  for (const n of [-1, 37, 1.2]) assert.throws(() => set(n));
  set(0);
  assert.throws(() => set(5), /刷新/);
  const list = db.select().from(logs).all();
  assert.equal(list.length, 3);
  assert.equal(JSON.parse(list[2].after!).opened, "2026-12-23");
  assert.match(list[2].location, /权限/);
});
test("历史写入失败时不修改库存", () => {
  const { db, send, first } = setup();
  db.$client.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON logs BEGIN SELECT RAISE(ABORT, 'failed'); END",
  );
  assert.throws(() => send("frames", { ...first, left: 1 }), /failed/);
  assert.equal(db.select().from(rolls).get()?.left, 36);
});

import { installCatalog } from "../lib/store.ts";
import { models } from "../lib/schema.ts";
test("新库写入四款内嵌封面，重复导入不恢复删除项", () => {
  const db = connect(":memory:");
  installCatalog(db);
  const list = db.select().from(models).all();
  assert.equal(list.length, 4);
  for (const m of list)
    assert.match(m.cover!, /^data:image\/webp;base64,UklGR/);
  write(db, {
    kind: "deleteModel",
    data: list[0],
    today: "2026-12-23",
    location: { error: "未定位" },
  });
  installCatalog(db);
  assert.equal(
    db
      .select()
      .from(models)
      .all()
      .filter((m) => !m.deleted).length,
    3,
  );
  assert.equal(db.select().from(logs).all().length, 5);
});
test("升级补齐别名封面，保留关联、备注和自定义封面", () => {
  const { db, send, first } = setup();
  const cover = "data:image/webp;base64,YQ==";
  const id = send("model", {
    name: "乐凯彩色 200",
    iso: 200,
    notes: "测试卷",
    cover,
  });
  installCatalog(db);
  const all = db.select().from(models).all();
  assert.equal(all.length, 4);
  assert.ok(all.find((m) => m.id === first.modelId)?.cover);
  assert.equal(all.find((m) => m.id === id)?.cover, cover);
  assert.equal(all.find((m) => m.id === id)?.notes, "测试卷");
});

import { synchronize } from "../lib/store.ts";
test("离线重放去重、按字段合并、同字段冲突保留服务端值", () => {
  const { db, first, send } = setup();
  const op = {
    kind: "frames",
    base: first,
    target: first.id,
    data: { left: 25 },
    location: { error: "测试" },
    uuid: crypto.randomUUID(),
    today: "2026-12-01",
    time: 1800000000000,
  };
  send("roll", { ...first, notes: "来自另一台设备" });
  const receipt = synchronize(db, op);
  assert.equal(synchronize(db, op), receipt);
  assert.equal(db.select().from(rolls).get()?.notes, "来自另一台设备");
  assert.throws(
    () =>
      synchronize(db, { ...op, uuid: crypto.randomUUID(), data: { left: 24 } }),
    /同一字段/,
  );
  const history = db.select().from(logs).all();
  assert.equal(history.length, 4);
  assert.equal(history.at(-1)?.time, op.time);
  assert.equal(db.select().from(rolls).get()?.left, 25);
});
