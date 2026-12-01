const version = "keep-v10";
const files = [
  "./",
  "./index.html",
  "./css/style.css",
  "./js/theme.js",
  "./js/app.js",
  "./js/ui.js",
  "./js/vault.js",
  "./js/crypto.js",
  "./js/storage.js",
  "./js/data.js",
  "./js/importer.js",
  "./js/bio.js",
  "./js/icons.js",
  "./js/logos.js",
  "./js/glyphs.js",
  "./js/fx.js",
  "./js/sheet.js",
  "./manifest.webmanifest",
  "./icons/logo.png",
  "./icons/key.svg",
  "./icons/favicon-32.png",
  "./icons/favicon-64.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(version).then((c) => c.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== version).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function from_network(req) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), 4000);
    fetch(req, { cache: "no-cache" }).then((res) => {
      clearTimeout(timer);
      if (!res.ok) return reject(new Error("bad"));
      const copy = res.clone();
      const key = req.mode === "navigate" ? "./index.html" : req;
      caches.open(version).then((c) => c.put(key, copy));
      resolve(res);
    }, (e) => { clearTimeout(timer); reject(e); });
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  const key = req.mode === "navigate" ? "./index.html" : req;
  event.respondWith(
    from_network(req).catch(() => caches.match(key, { ignoreSearch: true }).then((hit) => hit || Response.error()))
  );
});
