const CACHE_PREFIX = "ds-mobile-runtime-";
const CACHE_NAME = CACHE_PREFIX + "development";
const BUILD_ASSETS = /* build assets */ [];
const CORE_ASSETS = ["/", "/index.html", "/manifest.json", "/jai-ambey-logo.png", "/jai-ambey-portrait.webp", ...BUILD_ASSETS];
const EMBEDDED_ASSETS = self.location.hostname === "tauri.localhost";

// Step 3.5 — Offline-First Data Sync ("Download Area"). Product photos live
// on Supabase Storage (cross-origin to this app), so the old fetch handler
// below — which only ever cached same-origin requests — silently left every
// photo un-cacheable. That meant "offline mode" showed the product list
// (from repository.ts's local cache) but every photo was a broken image.
// This dedicated cache, plus the message API at the bottom, fixes that.
const PHOTO_CACHE_NAME = "ds-mobile-photos-v1";
// Matches any Supabase Storage public object URL regardless of project
// domain or bucket name, e.g. https://<project>.supabase.co/storage/v1/object/public/product-photos/...
const STORAGE_OBJECT_PATH = "/storage/v1/object/public/";

self.addEventListener("install", (event) => {
  if (EMBEDDED_ASSETS) return;
  // Seed the whole release, including the first page's already-loaded scripts.
  // A failed installation leaves the previous offline release in service.
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    cache.addAll(CORE_ASSETS.map(path => new Request(new URL(path, self.location.origin), {cache:"reload"})))
  ));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

function isPhotoRequest(url) {
  return (
    url.pathname.includes(STORAGE_OBJECT_PATH) ||
    url.pathname.includes("/product/") ||
    url.pathname.includes("/r2-storage") ||
    url.hostname.includes("r2.cloudflarestorage.com") ||
    url.hostname.includes("workers.dev") ||
    url.pathname.match(/\.(jpg|jpeg|png|webp|gif|svg)$/i) !== null
  );
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  // Cross-origin: only handle Supabase Storage photo URLs, cache-first
  // (photoStorage.ts always writes a new, timestamped path per upload, so
  // a cached object never goes stale — safe to serve without revalidating).
  if (url.origin !== self.location.origin) {
    if (!isPhotoRequest(url) || event.request.headers.has("authorization") || event.request.credentials === "include") return;
    event.respondWith((async () => {
      const cache = await caches.open(PHOTO_CACHE_NAME);
      const cached = await cache.match(event.request);
      if (cached) return cached;
      try {
        const response = await fetch(event.request);
        if (response.ok) {
          await cache.put(event.request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        return Response.error();
      }
    })());
    return;
  }

  // Packaged Tauri shells own their local assets.
  if (EMBEDDED_ASSETS) return;
  const navigation = event.request.mode === "navigate" && !url.pathname.startsWith("/api/");
  const asset = CORE_ASSETS.includes(url.pathname) || url.pathname.startsWith("/assets/");
  if (!navigation && !asset) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    if (navigation) {
      const shell = await cache.match("/index.html");
      if (shell) return shell;
    }
    try {
      // Keep each installed shell paired with its own compiled assets.
      const response = await fetch(event.request);
      if (!response.ok) return response;
      if (asset) await cache.put(event.request, response.clone()).catch(() => {});
      return response;
    } catch {
      return Response.error();
    }
  })());
});

// ---- "Download Area" message API -----------------------------------------
// The DownloadAreaView screen talks to this worker directly (rather than
// just relying on passive caching-on-view) so staff get an explicit,
// reliable "download everything now" button with real progress, instead of
// hoping every photo happened to be viewed once while online.
self.addEventListener("message", (event) => {
  const { type, requestId } = event.data || {};
  const reply = (payload) => event.source && event.source.postMessage({ requestId, ...payload });

  if (type === "PRECACHE_PHOTOS") {
    const urls = Array.isArray(event.data.urls) ? event.data.urls : [];
    event.waitUntil((async () => {
      const cache = await caches.open(PHOTO_CACHE_NAME);
      let done = 0, failed = 0;
      for (const rawUrl of urls) {
        try {
          const existing = await cache.match(rawUrl);
          if (!existing) {
            const response = await fetch(rawUrl, { mode: "cors" });
            if (response.ok) await cache.put(rawUrl, response);
            else failed++;
          }
        } catch {
          failed++;
        }
        done++;
        reply({ type: "PRECACHE_PROGRESS", done, failed, total: urls.length });
      }
      reply({ type: "PRECACHE_DONE", done, failed, total: urls.length });
    })());
    return;
  }

  if (type === "CACHE_STATUS") {
    event.waitUntil((async () => {
      const cache = await caches.open(PHOTO_CACHE_NAME);
      const keys = await cache.keys();
      reply({ type: "CACHE_STATUS_RESULT", photosCached: keys.length });
    })());
    return;
  }

  if (type === "CLEAR_PHOTO_CACHE") {
    event.waitUntil((async () => {
      await caches.delete(PHOTO_CACHE_NAME);
      reply({ type: "CLEAR_PHOTO_CACHE_DONE" });
    })());
  }
});
