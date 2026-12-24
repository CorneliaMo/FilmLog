import Dexie, { type Table } from "dexie";
import {
  operation,
  request,
  lookup,
  resolveOperation,
  isModel,
  Conflict,
  check,
  type Operation,
  type Snapshot,
} from "./operation";
import type { Roll, Model } from "./schema";

type Mirror = Snapshot & { epoch?: string; revision: number };
export type Blocked = { uuid: string; message: string; remote?: Roll | Model };
export type State = Mirror & { pending: Operation[]; blocked?: Blocked };
const db = new Dexie("filmlog-local");
db.version(1).stores({ state: "" });
const state: Table<State, string> = db.table("state");
export const read = () => state.get("main");
async function change(fn: (s: State) => void) {
  return db.transaction("rw", state, async () => {
    const s = await read();
    check(s, "尚未完成首次同步");
    fn(s);
    await state.put(s, "main");
  });
}
// Keep IDs stable across offline creates and dependent edits, including new
// rolls referencing new models. Use 52 random bits within JS safe integers.
function randomId() {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return (a & 0xfffff) * 4294967296 + b || 1;
}
function uuid() {
  const a = crypto.getRandomValues(new Uint8Array(16));
  a[6] = (a[6] & 15) | 64;
  a[8] = (a[8] & 63) | 128;
  return Array.from(
    a,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join("");
}
function apply(s: State, op: Operation) {
  const data = resolveOperation(s, op),
    old = lookup(s, op);
  const { target: id, time, kind } = op;
  const del = kind.startsWith("delete");
  const fields = {
    ...old,
    ...data,
    id,
    created: old?.created ?? time,
    updated: Math.max(time, (old?.updated ?? 0) + 1),
    deleted: del ? time : null,
  };
  let before = old,
    after: Model | Roll,
    title: string,
    modelId: number,
    rollId: number | null;
  if (isModel(kind)) {
    const m = fields as Model;
    s.models = [m, ...s.models.filter((x) => x.id !== id)];
    after = m;
    modelId = id;
    rollId = null;
    title = del ? "删除型号" : old ? "修改型号" : "新增型号";
  } else {
    const r = fields as Roll,
      prev = old as Roll | undefined;
    r.usedAt =
      (!prev?.opened && r.opened) || (prev && prev.left !== r.left)
        ? time
        : (prev?.usedAt ?? null);
    s.rolls = [r, ...s.rolls.filter((x) => x.id !== id)];
    const named = (x: Roll) => ({
      ...x,
      measurement: kind === "frames",
      name: s.models.find((m) => m.id === x.modelId)?.name,
    });
    before = prev && named(prev);
    after = named(r);
    modelId = r.modelId;
    rollId = id;
    title = del
      ? "删除胶卷"
      : !old
        ? "新增胶卷"
        : prev?.status !== r.status
          ? r.status || "修改状态"
          : prev?.pins !== r.pins
            ? "修正足迹"
            : kind === "frames"
              ? "更新剩余张数"
              : "修改胶卷";
  }
  s.logs.unshift({
    id: -randomId(),
    time,
    kind: title,
    modelId,
    rollId,
    operationId: op.uuid,
    syncedAt: null,
    before: before ? JSON.stringify(before) : null,
    after: del ? null : JSON.stringify(after),
    location: JSON.stringify(op.location),
  });
  s.pending.push(op);
}
export async function save(input: unknown) {
  try {
    const req = request.parse(input);
    const target = Number(req.data.id) || randomId();
    await change((s) => {
      check(!s.blocked, "请先处理同步冲突");
      const old = (isModel(req.kind) ? s.models : s.rolls).find(
        (x) => x.id === target,
      );
      check(
        req.data.id
          ? old && !old.deleted && old.updated === req.data.updated
          : !old,
        "记录已变更，请重新打开",
      );
      const op = operation.parse({
        ...req,
        target,
        base: old ?? null,
        uuid: uuid(),
        time: Date.now(),
      });
      apply(s, op);
    });
    void sync();
    return { id: target };
  } catch (e) {
    return {
      error:
        e instanceof Conflict
          ? e.message
          : e instanceof Dexie.DexieError
            ? "本机存储失败，请检查可用空间"
            : "请检查记录内容，未保存",
    };
  }
}

type Status =
  "已恢复 · 旧队列" | "连接中" | "已同步" | "离线" | "冲突" | "同步失败";
export let status: Status = "连接中";
function signal(next: Status) {
  status = next;
  window.dispatchEvent(new Event("filmstatus"));
}
async function fetchSync(init: RequestInit) {
  const ctrl = new AbortController(),
    timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    return await fetch("/api/sync", {
      ...init,
      cache: "no-store",
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
async function pull(
  revision?: number,
  cursor = 0,
  epoch = "",
): Promise<(Mirror & { incremental?: boolean }) | undefined> {
  const res = await fetchSync({
    headers: {
      "x-epoch": epoch,
      "x-filmlog-history": String(cursor),
      "x-filmlog-revision": String(revision ?? -1),
    },
  });
  if (res.status === 204) return;
  if (!res.ok) throw Error();
  const payload = await res.json();
  if (
    !Array.isArray(payload.logs) ||
    !Array.isArray(payload.models) ||
    !Array.isArray(payload.rolls) ||
    !Number.isInteger(payload.revision)
  )
    throw Error();
  return payload;
}
async function drain() {
  for (;;) {
    const local = await read();
    if (local?.blocked) {
      signal("冲突");
      return;
    }
    const op = local?.pending[0];
    if (!op) {
      const snapshot = await pull(
        local?.epoch === undefined ? undefined : local.revision,
        local?.epoch === undefined ? 0 : local.logs.find((l) => l.id > 0)?.id,
        local?.epoch,
      );
      if (snapshot?.incremental && local)
        snapshot.logs.push(...local.logs.filter((l) => l.id > 0));
      const done = await db.transaction("rw", state, async () => {
        const current = await read();
        if (current?.pending.length || current?.revision !== local?.revision)
          return false;
        if (snapshot) await state.put({ ...snapshot, pending: [] }, "main");
        return true;
      });
      if (done) {
        signal("已同步");
        return;
      }
      continue;
    }
    const res = await fetchSync({
      method: "POST",
      headers: {
        "x-epoch": local?.epoch || "",
        "Content-Type": "application/json",
        "x-filmlog-sync": "1",
      },
      body: JSON.stringify(op),
    });
    if (res.status === 412) {
      signal("已恢复 · 旧队列");
      return;
    }
    if (res.status === 409) {
      const message = (await res.json()).error;
      const remote = await pull();
      if (!remote) throw Error();
      await change((s) => {
        if (s.pending[0]?.uuid === op.uuid)
          s.blocked = { uuid: op.uuid, message, remote: lookup(remote, op) };
      });
      continue;
    }
    if (!res.ok || !(await res.json()).receipt) throw Error();
    // Do not replace the local view until ALL pending writes are acknowledged.
    await change((s) => {
      if (s.pending[0]?.uuid === op.uuid) {
        s.pending.shift();
        s.revision = -1;
      }
    });
  }
}
let running = false,
  again = false;
export async function sync() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    do {
      again = false;
      if (!navigator.onLine) {
        signal("离线");
        return;
      }
      if (navigator.locks) await navigator.locks.request("filmlog-sync", drain);
      else await drain();
    } while (again);
  } catch (e) {
    signal(
      e instanceof TypeError || !navigator.onLine || e instanceof DOMException
        ? "离线"
        : "同步失败",
    );
  } finally {
    running = false;
  }
}
export async function resolve(
  uuid: string,
  choice: "local" | "remote",
  code?: string,
) {
  await change((s) => {
    const op = s.pending[0],
      blocked = s.blocked;
    check(blocked && op?.uuid === uuid && blocked.uuid === uuid, "冲突已更新");
    if (choice === "remote") s.pending.shift();
    else if (code) op.data.code = code.toUpperCase();
    else {
      const remote = blocked.remote;
      check(remote && !remote.deleted && op.base, "记录已删除");
      // Rebase only the user's edits, preserving unrelated remote changes.
      for (const k of Object.keys(op.data))
        if (op.data[k] === op.base[k]) delete op.data[k];
      op.base = remote;
    }
    delete s.blocked;
    s.revision = -1;
  });
  await sync();
}

export async function discardOld(expected: State) {
  const fresh = await pull();
  if (!fresh || fresh.epoch === (expected.epoch || "")) throw Error();
  await db.transaction("rw", state, async () => {
    if (JSON.stringify(await read()) !== JSON.stringify(expected))
      throw Error();
    await state.put({ ...fresh, pending: [] }, "main");
  });
}
