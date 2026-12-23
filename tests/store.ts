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
