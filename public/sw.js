// Keeps one page per restaurant on this device: the screen for taking orders
// without internet. Everything else always comes from the network.
const cacheName = (slug) => `offline-orders:${slug}`;
const pageOf = (slug) => `/${slug}/staff/offline`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function save(slug) {
  const page = pageOf(slug);
  const response = await fetch(page, { credentials: "same-origin", cache: "no-store" });
  // Logged out, or not allowed to take orders any more.
  if (response.redirected) return void (await caches.delete(cacheName(slug)));
  if (!response.ok) return;
  const html = await response.clone().text();
  const files = new Set((html.match(/static\/[\w\-./~%()[\]]+?\.(?:js|css|woff2)/g) ?? []).map((path) => `/_next/${path}`));
  const cache = await caches.open(cacheName(slug));
  const have = new Set((await cache.keys()).map((request) => new URL(request.url).pathname));
  await Promise.all([...files].filter((file) => !have.has(file)).map((file) => cache.add(file)));
  // The page comes last: an older page with all of its files is better than a new one without.
  await cache.put(page, response);
  await Promise.all([...have].filter((path) => path !== page && !files.has(path)).map((path) => cache.delete(path)));
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "save" && /^[a-z0-9-]+$/.test(event.data.tenantSlug)) event.waitUntil(save(event.data.tenantSlug).catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/static/")) {
    // These names change with their contents, so a kept one is never out of date.
    event.respondWith(caches.match(url.pathname).then((kept) => kept ?? fetch(request)));
    return;
  }
  const slug = /^\/([a-z0-9-]+)\/staff(?:\/|$)/.exec(url.pathname)?.[1];
  if (request.mode !== "navigate" || !slug) return;
  event.respondWith(
    fetch(request).catch(async (error) => {
      const kept = await caches.match(pageOf(slug));
      if (!kept) throw error;
      return url.pathname === pageOf(slug) ? kept : Response.redirect(pageOf(slug), 302);
    }),
  );
});
