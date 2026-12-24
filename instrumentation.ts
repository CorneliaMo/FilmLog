export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.FILMLOG_WEBDAV_URL &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    const { run } = await import("./lib/dav");
    const tick = () =>
      void run().catch(() => console.error("FilmLog scheduled backup failed"));
    setInterval(tick, 60000).unref();
    tick();
  }
}
