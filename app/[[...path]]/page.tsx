import Client from "../client";
import { inventory, history, footprint } from "../../lib/store";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
}: {
  params: Promise<{ path?: string[] }>;
}) {
  const path = (await params).path ?? [];
  const route = path.join("/");
  if (!/^(|models|history|rolls\/(new|\d+(\/edit)?))$/.test(route)) notFound();
  const data = inventory();
  const current = data.rolls.find((r) => r.id === Number(path[1]));
  if (path[0] === "rolls" && path[1] !== "new" && !current) notFound();
  const logs =
    route === "history" || (current && path.length === 2)
      ? history(current?.id)
      : [];
  return (
    <Client
      points={current && path.length === 2 ? footprint(current.id) : []}
      key={route}
      {...data}
      route={route}
      current={current}
      logs={logs}
    />
  );
}
