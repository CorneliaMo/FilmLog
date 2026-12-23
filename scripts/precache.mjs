import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const version = readFileSync(".next/BUILD_ID", "utf8").trim();
const chunks = readdirSync(".next/static", { recursive: true })
  .filter((x) => /\.(css|js|woff2?)$/.test(x))
  .map((x) => "/_next/static/" + x.replaceAll("\\", "/"));
const urls = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/apple-icon.png",
  "/icon-64.png",
  "/icon-192.png",
  "/icon-512.png",
  ...chunks,
];
writeFileSync(
  "public/sw.js",
  "const CACHE=" +
    JSON.stringify("filmlog-shell-" + version) +
    ", URLS=" +
    JSON.stringify(urls) +
    ";\n" +
    readFileSync("scripts/worker.js", "utf8"),
);
