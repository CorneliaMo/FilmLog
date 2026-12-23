// Generated with the exact chunk list of this build. Leave the old worker
// active until all its windows close, including during a failed upgrade.
self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const page = await fetch("/", { cache: "reload" });
      if (
        !page.ok ||
        page.redirected ||
        !(await page.clone().text()).includes("FilmLog")
      )
        throw Error("Unexpected shell");
      await cache.put("/", page);
      await cache.addAll(
        URLS.slice(1).map((url) => new Request(url, { cache: "reload" })),
      );
    })(),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("filmlog-shell-") && key !== CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const req = event.request,
    url = new URL(req.url);
  if (
    req.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    req.headers.has("RSC")
  )
    return;
  const nav =
    req.mode === "navigate" &&
    /^\/(?:models|history|rolls\/(?:new|\d+(?:\/edit)?))?\/?$/.test(
      url.pathname,
    );
  if (!nav && !URLS.includes(url.pathname)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(nav ? "/" : url.pathname, {
        ignoreVary: true,
      });
      return hit || fetch(req);
    })(),
  );
});
