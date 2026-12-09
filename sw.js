// Smart Digital Library — no service worker in this build.
//
// An older build registered a service worker (sw.js) that cached the old
// shell (index.html, style.css, app.js). This build ships without one, so
// this replacement script exists only to clean up that old registration:
// when the browser fetches the updated sw.js it installs this version,
// which deletes the old caches and unregisters itself. The next navigation
// after that loads the site fresh from the network.
// No new service worker is registered by any page in this build.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      await self.registration.unregister();
    })()
  );
});
