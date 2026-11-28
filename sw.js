/* Offline-Teil: hält die Seite auf dem Handy vor, damit sie ohne Netz startet.

   Alle Teile der Seite gehören zu einer FASSUNG und werden zusammen geholt. Ausgeliefert
   wird nur aus dem Speicher dieser Fassung, nie ein neues Teil neben einem alten.
   WICHTIG: Bei jeder Änderung an einer Datei in diesem Ordner die FASSUNG hochzählen.
   Erst dann holt das Handy die neue Seite; app.js lädt danach einmal neu. */
const FASSUNG = "btb-3b2eb23905a0";
const DATEIEN = ["./", "index.html", "app.js", "bericht.js", "einstellungen.js", "pdf-lib.min.js", "vorlage.pdf",
  "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  // cache: "reload" umgeht den Zwischenspeicher des Browsers, sonst käme eine alte Datei in die neue Fassung
  e.waitUntil(caches.open(FASSUNG)
    .then(c => c.addAll(DATEIEN.map(d => new Request(d, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(namen => Promise.all(namen.filter(n => n !== FASSUNG).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const anfrage = e.request;
  if (anfrage.method !== "GET" || new URL(anfrage.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(FASSUNG).then(async speicher => {
    const gemerkt = await speicher.match(anfrage, { ignoreSearch: true });
    if (gemerkt) return gemerkt;
    try { return await fetch(anfrage); }
    catch (x) { return (anfrage.mode === "navigate" && await speicher.match("index.html")) || Response.error(); }
  }));
});
