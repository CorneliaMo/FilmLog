import { useState, useEffect } from "react";
import { Button, Toast } from "antd-mobile";
import { read, discardOld, sync } from "../lib/local";
type Config = {
  hour: number;
  minute: number;
  day: number;
  enabled: boolean;
  keep: number;
};
type Info = {
  counts: number[];
  cfg: Config;
  configured: boolean;
  encrypted: boolean;
  message: string;
  success: number;
};
function download(b: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export default function Settings() {
  const [info, I] = useState<Info>(),
    [key, K] = useState(""),
    [files, F] = useState<string[]>([]),
    [busy, B] = useState(false),
    [pending, P] = useState(0);
  async function api(action: string, body?: BodyInit, headers = {}) {
    const res = await fetch("/api/backup?a=" + action, {
      method: "POST",
      headers: { "x-film": "2", "x-admin": key, ...headers },
      body,
    });
    if (!res.ok)
      throw Error(
        res.status === 403
          ? "请检查维护密钥"
          : "请求失败，请检查备份、连接及服务器配置",
      );
    return res;
  }
  async function refresh() {
    P((await read())?.pending.length || 0);
    I(await (await api("info")).json());
  }
  async function task(fn: () => Promise<void>) {
    B(true);
    try {
      await fn();
    } catch (e) {
      Toast.show(String(e));
    } finally {
      B(false);
    }
  }
  useEffect(() => {
    void task(refresh);
  }, []);
  async function save(action: string) {
    const res = await api(action);
    download(
      await res.blob(),
      res.headers.get("Content-Disposition")!.split("=")[1],
    );
  }
  async function restore(file: Blob) {
    const preview = await (await api("preview", file)).json();
    if ((await read())?.pending.length) throw Error("请先同步本机记录");
    if (
      !confirm(
        "胶卷 / 型号 / 历史 / 张数减少记录\n当前 " +
          preview.current.join(" / ") +
          "\n备份 " +
          preview.counts.join(" / ") +
          "\n确认覆盖服务器全部数据？请确认其他设备也已同步。",
      )
    )
      return;
    await api("restore", file, {
      "x-expected": preview.expected,
      "x-digest": preview.digest,
    });
    await sync();
    location.reload();
  }
  const button = (label: string, fn: () => Promise<void>) => (
    <Button disabled={busy} onClick={() => task(fn)}>
      {label}
    </Button>
  );
  return (
    <>
      <article className="tools">
        <b>本机 · {pending} 项待同步</b>服务器备份不含尚未同步的修改
        {button("导出本机快照（明文，仅供救援）", async () => {
          download(
            new Blob([JSON.stringify(await read())]),
            "local-rescue.json",
          );
        })}
        {button("恢复后重新初始化旧设备", async () => {
          const s = await read();
          if (
            s &&
            confirm("仅用于服务器恢复后。请先导出本机快照，继续将丢弃旧队列。")
          ) {
            await discardOld(s);
            location.reload();
          }
        })}
        {button("刷新状态", refresh)}
      </article>
      {info && (
        <>
          <article className="tools">
            <b>服务器 · 含已删除记录</b>胶卷 / 型号 / 历史 / 张数减少记录
            <span>{info.counts.join(" / ")}</span>
            {button(
              info.encrypted ? "导出加密备份" : "导出完整备份（未加密）",
              () => save("export"),
            )}
            <details>
              <summary>导出 CSV（明文）</summary>
              {["rolls", "models", "logs", "footprints"].map((t, i) => (
                <span key={t}>
                  {button(["胶卷", "型号", "历史", "足迹"][i], () =>
                    save("csv&table=" + t),
                  )}
                </span>
              ))}
            </details>
            <label>
              维护密钥
              <input
                type="password"
                autoComplete="off"
                value={key}
                onChange={(e) => K(e.target.value)}
              />
            </label>
            <label>
              从完整备份恢复
              <input
                disabled={busy}
                type="file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) task(() => restore(f));
                  e.target.value = "";
                }}
              />
            </label>
          </article>
          <article className="tools">
            <b>WebDAV · {info.configured ? "已配置" : "未配置"}</b>
            {info.configured && (
              <>
                {info.message}
                <span>
                  上次成功 ·{" "}
                  {info.success
                    ? new Date(info.success).toLocaleString()
                    : "暂无"}
                </span>
                <form
                  className="tools"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const d = new FormData(e.currentTarget),
                      [hour, minute] = String(d.get("time"))
                        .split(":")
                        .map(Number);
                    task(async () => {
                      await api(
                        "settings",
                        JSON.stringify({
                          hour,
                          minute,
                          day: Number(d.get("day")),
                          keep: Number(d.get("keep")),
                          enabled: d.has("enabled"),
                        }),
                      );
                      Toast.show("已保存");
                      await refresh();
                    });
                  }}
                >
                  <label>
                    <input
                      type="checkbox"
                      style={{ width: 18 }}
                      name="enabled"
                      defaultChecked={info.cfg.enabled}
                    />{" "}
                    自动备份 · 北京时间
                  </label>
                  <select name="day" defaultValue={info.cfg.day}>
                    {["每天", ..."日一二三四五六"].map((d, i) => (
                      <option key={d} value={i - 1}>
                        {i ? "每周" + d : d}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    type="time"
                    name="time"
                    defaultValue={[info.cfg.hour, info.cfg.minute]
                      .map((x) => String(x).padStart(2, "0"))
                      .join(":")}
                  />
                  <label>
                    保留份数
                    <input
                      type="number"
                      required
                      min="1"
                      max="3650"
                      name="keep"
                      defaultValue={info.cfg.keep}
                    />
                  </label>
                  <Button type="submit" disabled={busy} color="primary">
                    保存计划
                  </Button>
                </form>
                {button("立即备份", async () => {
                  try {
                    await api("run");
                  } finally {
                    await refresh();
                  }
                })}
                {button("测试连接 · 列出备份", async () => {
                  F(await (await api("list")).json());
                  Toast.show("连接成功");
                })}
                {files.map((n) => (
                  <div key={n}>
                    {new Date(Number(n.split("-")[1])).toLocaleString()}
                    <br />
                    {button("下载", () => save("download&name=" + n))}
                    {button("恢复", async () =>
                      restore(await (await api("download&name=" + n)).blob()),
                    )}
                  </div>
                ))}
              </>
            )}
          </article>
        </>
      )}
    </>
  );
}
