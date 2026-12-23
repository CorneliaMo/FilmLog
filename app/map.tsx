import L from "leaflet";
import { useRef, useEffect, useState } from "react";
import dayjs from "dayjs";
export type Point = {
  lat: number;
  lng: number;
  accuracy: number;
  time: number;
  from: number;
  to: number;
};
export default function MapView({
  lat,
  lng,
  accuracy,
  points,
}: {
  lat: number;
  lng: number;
  accuracy: number;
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
      map.fitBounds(
        points.map((p) => [p.lat, p.lng] as L.LatLngTuple),
        { padding: [24, 24], maxZoom: 16 },
      );
      for (const p of points)
        L.circleMarker([p.lat, p.lng], {
          radius: 9,
          color: "white",
          fillColor: "#f4a700",
          fillOpacity: 1,
        })
          .addTo(map)
          .bindPopup(
            dayjs(p.time).format("YYYY-MM-DD HH:mm") +
              " · " +
              p.from +
              " → " +
              p.to +
              " 张",
          );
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
  }, [lat, lng, accuracy, points]);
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
