import L from "leaflet";
import { useRef, useEffect } from "react";
export default function MapView({
  lat,
  lng,
  accuracy,
}: {
  lat: number;
  lng: number;
  accuracy: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const map = L.map(ref.current!).setView([lat, lng], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      maxZoom: 19,
    }).addTo(map);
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
    return () => {
      map.remove();
    };
  }, [lat, lng, accuracy]);
  return <div ref={ref} style={{ height: "42dvh", borderRadius: 12 }} />;
}
