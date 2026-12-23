// Only the offline reader is cached. Authenticated pages always use the network.
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open("mm-reader-v1").then((cache) => cache.add("./offline.html")),
  ),
);
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate" && event.request.method === "GET")
    event.respondWith(
      fetch(event.request).catch(() => caches.match("./offline.html")),
    );
});
