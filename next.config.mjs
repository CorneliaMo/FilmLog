export default {
  output: "standalone",
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
      },
    ];
  },
  transpilePackages: ["antd-mobile"],
  devIndicators: false,
  serverExternalPackages: ["better-sqlite3"],
};
