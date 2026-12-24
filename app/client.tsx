"use client";
import Settings from "./settings";
import { Settings as Gear } from "lucide-react";
import { useEffect, useRef, useState } from "react";

function useRouter() {
  const push = (path: string) => {
    location.hash = path;
  };
  return { push, replace: (path: string) => location.replace("#" + path) };
}
import {
  Button,
  Dialog,
  Empty,
  NavBar,
  Popup,
  ProgressBar,
  SearchBar,
  Stepper,
  TabBar,
  Tabs,
  Toast,
  unstableSetRender,
} from "antd-mobile";
import {
  Film,
  Grid2X2,
  History,
  MapPin,
  MapPinOff,
  ChevronRight,
  Plus,
  X,
} from "lucide-react";
import dayjs from "dayjs";
import type { LogEntry, Roll, Model } from "../lib/schema";
import { save } from "../lib/local";
import dynamic from "next/dynamic";
const Timeline = dynamic(() => import("./timeline"), { ssr: false });
import { createRoot } from "react-dom/client";
// Ant Design Mobile v5 imperative dialogs need the React 19 root API.
unstableSetRender((node, container) => {
  const root = createRoot(container);
  root.render(node);
  return async () => {
    await Promise.resolve();
    root.unmount();
  };
});
import type { Point } from "./map";
const MapView = dynamic(() => import("./map"), { ssr: false });
type Props = {
  badge: React.ReactNode;
  points: Point[];
  rolls: Roll[];
  models: Model[];
  route: string;
  current?: Roll;
  logs: LogEntry[];
};
type Position =
  | { lat: number; lng: number; accuracy: number; timestamp: number }
  | { error: string };
