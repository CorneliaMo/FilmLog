import L from "leaflet";
import { useRef, useEffect, useState } from "react";
import dayjs from "dayjs";
export type Point = {
  lat: number;
  lng: number;
  accuracy: number;
  key?: string;
  time: number;
  from: number;
  to: number;
};
export default function MapView({
  lat,
  lng,
  accuracy,
  points,
  line,
  select,
  pick,
}: {
  lat: number;
  lng: number;
  accuracy: number;
  line?: boolean;
  select?: (k: string) => void;
  pick?: (a: number, b: number) => void;
  points?: Point[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const map = L.map(ref.current!).setView([lat, lng], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    })
      .on("tileerror", () => setFailed(true))
      .addTo(map);
    if (points) {
      const xy = points.map((p) => [p.lat, p.lng] as L.LatLngTuple);
      if (xy.length) map.fitBounds(xy, { padding: [24, 24], maxZoom: 16 });
      else map.setView([lat, lng], 4);
      if (line)
        L.polyline(xy, { dashArray: "5 7", color: "#bc8600" }).addTo(map);
      const group = L.layerGroup().addTo(map);
      function draw() {
        group.clearLayers();
        const bins = new Map<string, Point[]>();
        for (const p of points!) {
          const q = map.project([p.lat, p.lng]),
            k = Math.round(q.x / 38) + "," + Math.round(q.y / 38);
          bins.set(k, [...(bins.get(k) || []), p]);
        }
        for (const items of bins.values()) {
          const p = items[0],
            multi = items.length > 1;
          L.circleMarker([p.lat, p.lng], {
            radius: multi ? 16 : 10,
            color: "white",
            fillColor: "#eda900",
            fillOpacity: 1,
            bubblingMouseEvents: false,
          })
            .addTo(group)
            .bindTooltip(
              multi
                ? String(items.length)
                : dayjs(p.time).format("MM-DD HH:mm"),
              { permanent: multi, direction: "center" },
            )
            .on("click", () => {
              if (multi && map.getZoom() < 18)
                map.setView([p.lat, p.lng], map.getZoom() + 2);
              else select?.(p.key!);
            });
        }
      }
      draw();
      map.on("zoomend", draw);
      map.on("click", (e) => pick?.(e.latlng.lat, e.latlng.lng));
      const btn = L.control.scale().addTo(map);
      const locate = new L.Control({ position: "topright" });
      locate.onAdd = () => {
        const b = document.createElement("button");
        b.textContent = "定位";
        b.style.cssText = "padding:8px;background:white";
        L.DomEvent.disableClickPropagation(b);
        b.onclick = () => map.locate({ setView: true, maxZoom: 16 });
        return b;
      };
      locate.addTo(map);
    } else {
      L.circle([lat, lng], {
        radius: accuracy,
        color: "#e9a000",
        weight: 1,
      }).addTo(map);
      L.circleMarker([lat, lng], {
        radius: 10,
        color: "white",
        fillColor: "#f4a700",
        fillOpacity: 1,
      }).addTo(map);
    }
    return () => {
      map.remove();
    };
  }, [lat, lng, accuracy, JSON.stringify(points), line, !!pick]);
  return (
    <>
      {failed && (
        <p>
          部分地图未加载，
          <a
            href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=16/${lat}/${lng}`}
          >
            在 OpenStreetMap 查看 ↗
          </a>
        </p>
      )}
      <div ref={ref} style={{ height: "42dvh", borderRadius: 12 }} />
    </>
  );
}
