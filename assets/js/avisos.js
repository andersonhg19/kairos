/* ============================================================
   AVISOS — sonido, vibración, notificación y pantalla encendida

   El problema real: cuando suena el pomodoro casi nunca estás
   mirando la pestaña. Por eso el aviso va por tres canales, y
   ninguno se da por supuesto: si el navegador bloquea uno,
   quedan los otros.

   Sonido
   ------
   Los navegadores no dejan sonar a una página con la que nadie
   ha interactuado. No se pelea con esa regla: se crea el
   AudioContext en el PRIMER toque del usuario (`desbloquear`),
   que en la práctica es el botón «Empezar». A partir de ahí
   suena aunque la pestaña esté de fondo.

   No hay archivos de sonido: el pitido se sintetiza. Un mp3 son
   30 KB que hay que cachear, servir y mantener; un oscilador son
   diez líneas y nunca falta.
   ============================================================ */

window.Avisos = (function () {
  "use strict";

  var audio = null;
  var bloqueo = null;      /* Wake Lock */
  var quiereBloqueo = false;

  /* ---------------- sonido ---------------- */

  function desbloquear() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!audio) audio = new AC();
      if (audio.state === "suspended") audio.resume();
      return true;
    } catch (err) { return false; }
  }

  function nota(frecuencia, retrasoS, duracionS, volumen) {
    var o = audio.createOscillator();
    var g = audio.createGain();
    var t0 = audio.currentTime + retrasoS;
    o.type = "sine";
    o.frequency.value = frecuencia;
    /* Rampas exponenciales y nunca un corte seco: un corte suena a
       chasquido en los altavoces del celular. */
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(volumen, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duracionS);
    o.connect(g); g.connect(audio.destination);
    o.start(t0);
    o.stop(t0 + duracionS + 0.02);
  }

  /* Cada fase suena distinto, y no solo «más agudo»: el final del
     pomodoro son tres notas subiendo (algo se logró) y el final del
     descanso dos bajando (se vuelve al trabajo). Se distinguen sin
     mirar la pantalla, que es de lo que se trata. */
  var TOQUES = {
    finEnfoque:  [[660, 0], [880, 0.18], [1174, 0.36]],
    finDescanso: [[880, 0], [587, 0.20]],
    arranque:    [[880, 0]],
    aviso:       [[440, 0]]
  };

  function sonar(cual) {
    if (!Guardado.prefs().sonido) return;
    if (!audio && !desbloquear()) return;
    try {
      if (audio.state === "suspended") audio.resume();
      (TOQUES[cual] || TOQUES.aviso).forEach(function (n) {
        nota(n[0], n[1], 0.26, 0.25);
      });
    } catch (err) { /* sin audio: quedan la vibración y la notificación */ }
  }

  /* ---------------- vibración ---------------- */

  var PATRONES = {
    finEnfoque:  [220, 90, 220, 90, 220],
    finDescanso: [400],
    arranque:    [90],
    aviso:       [120]
  };

  function vibrar(cual) {
    if (!Guardado.prefs().vibrar) return;
    if (!navigator.vibrate) return;
    try { navigator.vibrate(PATRONES[cual] || PATRONES.aviso); } catch (err) {}
  }

  /* ---------------- notificaciones ---------------- */

  function permisoNotificaciones() {
    if (typeof Notification === "undefined") return "no-soportado";
    return Notification.permission;
  }

  /* Solo se puede pedir desde un gesto del usuario; por eso vive detrás
     de un botón en Ajustes y no se pide al cargar la app. Pedirlo de
     golpe al entrar es la forma más rápida de que te digan que no. */
  function pedirPermiso() {
    if (typeof Notification === "undefined") return Promise.resolve("no-soportado");
    try {
      var r = Notification.requestPermission();
      return (r && typeof r.then === "function") ? r : Promise.resolve(Notification.permission);
    } catch (err) {
      return Promise.resolve(Notification.permission);
    }
  }

  function notificar(titulo, cuerpo) {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    try {
      var n = new Notification(titulo, {
        body: cuerpo,
        icon: "assets/iconos/icono-192.png",
        badge: "assets/iconos/icono-192.png",
        /* Misma etiqueta = la notificación nueva reemplaza a la anterior.
           Sin esto se acumulan diez avisos de pomodoros viejos. */
        tag: "kairos-fase",
        renotify: true
      });
      n.onclick = function () { try { window.focus(); n.close(); } catch (err) {} };
    } catch (err) { /* algunos navegadores exigen service worker: se ignora */ }
  }

  /* ---------------- pantalla encendida ---------------- */

  function pedirBloqueo() {
    quiereBloqueo = true;
    if (!Guardado.prefs().pantalla) return;
    if (!navigator.wakeLock || bloqueo) return;
    try {
      navigator.wakeLock.request("screen")
        .then(function (b) {
          bloqueo = b;
          b.addEventListener("release", function () { bloqueo = null; });
        })
        .catch(function () { /* el navegador no lo permite: se apagará */ });
    } catch (err) {}
  }

  function soltarBloqueo() {
    quiereBloqueo = false;
    if (!bloqueo) return;
    try { bloqueo.release(); } catch (err) {}
    bloqueo = null;
  }

  /* El Wake Lock se pierde solo al esconder la pestaña; hay que volver
     a pedirlo al regresar o la pantalla se apaga a mitad del pomodoro. */
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && quiereBloqueo) pedirBloqueo();
  });

  /* ---------------- fachada ---------------- */

  /* Un solo punto de entrada para «avisa de esto»: así ninguna pantalla
     tiene que acordarse de llamar a los tres canales por separado. */
  function anunciar(cual, titulo, cuerpo) {
    sonar(cual);
    vibrar(cual);
    if (document.visibilityState !== "visible" && titulo) notificar(titulo, cuerpo);
  }

  return {
    desbloquear: desbloquear,
    sonar: sonar,
    vibrar: vibrar,
    anunciar: anunciar,
    notificar: notificar,
    pedirPermiso: pedirPermiso,
    permisoNotificaciones: permisoNotificaciones,
    pedirBloqueo: pedirBloqueo,
    soltarBloqueo: soltarBloqueo
  };
})();
