"use client";
import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import Client from "./client";
import { read, sync, status, resolve, type State } from "../lib/local";
import { Dialog, Toast } from "antd-mobile";
function conflict(s: State) {
  const b = s.blocked!,
    op = s.pending[0];
  const name = op.data.code || op.base?.code || op.data.name || op.base?.name;
  const canMerge =
    b.remote && !b.remote.deleted && op.base && !b.message.includes("仍有胶卷");
  const duplicate = b.message.includes("胶卷编号");
  const describe = (record?: object) =>
    record
      ? Object.entries(record)
          .filter(([k]) =>
            [
              "code",
              "name",
              "left",
              "total",
              "notes",
              "opened",
              "iso",
              "price",
              "modelId",
              "cover",
            ].includes(k),
          )
          .map(([k, v]) =>
            k === "cover" ? (
              v ? (
                <img key={k} className="cover" src={String(v)} alt="封面" />
              ) : null
            ) : (
              <div key={k}>
                {
                  (
                    {
                      code: "编号",
                      name: "型号",
                      left: "剩余",
                      total: "总张数",
                      notes: "备注",
                      opened: "开封日期",
                      iso: "ISO",
                      price: "价格（分）",
                      modelId: "型号 ID",
                    } as Record<string, string>
                  )[k]
                }{" "}
                · {String(v ?? "—")}
              </div>
            ),
          )
      : "无";
  async function choose(local: boolean) {
    const code =
      local && duplicate ? window.prompt("请输入新的胶卷编号") : undefined;
    if (local && duplicate && !code) return;
    if (!local && !window.confirm("放弃这次本地修改？后续操作仍会逐条同步。"))
      return;
    try {
      await resolve(op.uuid, local ? "local" : "remote", code || undefined);
    } catch {
      Toast.show("处理失败，请重试");
    }
  }
  Dialog.show({
    title: "同步冲突 · " + String(name),
    content: (
      <div style={{ overflowWrap: "anywhere" }}>
        {b.message}
        <h4>本机</h4>
        {op.kind.startsWith("delete")
          ? "删除记录"
          : describe({ ...op.base, ...op.data })}
        <h4>服务器</h4>
        {b.remote?.deleted ? "已删除" : describe(b.remote)}
      </div>
    ),
    closeOnAction: true,
    actions: [
      ...(canMerge || duplicate
        ? [
            {
              key: "local",
              text: duplicate ? "更换编号" : "保留本机修改",
              onClick: () => choose(true),
            },
          ]
        : []),
      { key: "remote", text: "放弃本次修改", onClick: () => choose(false) },
      { key: "later", text: "稍后处理" },
    ],
  });
}
export default function Offline() {
  const [s, set] = useState<State>(),
    [network, update] = useState(status),
    [route, go] = useState(""),
    [ready, cache] = useState(false),
    [error, fail] = useState(false);
  useEffect(() => {
    function navigate() {
      go((location.hash.slice(1) || location.pathname).replace(/^\//, ""));
      window.scrollTo(0, 0);
    }
    function refresh() {
      if (document.visibilityState === "visible") void sync();
    }
    function changed() {
      update(status);
    }
    navigate();
    const sub = liveQuery(read).subscribe({
      next: set,
      error: () => fail(true),
    });
    window.addEventListener("hashchange", navigate);
    window.addEventListener("filmstatus", changed);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = setInterval(refresh, 30000);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .then(() => navigator.serviceWorker.ready)
        .then(() => cache(true))
        .catch(() => cache(false));
    }
    refresh();
    return () => {
      sub.unsubscribe();
      clearInterval(timer);
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("filmstatus", changed);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  if (error || !s)
    return (
      <main className="start">
        <img width="64" src="/icon-64.png" alt="" />
        <h2>FilmLog</h2>
        <p>
          {error
            ? "本地数据库不可用，请检查储存权限"
            : network === "连接中"
              ? "正在打开胶卷库…"
              : "首次使用需要连接服务器，请检查网络或私人组网。"}
        </p>
        <button onClick={() => location.reload()}>重新加载</button>
      </main>
    );
  const rolls = s.rolls
    .filter((r) => !r.deleted)
    .sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0) || b.created - a.created);
  const current = rolls.find((r) => r.id === Number(route.split("/")[1]));
  const path =
    route.startsWith("rolls/") && !current && route !== "rolls/new"
      ? ""
      : route;
  const logs = s.logs
    .filter((l) => !current || l.rollId === current.id)
    .sort((a, b) => b.time - a.time || b.id - a.id);
  const points = current
    ? logs.flatMap((row) => {
        if (!row.before || !row.after) return [];
        const pos = JSON.parse(row.location),
          from = JSON.parse(row.before).left,
          to = JSON.parse(row.after).left;
        return pos.error || from === to
          ? []
          : [{ ...pos, time: row.time, from, to }];
      })
    : [];
  const label = s.blocked
    ? "同步冲突"
    : s.pending.length
      ? "待同步 " + s.pending.length
      : network;
  function inspect() {
    if (!s) return;
    if (s.blocked) return conflict(s);
    void navigator.storage?.persist?.().catch(() => false);
    void sync();
    Toast.show({
      content:
        (ready ? "离线启动已就绪" : "离线资源尚未就绪") +
        " · " +
        s.pending.length +
        " 项待同步，正在重试",
    });
  }
  return (
    <>
      <button className={"sync " + (s.blocked ? "warn" : "")} onClick={inspect}>
        {label}
      </button>
      <Client
        key={path}
        route={path}
        rolls={rolls}
        models={s.models
          .filter((m) => !m.deleted)
          .sort((a, b) => a.name.localeCompare(b.name))}
        current={current}
        logs={logs}
        points={points}
      />
    </>
  );
}
