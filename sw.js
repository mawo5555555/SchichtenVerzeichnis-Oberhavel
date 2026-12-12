/* Service Worker: legt beim ersten Aufruf alle Dateien der Seite im Speicher des Geräts ab, danach läuft sie ohne Internet.
 * Zum Aktualisieren der Daten die Versionsnummer VERSION erhöhen. */
var VERSION = "brandenburg-18c";
var DATEN = "brandenburg-daten";   // große Datendateien: überleben Versionswechsel, Versionsmarke ?v= in der URL entscheidet
var DATEIEN = [
  "./", "index.html", "style.css", "ios.css", "maggie.css", "profil.js", "eigene.js", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-512-maskable.png",
  "lib/leaflet.js", "lib/leaflet.css", "lib/images/layers.png", "lib/images/layers-2x.png",
  "lib/images/marker-icon.png", "lib/images/marker-icon-2x.png", "lib/images/marker-shadow.png",
];
var DATEN_DATEIEN = ["data/messstellen.js?v=2", "data/kreise.js?v=20", "data/oberhavel/daten.js?v=20", "data/ostprignitz-ruppin/daten.js?v=20", "data/berlin-rand/daten.js?v=20"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(DATEIEN.map(function (u) { return new Request(u, { cache: "reload" }); })); }).then(function () { return caches.open(DATEN); }).then(function (d) { return Promise.all(DATEN_DATEIEN.map(function (u) { return d.match(u).then(function (h) { return h || d.add(new Request(u, { cache: "reload" })); }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== DATEN; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || e.request.url.indexOf("api.github.com") >= 0) return;
  // Geteilte Bohrungen: zuerst aus dem Netz (aktuell), ohne Internet aus dem Speicher
  if (e.request.url.indexOf("geteilte-bohrungen.json") >= 0) {
    e.respondWith(fetch(e.request).then(function (r) {
      var copy = r.clone(); caches.open(VERSION).then(function (c) { c.put(e.request.url.split("?")[0], copy); });
      return r;
    }).catch(function () { return caches.match("geteilte-bohrungen.json", { ignoreSearch: true }); }));
    return;
  }
  // Seitendateien (html, js, css): zuerst aus dem Netz, damit neue Versionen sofort erscheinen; ohne Internet aus dem Speicher.
  // Große Datendateien (data/): zuerst aus dem Speicher, das spart Datenvolumen.
  var u = e.request.url;
  if (u.indexOf("/data/") < 0 && /(\.html|\.js|\.css|\.webmanifest|\/)(\?|$)/.test(u)) {
    // Netz zuerst, aber höchstens 3 Sekunden warten (schwaches Netz draußen), dann gespeicherte Version
    var net = fetch(e.request, { cache: "no-cache" }).then(function (r) {
      if (r && r.ok) { var copy = r.clone(); caches.open(VERSION).then(function (cc) { cc.put(e.request.url.split("?")[0], copy); }); }
      return r;
    });
    var late = new Promise(function (res) { setTimeout(function () { caches.match(e.request, { ignoreSearch: true }).then(function (h) { if (h) res(h); }); }, 3000); });
    e.respondWith(Promise.race([net, late]).catch(function () { return caches.match(e.request, { ignoreSearch: true }); }));
    return;
  }
  var istDaten = u.indexOf("/data/") >= 0;
  e.respondWith(caches.match(e.request, { ignoreSearch: !istDaten }).then(function (hit) { return hit || fetch(e.request).then(function (r) { if (r && r.ok) { var cp = r.clone(); caches.open(istDaten ? DATEN : VERSION).then(function (c) { c.put(istDaten ? e.request.url : e.request.url.split("?")[0], cp); }); } return r; }); }));
});
