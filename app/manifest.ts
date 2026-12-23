import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FilmLog 胶卷管理",
    short_name: "FilmLog",
    start_url: "/",
    display: "standalone",
    background_color: "#f6f6f5",
    theme_color: "#f6f6f5",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
