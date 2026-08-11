/* ============================================================
   AVISOS — sonido, voz, vibración, notificación y pantalla

   El problema real: cuando suena el pomodoro casi nunca estás
   mirando la pestaña. Ese es el objetivo del método —olvidarte
   del reloj— y por eso el aviso es lo más importante de la app.

   La primera versión pitaba 0,62 segundos. Sonaba, pero nadie
   concentrado se entera de 0,62 segundos. Ahora:

   · La alarma SE REPITE (1 a 10 veces, ajustable) con su volumen.
   · Además HABLA. Si el sonido no llegó, la voz dice qué pasó.
   · VIBRA, y NOTIFICA si estás en otra pestaña.
   · Se calla sola al terminar, o en cuanto tocas la pantalla.

   Sobre el permiso del navegador
   ------------------------------
   No se deja sonar a una página con la que nadie ha interactuado.
   No se pelea con esa regla: el AudioContext se crea en el primer
   toque (`desbloquear`, que llama el botón «Empezar»). A partir de
   ahí suena aunque la pestaña esté de fondo.

   Sobre el tic-tac
   ----------------
   Opcional y apagado de fábrica, pero es parte del invento: el
   temporizador de cocina de Cirillo hacía tic-tac. Se programa
   contra el RELOJ DEL AUDIO, no con setInterval: un setInterval
   en una pestaña de fondo se ralentiza y el tic-tac cojearía.
   ============================================================ */