function locate(): Promise<Position> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: "定位不可用" });
    navigator.geolocation.getCurrentPosition(
      ({ coords: c, timestamp }) =>
        resolve({
          lat: c.latitude,
          lng: c.longitude,
          accuracy: c.accuracy,
          timestamp: Math.round(timestamp),
        }),
      (e) =>
        resolve({
          error:
            ["定位失败", "未授权", "定位不可用", "定位超时"][e.code] ||
            "定位失败",
        }),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 5000 },
    );
  });
}
function useWrite() {
  const [pos, set] = useState<Position>(),
    [busy, lock] = useState(false);
  const pending = useRef(false);
  function retry() {
    set(undefined);
    locate().then(set);
  }
  useEffect(retry, []);
  const status = (
    <div className="status">
      {pos && "error" in pos ? (
        <>
          <MapPinOff size={18} />
          {pos.error}，仍可保存
          <button onClick={retry} type="button">
            重试
          </button>
        </>
      ) : (
        <>
          <MapPin size={18} />
          {pos ? "已获取位置" : "正在定位，仍可保存"}
        </>
      )}
    </div>
  );
  async function commit(
    kind: string,
    data: object,
    done: (id: number) => void,
  ) {
    if (pending.current) return;
    pending.current = true;
    lock(true);
    try {
      const location =
        pos && "lat" in pos && Date.now() - pos.timestamp > 30000
          ? await locate()
          : (pos ?? { error: "定位尚未完成" });
      const result = await save({
        kind,
        data,
        location,
        today: dayjs().format("YYYY-MM-DD"),
      });
      if (result.id) {
        done(result.id);
        Toast.show("已存本机");
      } else Toast.show(result.error || "保存失败");
    } catch {
      Toast.show("本机保存失败，请重试");
    } finally {
      pending.current = false;
      lock(false);
    }
  }
  return { status, busy, commit };
}
function Cover({ src }: { src?: string | null }) {
  return src ? (
    <img className="cover" alt="" src={src} />
  ) : (
    <svg className="cover" viewBox="0 0 40 60" aria-hidden>
      <rect x="12" y="2" width="16" height="10" rx="3" fill="#353430" />
      <rect x="4" y="8" width="32" height="48" rx="4" fill="#282721" />
      <path fill="#ffca36" d="M5 13h30v37H5z" />
      <path fill="#34332e" d="M5 21h30v20H5z" />
      <g fill="white">
        {[10, 16, 22, 28].map((x) => (
          <g key={x}>
            <rect x={x} y="23" width="3" height="2" />
            <rect x={x} y="37" width="3" height="2" />
          </g>
        ))}
      </g>
      <path stroke="#ffca36" strokeWidth="3" d="M13 31h14" />
    </svg>
  );
}
function Back({ title, to = "/" }: { title: string; to?: string }) {
  const router = useRouter();
  return <NavBar onBack={() => router.push(to)}>{title}</NavBar>;
}
function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return (
    <Popup
      visible
      onMaskClick={close}
      bodyStyle={{ borderRadius: "22px 22px 0 0" }}
    >
      <section className="sheet">
        <button aria-label="关闭" className="close" onClick={close}>
          <X />
        </button>
        <h2>{title}</h2>
        {children}
      </section>
    </Popup>
  );
}
function Frames({ r, m, close }: { r: Roll; m: Model; close: () => void }) {
  const [n, set] = useState<number | null>(r.left);
  const { status, busy, commit } = useWrite();
  return (
    <Sheet title="更新剩余张数" close={close}>
      <center>
        {r.code} · {m.name}
      </center>
      <Stepper
        min={0}
        max={r.total}
        digits={0}
        allowEmpty
        value={n}
        onChange={set}
      />
      <center>
        {r.left} → {n ?? "—"} 张{" "}
        {n !== null &&
          n !== r.left &&
          " · 本次" +
            (n > r.left ? "增加" : "减少") +
            " " +
            Math.abs(n - r.left) +
            " 张"}
      </center>
      <div className="shortcuts">
        {[1, 3, 5, 0].map((i) => (
          <Button
            key={i}
            onClick={() => set(i ? Math.max(0, (n ?? r.left) - i) : 0)}
          >
            {i ? "−" + i : "拍完"}
          </Button>
        ))}
      </div>
      {status}
      <Button
        block
        color="primary"
        loading={busy}
        disabled={n === null || n === r.left}
        onClick={() =>
          commit("frames", { id: r.id, updated: r.updated, left: n }, close)
        }
      >
        保存修改
      </Button>
    </Sheet>
  );
}
async function thumbnail(file: File) {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const scale = Math.min(1, 480 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/webp", 0.86);
    if (!url.startsWith("data:image/webp") || url.length > 500000)
      throw Error();
    return url;
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
function ModelForm({ m, close }: { m?: Model; close: () => void }) {
  const [cover, set] = useState(m?.cover ?? null),
    [loading, load] = useState(false);
  const { status, busy, commit } = useWrite();
  return (
    <Sheet title={m ? "编辑型号" : "新增型号"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          commit(
            "model",
            {
              id: m?.id,
              updated: m?.updated,
              name: f.get("name"),
              iso: Number(f.get("iso")),
              notes: f.get("notes"),
              cover,
            },
            close,
          );
        }}
      >
        <article>
          <label>
            产品名
            <input
              name="name"
              required
              defaultValue={m?.name}
              placeholder="如 Kodak Gold 200"
            />
          </label>
          <label>
            ISO
            <input
              name="iso"
              required
              type="number"
              inputMode="numeric"
              min={1}
              defaultValue={m?.iso}
            />
          </label>
          <label>
            胶卷封面
            <Cover src={cover} />
            <span className="pick">
              {loading ? "处理中" : "选择图片"}
              <input
                hidden
                type="file"
                accept="image/*"
                disabled={loading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  load(true);
                  try {
                    set(await thumbnail(file));
                  } catch {
                    Toast.show("请改用其他图片");
                  } finally {
                    load(false);
                  }
                }}
              />
            </span>
          </label>
          {cover && (
            <button type="button" onClick={() => set(null)}>
              移除封面
            </button>
          )}
          <textarea
            name="notes"
            placeholder="型号备注"
            defaultValue={m?.notes}
          />
        </article>
        {status}
        <Button
          type="submit"
          block
          loading={busy}
          disabled={loading}
          color="primary"
        >
          保存型号
        </Button>
        {m && (
          <button
            type="button"
            className="danger"
            onClick={async () => {
              if (await Dialog.confirm({ content: "确认删除此型号？" }))
                commit("deleteModel", { id: m.id, updated: m.updated }, close);
            }}
          >
            删除型号
          </button>
        )}
      </form>
    </Sheet>
  );
}
function RollForm({
  r: initial,
  models,
  add,
}: {
  r?: Roll;
  models: Model[];
  add: () => void;
}) {
  const router = useRouter();
  const { status, busy, commit } = useWrite();
  const [r] = useState(initial);
  const [total, setTotal] = useState(String(r?.total ?? 36)),
    [left, setLeft] = useState(String(r?.left ?? 36));
  return (
    <>
      <Back
        title={r ? "编辑胶卷" : "新增胶卷"}
        to={r ? "/rolls/" + r.id : "/"}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          commit(
            "roll",
            {
              id: r?.id,
              updated: r?.updated,
              code: f.get("code"),
              modelId: Number(f.get("modelId")),
              price: f.get("price")
                ? Math.round(Number(f.get("price")) * 100)
                : null,
              opened: f.get("opened") || null,
              notes: f.get("notes"),
              total: Number(total),
              left: Number(left),
            },
            (id) => router.replace("/rolls/" + id),
          );
        }}
      >
        <article>
          <label>
            胶卷编号
            <input
              name="code"
              required
              defaultValue={r?.code}
              placeholder="输入编号"
              onBlur={(e) => (e.target.value = e.target.value.toUpperCase())}
            />
          </label>
          <small>自动转为大写，编号不可重复</small>
          <label>
            胶卷型号
            <select name="modelId" required defaultValue={r?.modelId ?? ""}>
              <option value="" disabled>
                请选择
              </option>
              {models.map((m) => (
                <option value={m.id} key={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          {!models.length && (
            <Button type="button" onClick={add}>
              ＋ 新增型号
            </Button>
          )}
          <label>
            购入价格
            <input
              name="price"
              type="number"
              inputMode="decimal"
              min={0}
              step=".01"
              placeholder="¥ 可选"
              defaultValue={r?.price != null ? (r.price / 100).toFixed(2) : ""}
            />
          </label>
          <label>
            开封日期
            <input type="date" name="opened" defaultValue={r?.opened ?? ""} />
          </label>
          <label>
            总张数
            <input
              required
              inputMode="numeric"
              type="number"
              min={1}
              value={total}
              onChange={(e) => {
                if (left === total) setLeft(e.target.value);
                setTotal(e.target.value);
              }}
            />
          </label>
          <label>
            剩余张数
            <input
              required
              inputMode="numeric"
              type="number"
              min={0}
              max={total}
              value={left}
              onChange={(e) => setLeft(e.target.value)}
            />
          </label>
          <p>备注</p>
          <textarea name="notes" defaultValue={r?.notes} />
          {status}
        </article>
        <Button block type="submit" color="primary" loading={busy}>
          保存胶卷
        </Button>
        {r && (
          <button
            type="button"
            className="danger"
            onClick={async () => {
              if (
                await Dialog.confirm({
                  content: "删除胶卷并保留历史？编号将不可复用。",
                })
              )
                commit("deleteRoll", { id: r.id, updated: r.updated }, () =>
                  router.replace("/"),
                );
            }}
          >
            删除胶卷
          </button>
        )}
      </form>
    </>
  );
}
export default function Client({
  badge,
  points,
  route,
  current: r,
  models,
  rolls,
  logs,
}: Props) {
  const router = useRouter();
  const [showMap, toggleMap] = useState(false);
  const [filter, tab] = useState("最近使用"),
    [query, search] = useState(""),
    [editing, edit] = useState<Model | null>(),
    [frames, open] = useState<Roll>();
  const model = (a: Roll) => models.find((m) => m.id === a.modelId)!;
  const match = (s: string) => s.toUpperCase().includes(query.toUpperCase());
  const list = rolls.filter(
    (a) =>
      match(a.code + " " + model(a).name) &&
      (filter === "最近使用"
        ? ["拍摄中", "已退卷"].includes(a.status || "拍摄中")
        : filter === a.status),
  );
  const map = route === "map",
    lib = route === "models",
    hist = route === "history",
    detail = route.startsWith("rolls/");
  const card = (a: Roll) => (
    <div key={a.id} className="card">
      <a href={"#/rolls/" + a.id}>
        <Cover src={model(a).cover} />
        <div className="info">
          <b>
            {a.code} <mark data-stage={a.status}>{a.status}</mark>
          </b>
          <span>{model(a).name}</span>
          <strong>剩余 {a.left} 张</strong>
          <small>
            已用 {a.total - a.left} / {a.total}
          </small>
          <div className="bar">
            <ProgressBar
              percent={(a.left / a.total) * 100}
              style={{ "--fill-color": a.left <= 5 ? "#ec8521" : "#ffbf1e" }}
            />
            {Math.round((a.left / a.total) * 100)}%
          </div>
        </div>
      </a>
      <Button
        color="primary"
        onClick={() =>
          !detail && a.status !== "拍摄中"
            ? router.push("/rolls/" + a.id)
            : open(a)
        }
      >
        {!detail && a.status !== "拍摄中" ? "查看详情" : "更新张数"}
      </Button>
    </div>
  );
  return (
    <main>
      {route === "settings" ? (
        <>
          <Back title="数据与备份" />
          <Settings />
        </>
      ) : detail ? (
        r && !route.endsWith("edit") ? (
          <>
            <Back title="胶卷详情" />
            {card(r)}
            <Life key={r.updated} r={r} />
            {r.status === "已退卷" && logs.find((l) => l.kind === "已退卷") && (
              <article>
                退卷于{" "}
                {dayjs(logs.find((l) => l.kind === "已退卷")!.time).format(
                  "YYYY-MM-DD HH:mm",
                )}
              </article>
            )}
            <article>
              <a className="edit" href={"#/" + route + "/edit"}>
                编辑胶卷 ›
              </a>
              <p>
                ISO {model(r).iso} ·{" "}
                {r.price == null
                  ? "未记录价格"
                  : "¥" + (r.price / 100).toFixed(2)}
              </p>
              <p suppressHydrationWarning>
                {r.opened
                  ? "开封于 " +
                    r.opened +
                    " · " +
                    dayjs().startOf("day").diff(dayjs(r.opened), "day") +
                    " 天"
                  : "未开封"}
              </p>
              {r.notes}
            </article>
            <Button block onClick={() => toggleMap(!showMap)}>
              胶卷足迹 {showMap ? "收起" : "展开"}
            </Button>
            {showMap && (
              <Trails logs={logs} models={models} rolls={rolls} current={r} />
            )}
            <h3>操作历史</h3>
            <Timeline key={logs[0]?.id} logs={logs} roll={r.id} />
          </>
        ) : (
          <RollForm r={r} models={models} add={() => edit(null)} />
        )
      ) : (
        <>
          <header>
            <h1>
              <img
                src="/icon-64.png"
                alt=""
                width="27"
                height="27"
                style={{ borderRadius: 6 }}
              />
              {map
                ? "胶片足迹"
                : lib
                  ? "胶卷型号"
                  : hist
                    ? "操作历史"
                    : "FilmLog"}
            </h1>
            {badge}
            {!map && !lib && !hist && (
              <a href="#/settings" aria-label="设置">
                <Gear size={20} />
              </a>
            )}
            {!hist && !map && (
              <Button
                color="primary"
                onClick={() => (lib ? edit(null) : router.push("/rolls/new"))}
              >
                <Plus size={18} />
                {lib ? "新增型号" : "添加胶卷"}
              </Button>
            )}
          </header>
          {map ? (
            <Trails logs={logs} models={models} rolls={rolls} />
          ) : hist ? (
            <Timeline logs={logs} rolls={rolls} />
          ) : (
            <>
              <SearchBar
                placeholder={lib ? "搜索型号" : "搜索编号或型号"}
                value={query}
                onChange={search}
              />
              {lib ? (
                <section className="models">
                  {models
                    .filter((m) => match(m.name))
                    .map((m) => (
                      <button
                        className="model"
                        key={m.id}
                        onClick={() => edit(m)}
                      >
                        <Cover src={m.cover} />
                        <div>
                          <b>{m.name}</b>
                          <p>ISO {m.iso}</p>
                          <mark>
                            持有{" "}
                            {rolls.filter((a) => a.modelId === m.id).length} 卷
                          </mark>
                        </div>
                        <ChevronRight />
                      </button>
                    ))}
                  {!models.some((m) => match(m.name)) && (
                    <Empty description="暂无型号" />
                  )}
                </section>
              ) : (
                <>
                  <Tabs activeKey={filter} onChange={tab}>
                    {["最近使用", ...stages].map((k) => (
                      <Tabs.Tab title={k} key={k} />
                    ))}
                  </Tabs>
                  {list.map(card)}
                  {!list.length && (
                    <Empty
                      description={query ? "没有匹配的胶卷" : "暂无胶卷"}
                    />
                  )}
                </>
              )}
            </>
          )}
          <footer>
            <TabBar
              activeKey={"/" + route}
              onChange={(key) => router.push(key)}
            >
              {[
                ["/", "胶卷", Film],
                ["/models", "型号", Grid2X2],
                ["/map", "足迹", MapPin],
                ["/history", "历史", History],
              ].map(([key, title, Icon]) => (
                <TabBar.Item
                  key={String(key)}
                  title={String(title)}
                  icon={<Icon />}
                />
              ))}
            </TabBar>
          </footer>
        </>
      )}
      {editing !== undefined && (
        <ModelForm m={editing ?? undefined} close={() => edit(undefined)} />
      )}
      {frames && (
        <Frames r={frames} m={model(frames)} close={() => open(undefined)} />
      )}
    </main>
  );
}

import { stages } from "../lib/operation";
function Life({ r }: { r: Roll }) {
  const { commit, busy } = useWrite();
  const [target, set] = useState("");
  const actions: Record<string, string[]> = {
    未开封: ["拍摄中"],
    拍摄中: ["已退卷", "已拍完"],
    已退卷: ["拍摄中", "已拍完"],
    已拍完: ["冲扫中", "已归档"],
    冲扫中: ["已归档"],
  };
  const labels: Record<string, string> = {
    拍摄中: r.status === "已退卷" ? "重新装卷" : "装卷",
    已退卷: "中途退卷",
    已拍完: "结束拍摄",
    冲扫中: "送冲",
    已归档: "归档",
  };
  return (
    <article className="tools">
      <b>
        {r.status} · 已用 {r.total - r.left} 张
      </b>
      {r.status === "已退卷" && (
        <p>
          上次退卷后剩余 {r.left} 张。请按相机过片方式确认位置，避免重复曝光。
        </p>
      )}
      {r.lab && <span>{r.lab}</span>}
      {r.developCost != null && <span>冲扫 ¥{r.developCost / 100}</span>}
      {r.developNotes}
      {(["developingAt", "archivedAt"] as const).map((k, i) =>
        r[k] ? (
          <span key={k}>
            {i ? "归档" : "送冲"} · {dayjs(r[k]).format("YYYY-MM-DD")}
          </span>
        ) : null,
      )}
      <div>
        {(actions[r.status || ""] || []).map((x) => (
          <Button size="small" key={x} color="primary" onClick={() => set(x)}>
            {labels[x]}
          </Button>
        ))}{" "}
        <Button size="small" onClick={() => set(r.status || "拍摄中")}>
          修正 / 补录
        </Button>
      </div>
      {target && (
        <form
          className="tools"
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            const date = (k: string) =>
              d.get(k) ? dayjs(String(d.get(k))).valueOf() : null;
            commit(
              "roll",
              {
                id: r.id,
                updated: r.updated,
                status: target,
                lab: d.get("lab"),
                developNotes: d.get("developNotes"),
                developCost: d.get("cost")
                  ? Math.round(Number(d.get("cost")) * 100)
                  : null,
                developingAt: date("start"),
                archivedAt: date("end"),
                left: Number(d.get("left")),
              },
              () => set(""),
            );
          }}
        >
          <label>
            更新状态
            <select value={target} onChange={(e) => set(e.target.value)}>
              {stages.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label>
            校准剩余张数
            <input
              name="left"
              type="number"
              min="0"
              max={r.total}
              required
              defaultValue={r.left}
            />
          </label>
          <details open={["冲扫中", "已归档"].includes(target)}>
            <summary>冲扫与退卷备注</summary>
            <input name="lab" placeholder="冲扫店" defaultValue={r.lab || ""} />
            <input
              name="cost"
              type="number"
              min="0"
              step=".01"
              placeholder="冲扫费用（元）"
              defaultValue={r.developCost == null ? "" : r.developCost / 100}
            />
            <label>
              送冲日期
              <input
                type="date"
                name="start"
                defaultValue={
                  r.developingAt
                    ? dayjs(r.developingAt).format("YYYY-MM-DD")
                    : ""
                }
              />
            </label>
            <label>
              归档日期
              <input
                type="date"
                name="end"
                defaultValue={
                  r.archivedAt ? dayjs(r.archivedAt).format("YYYY-MM-DD") : ""
                }
              />
            </label>
            <input
              name="developNotes"
              placeholder="备注"
              defaultValue={r.developNotes || ""}
            />
          </details>
          <Button type="submit" loading={busy} color="primary">
            确认更新
          </Button>
          <Button type="button" onClick={() => set("")}>
            取消
          </Button>
        </form>
      )}
    </article>
  );
}

function Trails({
  logs,
  rolls,
  models,
  current,
}: Pick<Props, "logs" | "rolls" | "models" | "current">) {
  const [code, C] = useState(""),
    [model, M] = useState(""),
    [start, S] = useState(""),
    [end, E] = useState(""),
    [selected, P] = useState(""),
    [line, L] = useState(false),
    [pos, G] = useState("");
  const entries = logs.flatMap((l) => {
    const r = rolls.find((r) => r.id === l.rollId),
      date = dayjs(l.time).format("YYYY-MM-DD");
    if (
      !r ||
      !l.before ||
      !l.after ||
      !r.code.includes(code.toUpperCase()) ||
      (model && String(r.modelId) !== model) ||
      date < start ||
      (end && date > end)
    )
      return [];
    const from = JSON.parse(l.before).left,
      to = JSON.parse(l.after).left;
    if (!(from > to) || JSON.parse(l.after).measurement === false) return [];
    const key = l.operationId || String(l.id),
      pins = JSON.parse(r.pins || "{}"),
      pin = pins[key] || {},
      loc = { ...JSON.parse(l.location), ...pin };
    return [
      {
        key,
        r,
        pins,
        pin,
        time: l.time,
        from,
        to,
        lat: loc.lat,
        lng: loc.lng,
        accuracy: loc.accuracy || 0,
      },
    ];
  });
  const pts = entries.filter((x) => !x.pin.excluded && x.lat != null);
  const x = entries.find((x) => x.key === selected);
  function pick(k: string) {
    P(k);
    G("");
  }
  return (
    <article className="tools">
      {!current && (
        <details>
          <summary>筛选 · {entries.length} 次记录</summary>
          <input
            placeholder="胶卷编号"
            value={code}
            onChange={(e) => C(e.target.value)}
          />
          <select value={model} onChange={(e) => M(e.target.value)}>
            <option value="">所有型号</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <label>
            从<input type="date" onChange={(e) => S(e.target.value)} />
          </label>
          <label>
            至<input type="date" onChange={(e) => E(e.target.value)} />
          </label>
        </details>
      )}
      {pts.length > 0 || x ? (
        <MapView
          lat={pts[0]?.lat ?? 30}
          lng={pts[0]?.lng ?? 110}
          accuracy={0}
          points={pts}
          line={line}
          select={pick}
          pick={x ? (a, b) => G(a + "," + b) : undefined}
        />
      ) : (
        <p>暂无定位，可从列表补充</p>
      )}
      {current && (
        <Button size="small" onClick={() => L(!line)}>
          {line ? "隐藏" : "连接"}记录顺序
        </Button>
      )}
      {x && <PinForm key={x.key} item={x} pos={pos} close={() => pick("")} />}
      {entries.map((e) => (
        <button
          key={e.key}
          onClick={() => pick(e.key)}
          style={{ textAlign: "left", paddingBlock: 8 }}
        >
          <b>
            {e.r.code} · {e.from} → {e.to} 张
          </b>
          　{dayjs(e.time).format("YY/MM/DD HH:mm")}
          <p>
            {e.pin.excluded
              ? "已排除"
              : e.pin.name ||
                (e.lat == null
                  ? "补充地点"
                  : e.lat.toFixed(4) + ", " + e.lng.toFixed(4))}{" "}
            {e.pin.note}
          </p>
        </button>
      ))}
    </article>
  );
}
type Pin = {
  name: string;
  note: string;
  excluded: boolean;
  lat?: number;
  lng?: number;
};
function PinForm({
  item: x,
  pos,
  close,
}: {
  item: {
    key: string;
    r: Roll;
    time: number;
    pins: Record<string, Pin>;
    pin: Pin;
    lat?: number;
    lng?: number;
  };
  pos: string;
  close: () => void;
}) {
  const { commit } = useWrite();
  function update(pin?: Pin) {
    const pins = { ...x.pins };
    if (pin) pins[x.key] = pin;
    else delete pins[x.key];
    commit(
      "roll",
      { id: x.r.id, updated: x.r.updated, pins: JSON.stringify(pins) },
      close,
    );
  }
  return (
    <form
      className="tools"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget),
          v = String(d.get("pos")).trim(),
          [lat, lng] = v.split(",").map(Number);
        if (
          v &&
          (!Number.isFinite(lat + lng) ||
            Math.abs(lat) > 90 ||
            Math.abs(lng) > 180)
        )
          return Toast.show("请填写纬度,经度");
        update({
          name: String(d.get("name")),
          note: String(d.get("note")),
          excluded: d.has("hide"),
          ...(v ? { lat, lng } : {}),
        });
      }}
    >
      <b>
        {dayjs(x.time).format("YYYY-MM-DD HH:mm")} · {x.r.code}
      </b>
      <a href={"#/rolls/" + x.r.id}>查看胶卷 {x.r.code} ›</a>
      <input name="name" placeholder="地点名称" defaultValue={x.pin.name} />
      <input name="note" placeholder="拍摄备注" defaultValue={x.pin.note} />
      <input
        name="pos"
        key={pos}
        placeholder="点地图或输入纬度,经度"
        defaultValue={pos || (x.lat != null ? x.lat + "," + x.lng : "")}
      />
      <label>
        <input
          style={{ width: 18 }}
          type="checkbox"
          name="hide"
          defaultChecked={x.pin.excluded}
        />{" "}
        未拍摄，排除出地图
      </label>
      <div>
        <Button type="submit" color="primary">
          保存
        </Button>
        <Button type="button" onClick={() => update()}>
          重置
        </Button>
        <Button type="button" onClick={close}>
          关闭
        </Button>
      </div>
    </form>
  );
}
