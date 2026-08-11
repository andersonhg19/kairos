/* ============================================================
   SERVICE WORKER — Kairós funciona sin internet.

   Estrategia: caché primero. La app entera son ocho archivos y
   no cambian entre versiones, así que ir a la red a preguntar
   solo añade espera.

   Si cambias archivos, sube VERSION **y** VERSION_APP en
   assets/js/config.js. Tienen que decir lo mismo o los
   dispositivos se quedan con la copia vieja: lo comprueba
   `validar-datos.js` y otra vez el workflow antes de publicar.

   La lista de ARCHIVOS la regenera `npm run sw`. No editarla a
   mano: se desincroniza y la prueba lo caza.
   ============================================================ */

var VERSION = "kairos-v2";

var ARCHIVOS = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "assets/css/estilos.css",
  "assets/js/almacenamiento.js",
  "assets/js/app.js",
  "assets/js/avisos.js",
  "assets/js/config.js",
  "assets/js/motor.js",
  "assets/js/tareas.js",
  "assets/js/voz.js",
  "assets/iconos/icono-180.png",
  "assets/iconos/icono-192.png",
  "assets/iconos/icono-512-maskable.png",
  "assets/iconos/icono-512.png"
];

self.addEventListener("install", function (ev) {
  ev.waitUntil(
    caches.open(VERSION).then(function (cache) {
      /* `addAll` falla entero si un solo archivo falla, y entonces la app
         se queda sin caché sin decir nada. Se añaden uno a uno. */
      return Promise.all(ARCHIVOS.map(function (url) {
        return cache.add(url).catch(function () { return null; });
      }));
    })
  );
});

self.addEventListener("activate", function (ev) {
  ev.waitUntil(
    caches.keys().then(function (claves) {
      return Promise.all(claves.filter(function (k) { return k !== VERSION; })
                               .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* No hay `skipWaiting` en la instalación a propósito: cambiar el service
   worker debajo de un pomodoro en marcha recarga la página. La app avisa
   («Hay una versión nueva») y solo salta cuando la persona lo pide. */
self.addEventListener("message", function (ev) {
  if (ev.data === "saltar") self.skipWaiting();
});

self.addEventListener("fetch", function (ev) {
  if (ev.request.method !== "GET") return;
  var url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;

  ev.respondWith(
    caches.match(ev.request).then(function (guardado) {
      if (guardado) return guardado;
      return fetch(ev.request).then(function (respuesta) {
        if (respuesta && respuesta.status === 200 && respuesta.type === "basic") {
          var copia = respuesta.clone();
          caches.open(VERSION).then(function (c) { c.put(ev.request, copia); });
        }
        return respuesta;
      }).catch(function () {
        /* Sin red y sin copia: si pedían una página, se sirve la app. */
        return caches.match("index.html");
      });
    })
  );
});