window.Avisos = (function () {
  "use strict";

  var audio = null;
  var salida = null;       /* compresor: todo pasa por aquí antes del altavoz */
  var sonando = [];        /* osciladores en marcha, para poder callarlos */
  var relojTic = null;     /* intervalo del programador de tic-tac */
  var proximoTic = 0;      /* momento del próximo tic, en tiempo de audio */
  var cuentaTic = 0;
  var bloqueo = null;      /* Wake Lock */
  var quiereBloqueo = false;

  var ADELANTO = 0.5;      /* cuánto se programa por delante, en segundos */

  /* ---------------- motor de sonido ---------------- */

  /* Todo sale por un COMPRESOR y no directo al altavoz.

     Una senoidal de un oscilador ya viene al máximo: subirla no es
     posible, solo se puede atenuar. Y cuando la campana suma cuatro
     notas a la vez, sin compresor hay que bajarlas todas para que no
     saturen, y el aviso acaba sonando flojo —que es lo que pasaba.
     El compresor recorta los picos y levanta lo bajo, así que se puede
     programar cada nota casi a tope sin distorsionar. */
  function crearSalida() {
    try {
      var c = audio.createDynamicsCompressor();
      c.threshold.value = -20;
      c.knee.value = 12;
      c.ratio.value = 8;
      c.attack.value = 0.003;
      c.release.value = 0.15;
      c.connect(audio.destination);
      return c;
    } catch (err) { return audio.destination; }
  }

  function desbloquear() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      if (!audio) { audio = new AC(); salida = crearSalida(); }
      if (audio.state === "suspended") audio.resume();
      return true;
    } catch (err) { return false; }
  }

  function volumen() {
    var p = Guardado.prefs();
    return p.sonido ? Math.max(0, Math.min(1, p.volumen / 100)) : 0;
  }

  /* Programa un golpe. `cuando` va en el reloj del AudioContext. */
  function golpe(g, cuando, escala) {
    /* 0,9 y no 0,5: con el compresor detrás se puede llegar casi al tope
       sin saturar, y de ahí sale la diferencia entre «suena» y «se oye». */
    var pico = Math.max(0.0002, Math.min(1, (g.g || 1) * escala * 0.9));
    var o = audio.createOscillator();
    var ganancia = audio.createGain();
    var t0 = cuando + (g.t || 0);
    o.type = g.onda || "sine";
    o.frequency.value = g.f;
    /* Rampas exponenciales y nunca un corte seco: un corte suena a
       chasquido en los altavoces del celular. */
    ganancia.gain.setValueAtTime(0.0001, t0);
    ganancia.gain.exponentialRampToValueAtTime(pico, t0 + 0.008);
    ganancia.gain.exponentialRampToValueAtTime(0.0001, t0 + g.d);
    o.connect(ganancia); ganancia.connect(salida || audio.destination);
    o.start(t0);
    o.stop(t0 + g.d + 0.02);
    sonando.push(o);
    o.onended = function () {
      var i = sonando.indexOf(o);
      if (i >= 0) sonando.splice(i, 1);
    };
  }

  function sonidoActual() {
    var clave = Guardado.prefs().sonidoClave;
    return window.SONIDOS.filter(function (s) { return s.clave === clave; })[0] ||
           window.SONIDOS[0];
  }

  /* Una señal corta: arranque, cuenta atrás, tic. */
  function senal(cual) {
    var lista = window.SENALES[cual];
    if (!lista) return;
    var v = volumen();
    if (!v) return;
    if (!audio && !desbloquear()) return;
    try {
      if (audio.state === "suspended") audio.resume();
      var ahora = audio.currentTime + 0.01;
      lista.forEach(function (g) { golpe(g, ahora, v); });
    } catch (err) { /* sin audio quedan la voz, la vibración y el aviso */ }
  }

  /* LA ALARMA: el sonido elegido, repetido las veces configuradas.
     Se programa entero de una vez contra el reloj del audio, así que
     ni la pestaña de fondo ni un navegador ocupado lo descuadran.
     Devuelve cuántos segundos va a durar. */
  function alarma(veces) {
    if (!audio && !desbloquear()) return 0;
    try {
      if (audio.state === "suspended") audio.resume();
      return programarAlarma(audio.currentTime + 0.02, veces);
    } catch (err) { return 0; }
  }

  function programarAlarma(base, veces) {
    var v = volumen();
    if (!v) return 0;
    var s = sonidoActual();
    var n = Math.max(1, Math.min(10, veces || Guardado.prefs().repeticiones));
    for (var i = 0; i < n; i++) {
      var cuando = base + i * (s.dur + 0.25);
      s.golpes.forEach(function (g) { golpe(g, cuando, v); });
    }
    return n * (s.dur + 0.25);
  }

  /* La secuencia COMPLETA, tal cual la vas a oír al final de una fase:
     la cuenta atrás y detrás la alarma. Es lo que suena al «Probar», y
     por eso probar sirve de algo: si te convence esto, te vas a enterar.
     Devuelve los segundos que dura. */
  function probar() {
    if (!desbloquear()) return 0;
    var segundos = Guardado.prefs().cuentaAtrasSeg;
    var v = volumen();
    var base = audio.currentTime + 0.05;
    try {
      if (audio.state === "suspended") audio.resume();
      for (var i = segundos; i >= 1; i--) {
        var lista = window.SENALES[i === 1 ? "cuentaAtrasFinal" : "cuentaAtras"];
        var cuando = base + (segundos - i);
        if (v) lista.forEach(function (g) { golpe(g, cuando, v); });
      }
      /* La alarma entra justo donde entraría de verdad: al llegar a cero. */
      return programarAlarma(base + segundos) + segundos;
    } catch (err) { return 0; }
  }

  /* Callar TODO lo que esté sonando. Es lo que hace tocar la pantalla. */
  function silenciar() {
    sonando.slice().forEach(function (o) {
      try { o.stop(); } catch (err) {}
    });
    sonando.length = 0;
    Voz.callar();
  }

  function haySonido() { return sonando.length > 0; }

  /* ---------------- tic-tac ---------------- */

  /* Programador con adelanto: cada 200 ms se miran los tics que caen en
     el próximo medio segundo y se programan con hora exacta de audio.
     Es la forma estándar de que un metrónomo web no cojee. */
  function programarTics() {
    if (!audio) return;
    while (proximoTic < audio.currentTime + ADELANTO) {
      var lista = window.SENALES[cuentaTic % 2 ? "tac" : "tic"];
      var v = volumen();
      if (v) lista.forEach(function (g) { golpe(g, proximoTic, v); });
      proximoTic += 1;
      cuentaTic++;
    }
  }

  function arrancarTicTac() {
    if (!Guardado.prefs().tictac) return;
    if (relojTic) return;
    if (!audio && !desbloquear()) return;
    proximoTic = audio.currentTime + 0.2;
    cuentaTic = 0;
    programarTics();
    relojTic = setInterval(programarTics, 200);
  }

  function pararTicTac() {
    if (!relojTic) return;
    clearInterval(relojTic);
    relojTic = null;
  }

  /* ---------------- vibración ---------------- */

  var PATRONES = {
    finEnfoque:  [220, 90, 220, 90, 220, 90, 400],
    finDescanso: [400, 120, 400],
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

  /* Un solo punto de entrada para «avisa de esto», por los cuatro
     canales a la vez. Ninguna pantalla tiene que acordarse de llamarlos
     por separado, y si el navegador bloquea uno quedan los otros. */
  function anunciar(cual, titulo, cuerpo, frase) {
    silenciar();
    if (cual === "finEnfoque" || cual === "finDescanso") alarma();
    else senal(cual);
    vibrar(cual);
    if (frase) Voz.decir(frase);
    if (document.visibilityState !== "visible" && titulo) notificar(titulo, cuerpo);
  }

  /* Escuchar en toda la página: cualquier toque calla la alarma. Se usa
     `pointerdown` y `keydown` en captura para que también valga cuando
     el toque cae sobre un botón. */
  ["pointerdown", "keydown"].forEach(function (ev) {
    document.addEventListener(ev, function () {
      if (haySonido()) silenciar();
    }, true);
  });

  return {
    desbloquear: desbloquear,
    alarma: alarma,
    probar: probar,
    senal: senal,
    silenciar: silenciar,
    haySonido: haySonido,
    arrancarTicTac: arrancarTicTac,
    pararTicTac: pararTicTac,
    vibrar: vibrar,
    anunciar: anunciar,
    notificar: notificar,
    pedirPermiso: pedirPermiso,
    permisoNotificaciones: permisoNotificaciones,
    pedirBloqueo: pedirBloqueo,
    soltarBloqueo: soltarBloqueo
  };
})();
