/* Service Worker mit Passwortschutz (V18d): Alle Seiten- und Datendateien liegen verschlüsselt (AES-256-GCM) unter enc/.
 * Der Schlüssel liegt nach der Anmeldung nur im Gerät (IndexedDB, nicht auslesbar). Dieser Worker entschlüsselt on the fly
 * und liefert die Dateien unter ihren normalen Adressen aus; ohne Schlüssel gibt es nur die Passwortmaske. */
var VERSION = "brandenburg-23-c2";
var DATEN = "brandenburg-daten";
var OEFFENTLICH = ["index.html", "sw.js", "key.json", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-512-maskable.png", "geteilte-bohrungen.json"];
var DATEIEN = ["index.html", "style.css", "ios.css", "maggie.css", "texte-land.js", "profil.js", "eigene.js", "bericht.js", "html2canvas.min.js", "lib/leaflet.js", "lib/leaflet.css", "lib/images/layers.png", "lib/images/layers-2x.png", "lib/images/marker-icon.png", "lib/images/marker-icon-2x.png", "lib/images/marker-shadow.png"];
var DATEN_DATEIEN = ["data/messstellen.js?v=2", "data/kreise.js?v=23", "data/oberhavel/daten.js?v=21", "data/ostprignitz-ruppin/daten.js?v=21", "data/berlin-rand/daten.js?v=21"];
var TYPEN = { js: "text/javascript", css: "text/css", html: "text/html", json: "application/json", geojson: "application/json", png: "image/png", svg: "image/svg+xml", webmanifest: "application/manifest+json" };
var BASIS = self.registration.scope;

function dbKey() {
  return new Promise(function (res) {
    var q = indexedDB.open("wr-gate", 1);
    q.onupgradeneeded = function () { q.result.createObjectStore("k"); };
    q.onerror = function () { res(null); };
    q.onsuccess = function () {
      try { var g = q.result.transaction("k").objectStore("k").get("master"); g.onsuccess = function () { var v = g.result || null; q.result.close(); res(v); }; g.onerror = function () { q.result.close(); res(null); }; } catch (e) { res(null); }
    };
  });
}
function keyWeg() {
  return new Promise(function (res) {
    var q = indexedDB.open("wr-gate", 1);
    q.onupgradeneeded = function () { q.result.createObjectStore("k"); };
    q.onerror = function () { res(); };
    q.onsuccess = function () { try { var t = q.result.transaction("k", "readwrite"); t.objectStore("k").clear(); t.oncomplete = t.onerror = function () { q.result.close(); res(); }; } catch (e) { res(); } };
  }).then(function () { return caches.delete(VERSION); }).then(function () { return caches.delete(DATEN); });
}
function pfad(url) { var u = String(url).split("#")[0].split("?")[0]; return u.indexOf(BASIS) === 0 ? u.slice(BASIS.length) : null; }
function typ(p) { var m = /\.([a-z0-9]+)$/i.exec(p); return TYPEN[(m ? m[1] : "").toLowerCase()] || "application/octet-stream"; }
function entschluesseln(p, key, cacheMode) {
  var ep = (p === "" || p === "index.html") ? "app.html" : p;
  return fetch(BASIS + "enc/" + ep + ".enc", { cache: cacheMode || "default" }).then(function (r) {
    if (!r.ok) throw new Error("enc " + r.status);
    return r.arrayBuffer();
  }).then(function (b) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(b, 0, 12) }, key, new Uint8Array(b, 12));
  }).then(function (plain) {
    return new Response(plain, { status: 200, headers: { "Content-Type": typ(ep) + (/^text|json/.test(typ(ep)) ? "; charset=utf-8" : "") } });
  });
}
function nein() { return new Response("Passwort nötig", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } }); }
function legeAb(name, url, resp) { var cp = resp.clone(); return caches.open(name).then(function (c) { return c.put(url, cp); }); }

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(["index.html", "manifest.webmanifest", "icon-180.png"].map(function (u) { return new Request(u, { cache: "reload" }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf("brandenburg-") === 0 && k !== VERSION && k !== DATEN; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
// Nach der Anmeldung: Seitendateien und Hauptdaten gleich im Gerät ablegen (Offline-Betrieb)
self.addEventListener("message", function (e) {
  if (!e.data || e.data.t !== "warm") return;
  e.waitUntil(dbKey().then(function (key) {
    if (!key) return;
    var job = function (u, name) { var p = pfad(BASIS + u); return entschluesseln(p, key).then(function (r) { return legeAb(name, BASIS + (name === DATEN ? u : p), r); }).catch(function () {}); };
    return Promise.all(DATEIEN.filter(function (u) { return u !== "index.html"; }).map(function (u) { return job(u, VERSION); }).concat(DATEN_DATEIEN.map(function (u) { return job(u, DATEN); })));
  }));
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET" || req.url.indexOf("api.github.com") >= 0) return;
  var p = pfad(req.url);
  if (p === null) return;                       // fremde Adressen (Kartenkacheln …) nicht anfassen
  if (p.indexOf("enc/") === 0 || OEFFENTLICH.indexOf(p) >= 0 && p !== "index.html") return;
  var istSeite = p === "" || p === "index.html";
  e.respondWith(dbKey().then(function (key) {
    if (istSeite) {
      if (!key) return fetch(BASIS + "index.html", { cache: "no-cache" }).then(function (r) { if (r.ok) legeAb(VERSION, BASIS + "index.html", r); return r; }).catch(function () { return caches.match(BASIS + "index.html"); });
      // Angemeldet: App aus dem Netz (höchstens 3 s), sonst gespeicherte Fassung.
      // Passt der gespeicherte Schlüssel nicht mehr (neues Passwort/neuer Schlüssel), wird abgemeldet und die Passwortmaske gezeigt.
      var maske = function () { return fetch(BASIS + "index.html", { cache: "no-cache" }).catch(function () { return caches.match(BASIS + "index.html"); }); };
      var net = entschluesseln("app.html", key, "no-cache").then(function (r) { legeAb(VERSION, BASIS + "app.html", r); return r; });
      var spaet = new Promise(function (res) { setTimeout(function () { caches.match(BASIS + "app.html").then(function (h) { if (h) res(h); }); }, 3000); });
      return Promise.race([net, spaet]).catch(function (err) {
        if (err && err.name === "OperationError") return keyWeg().then(maske);
        return caches.match(BASIS + "app.html").then(function (h) { return h || maske(); });
      });
    }
    if (!key) return nein();
    var istDaten = p.indexOf("data/") === 0;
    var cacheName = istDaten ? DATEN : VERSION;
    var cacheUrl = istDaten ? req.url : req.url.split("?")[0];
    var holen = function () { return entschluesseln(p, key).then(function (r) { legeAb(cacheName, cacheUrl, r); return r; }); };
    if (istDaten) return caches.match(req.url).then(function (h) { return h || holen(); });
    // Code: Netz zuerst (höchstens 3 s), sonst gespeichert
    var net2 = entschluesseln(p, key, "no-cache").then(function (r) { legeAb(cacheName, cacheUrl, r); return r; });
    var spaet2 = new Promise(function (res) { setTimeout(function () { caches.match(cacheUrl, { ignoreSearch: true }).then(function (h) { if (h) res(h); }); }, 3000); });
    return Promise.race([net2, spaet2]).catch(function () { return caches.match(cacheUrl, { ignoreSearch: true }).then(function (h) { return h || nein(); }); });
  }));
});
