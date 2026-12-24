import { useState } from "react";
import dayjs from "dayjs";
import { Popup, NavBar, InfiniteScroll, Empty } from "antd-mobile";
import { ChevronRight, MapPin, MapPinOff } from "lucide-react";
import dynamic from "next/dynamic";

import type { LogEntry, Roll } from "../lib/schema";
const MapView = dynamic(() => import("./map"), { ssr: false });
const fields: Record<string, string> = {
  status: "状态",
  lab: "冲扫店",
  developNotes: "冲扫 / 退卷备注",
  developCost: "冲扫费用",
  finishedAt: "拍完时间",
  developingAt: "送冲时间",
  archivedAt: "归档时间",
  code: "编号",
  name: "产品名",
  modelId: "型号 ID",
  price: "购入价格",
  iso: "ISO",
  opened: "开封日期",
  total: "总张数",
  left: "剩余张数",
  notes: "备注",
  cover: "胶卷封面",
};
function show(key: string, value: unknown) {
  if (value == null || value === "") return "—";
  if (key.endsWith("At")) return dayjs(Number(value)).format("YYYY-MM-DD");
  if (key === "price" || key === "developCost")
    return "¥" + (Number(value) / 100).toFixed(2);
  if (key === "cover")
    return <img className="cover" alt="封面" src={String(value)} />;
  return String(value);
}
function Entry({ item, detail = false }: { item: LogEntry; detail?: boolean }) {
  const a = JSON.parse(item.before || "{}"),
    b = JSON.parse(item.after || "{}"),
    snap = item.after ? b : a,
    pos = JSON.parse(item.location);
  const keys = Object.keys(fields).filter((k) => a[k] !== b[k]);
  return (
    <div className="entry">
      <b>{item.kind}</b>
      <p>
        {snap.code && snap.code + " · "}
        {snap.name}
      </p>
      {!detail && item.kind === "新增胶卷" ? (
        <p>剩余 {snap.left} 张</p>
      ) : item.kind === "更新剩余张数" ? (
        <>
          <strong>
            {a.left} → {b.left} 张
          </strong>
          {detail && (
            <p>
              本次{a.left > b.left ? "减少" : "增加"}{" "}
              {Math.abs(a.left - b.left)} 张
            </p>
          )}
        </>
      ) : (
        keys.slice(0, detail ? undefined : 1).map((k) => (
          <p key={k}>
            {fields[k]} {item.before && show(k, a[k])}
            {item.before && item.after && " → "}
            {item.after && show(k, b[k])}
          </p>
        ))
      )}
      {detail && <p>{dayjs(item.time).format("YYYY-MM-DD HH:mm:ss")}</p>}
      {pos.error ? (
        <p>
          <MapPinOff size={16} /> 未获取位置{detail && " · " + pos.error}
        </p>
      ) : detail ? (
        <>
          <h3>操作位置</h3>
          {navigator.onLine ? <MapView {...pos} /> : <p>离线时仅显示坐标</p>}
          <p>
            {pos.lat.toFixed(5)}, {pos.lng.toFixed(5)} · ±
            {Math.round(pos.accuracy)} m
          </p>
        </>
      ) : (
        <span>
          <MapPin size={16} /> 查看地图
        </span>
      )}
    </div>
  );
}
export default function Timeline({
  logs,
  roll,
  rolls,
}: {
  logs: LogEntry[];
  roll?: number;
  rolls?: Roll[];
}) {
  const [selected, select] = useState<LogEntry>(),
    [kind, filter] = useState(""),
    [id, pick] = useState(roll),
    [limit, showMore] = useState(30);
  const filtered = logs.filter(
    (x) => (!id || id === x.rollId) && (!kind || kind === x.kind),
  );
  const rows = filtered.slice(0, limit),
    has = filtered.length > limit;
  function load(r?: number, k?: string) {
    pick(r);
    filter(k || "");
    showMore(30);
  }
  return (
    <>
      {rolls && (
        <div className="filters">
          <select value={kind} onChange={(e) => load(id, e.target.value)}>
            <option value="">全部操作</option>
            {[
              "新增胶卷",
              "未开封",
              "拍摄中",
              "已退卷",
              "已拍完",
              "冲扫中",
              "已归档",
              "修正足迹",
              "更新剩余张数",
              "修改胶卷",
              "删除胶卷",
              "新增型号",
              "修改型号",
              "删除型号",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            value={id || ""}
            onChange={(e) => load(Number(e.target.value) || undefined, kind)}
          >
            <option value="">全部胶卷</option>
            {rolls.map((r) => (
              <option key={r.id} value={r.id}>
                {r.code}
              </option>
            ))}
          </select>
        </div>
      )}
      {rows.map((item, i) => (
        <section key={item.operationId ?? item.id}>
          {(!i || !dayjs(item.time).isSame(rows[i - 1].time, "day")) && (
            <h3>{dayjs(item.time).format("YYYY 年 M 月 D 日")}</h3>
          )}
          <button className="event" onClick={() => select(item)}>
            <time>{dayjs(item.time).format("HH:mm")}</time>
            <Entry item={item} />
            <ChevronRight />
          </button>
        </section>
      ))}
      {!rows.length && <Empty description="暂无记录" />}
      {has && (
        <InfiniteScroll
          hasMore={has}
          loadMore={async () => showMore((n) => n + 30)}
        />
      )}
      {selected && (
        <Popup visible onMaskClick={() => select(undefined)}>
          <div className="record">
            <NavBar onBack={() => select(undefined)}>操作详情</NavBar>
            <article>
              <Entry item={selected} detail />
            </article>
          </div>
        </Popup>
      )}
    </>
  );
}
