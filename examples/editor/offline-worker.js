// The production build provides the exact relative URLs and content digests.
const { files, version } = self.editorBuild;
const scope = self.registration.scope;
const prefix = "fourjs-editor:" + encodeURIComponent(scope) + ":";
const current = prefix + version;
const assets = new Map(
  files.map(([path, integrity]) => [new URL(path, scope).href, integrity]),
);

self.addEventListener("install", (event) => {
  event.waitUntil(install());
});

/** Require every asset of a single complete build before accepting an update. */
async function install() {
  const requests = Array.from(
    assets,
    ([url, integrity]) =>
      new Request(url, {
        cache: "reload",
        credentials: "omit",
        redirect: "error",
        integrity,
      }),
  );
  const existed = await caches.has(current);
  const cache = await caches.open(current);
  try {
    // Cache.addAll commits a single batch. Integrity also catches a successful
    // HTML fallback for a missing asset or an incomplete deployment.
    await cache.addAll(requests);
  } catch (error) {
    if (!existed) await caches.delete(current);
    throw error;
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(activate());
});

/** The browser activates a waiting version after prior clients have closed. */
async function activate() {
  for (const key of await caches.keys())
    if (
      key !== current &&
      key.startsWith(prefix) &&
      /^[0-9a-f]{64}$/.test(key.slice(prefix.length))
    )
      await caches.delete(key);
  await self.clients.claim();
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (
    request.method !== "GET" ||
    request.headers.has("range") ||
    request.headers.has("authorization")
  )
    return;
  const url = new URL(request.url);
  if (request.mode === "navigate") {
    url.search = "";
    if (url.href === scope) url.pathname += "index.html";
  }
  if (!assets.has(url.href)) return;
  // Only match the immutable build allowlist. No runtime cache writes for
  // projects, imported resources or neighboring apps on the same origin.
  event.respondWith(
    caches
      .match(url.href, { cacheName: current })
      .then((hit) => hit ?? fetch(request)),
  );
});
