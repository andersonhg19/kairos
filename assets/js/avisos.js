/* ============================================================
   AVISOS — sonido, voz, vibración, notificación y pantalla

   Este archivo ha cambiado tres veces por el mismo motivo, y las
   tres lecciones están aquí porque son la razón de que exista
   la app: si el aviso no llega, el método no funciona.

   v1: la alarma duraba 0,62 s. Sonaba y nadie se enteraba.
   v2: la cuenta atrás eran chasquidos de 100 ms.
   v3: con vídeos de fondo seguía sin enterarse. Y ahí estaba
       el problema de verdad, que no era de volumen:

   ---------------------------------------------------------
   EL NAVEGADOR CONGELA LA PESTAÑA
   ---------------------------------------------------------
   Chrome limita los temporizadores de una pestaña oculta a uno
   por segundo, y **a uno por minuto si lleva más de 5 minutos
   sin mirarse**. O sea: durante un pomodoro entero en segundo
   plano, `setInterval` apenas late. La cuenta atrás no llegaba
   a sonar nunca y la alarma salía hasta un minuto tarde.

   La solución no es pelearse con el navegador: es no depender
   de él. El reloj del AudioContext corre en el hardware de
   audio, no en JavaScript, y `start(t)` programa una nota para
   un instante exacto. Así que **el aviso entero —cuenta atrás y
   alarma— se programa por adelantado, en cuanto arranca la
   fase**. Aunque JavaScript quede congelado veinticinco minutos,
   el sonido sale a su hora.

   Y para que la app se entere de que sonó sin depender tampoco
   de un temporizador, se programa un nodo mudo que termina en
   ese mismo instante: su evento `onended` es un evento de audio,
   no un `setTimeout`, y no lo alcanza la limitación.

   ---------------------------------------------------------
   QUÉ NO SE PUEDE HACER
   ---------------------------------------------------------
   Bajarle el volumen a un vídeo de otra pestaña. Ninguna API lo
   permite, y es a propósito. Lo que sí se puede es sonar en la
   banda que atraviesa: 2000–4000 Hz es donde el oído es más
   sensible y donde un aviso se separa de las voces y la música.
   De ahí el sonido «Sirena».
   ============================================================ */

window.Avisos = (function () {
  "use strict";

  var audio = null;
  var salida = null;       /* compresor: todo pasa por aquí antes del altavoz */

  /* Dos listas, y la diferencia importa: `inmediatos` es lo que suena
     ahora —tocar la pantalla lo calla— y `futuros` es el aviso ya
     programado para dentro de un rato, que NO debe callarse porque
     alguien toque la pantalla a mitad del pomodoro. */
  var inmediatos = [];
  var futuros = [];
  var finProgramado = 0;   /* instante de audio en que termina la fase */
  var alDisparar = null;

  var relojTic = null;
  var proximoTic = 0;
  var cuentaTic = 0;
  var bloqueo = null;
  var quiereBloqueo = false;

  var ADELANTO = 0.5;

  /* ---------------- motor de sonido ---------------- */

  /* Todo sale por un COMPRESOR y no directo al altavoz.

     Una senoidal de un oscilador ya viene al máximo: subirla no es
     posible, solo se puede atenuar. Y cuando un sonido suma cuatro
     notas a la vez, sin compresor hay que bajarlas todas para que no
     saturen, y el aviso acaba sonando flojo. El compresor recorta los
     picos y levanta lo bajo, así que se puede programar cada nota casi
     a tope sin distorsionar. */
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

  function ahoraAudio() { return audio ? audio.currentTime : 0; }

  function volumen() {
    var p = Guardado.prefs();
    return p.sonido ? Math.max(0, Math.min(1, p.volumen / 100)) : 0;
  }

  /* Programa un golpe en el reloj del audio y lo anota en `lista`.
     Si el golpe trae `f2`, la frecuencia barre de `f` a `f2`: eso es lo
     que convierte un pitido en una sirena, y una sirena atraviesa un
     vídeo de fondo como no lo hace una nota fija. */
  function golpe(g, cuando, escala, lista) {
    /* 0,9 y no 0,5: con el compresor detrás se puede llegar casi al tope
       sin saturar, y de ahí sale la diferencia entre «suena» y «se oye». */
    var pico = Math.max(0.0002, Math.min(1, (g.g || 1) * escala * 0.9));
    var o = audio.createOscillator();
    var ganancia = audio.createGain();
    var t0 = cuando + (g.t || 0);
    o.type = g.onda || "sine";
    o.frequency.setValueAtTime(g.f, t0);
    if (g.f2) o.frequency.linearRampToValueAtTime(g.f2, t0 + g.d);
    /* Rampas exponenciales y nunca un corte seco: un corte suena a
       chasquido en los altavoces del celular. */
    ganancia.gain.setValueAtTime(0.0001, t0);
    ganancia.gain.exponentialRampToValueAtTime(pico, t0 + 0.008);
    ganancia.gain.exponentialRampToValueAtTime(0.0001, t0 + g.d);
    o.connect(ganancia); ganancia.connect(salida || audio.destination);
    o.start(t0);
    o.stop(t0 + g.d + 0.02);
    var nodo = { o: o, ini: t0, fin: t0 + g.d + 0.02 };
    (lista || inmediatos).push(nodo);
    o.onended = function () { quitar(nodo, lista || inmediatos); };
    return nodo;
  }

  function quitar(nodo, lista) {
    var i = lista.indexOf(nodo);
    if (i >= 0) lista.splice(i, 1);
  }

  function parar(nodo) {
    try { nodo.o.stop(); } catch (err) {}
  }

  function sonidoActual() {
    var clave = Guardado.prefs().sonidoClave;
    return window.SONIDOS.filter(function (s) { return s.clave === clave; })[0] ||
           window.SONIDOS[0];
  }

  /* Cuántas veces suena la alarma. «Insistente» no es un número mayor:
     es sonar hasta que alguien la calle, con un tope para no torturar
     a nadie que se haya ido de casa. */
  function repeticionesDe() {
    var p = Guardado.prefs();
    var s = sonidoActual();
    if (!p.insistente) return Math.max(1, Math.min(10, p.repeticiones));
    return Math.max(p.repeticiones, Math.ceil(120 / (s.dur + 0.25)));
  }

  function programarAlarma(base, veces, lista) {
    var v = volumen();
    if (!v) return 0;
    var s = sonidoActual();
    var n = veces || repeticionesDe();
    for (var i = 0; i < n; i++) {
      var cuando = base + i * (s.dur + 0.25);
      /* eslint-disable no-loop-func */
      s.golpes.forEach(function (g) { golpe(g, cuando, v, lista); });
    }
    return n * (s.dur + 0.25);
  }

  function programarCuentaAtras(base, lista) {
    var v = volumen();
    if (!v) return;
    var segundos = Guardado.prefs().cuentaAtrasSeg;
    for (var i = segundos; i >= 1; i--) {
      var cuando = base - i;
      if (cuando <= ahoraAudio()) continue;
      var toque = window.SENALES[i === 1 ? "cuentaAtrasFinal" : "cuentaAtras"];
      /* eslint-disable no-loop-func */
      toque.forEach(function (g) { golpe(g, cuando, v, lista); });
    }
  }

  /* ---------------- el aviso programado por adelantado ---------------- */

  /* LA PIEZA CLAVE. Deja el aviso entero encolado en el hardware de
     audio para dentro de `segundos`. A partir de aquí puede congelarse
     JavaScript entero: el sonido sale igual. */
  function programarFinal(segundos, callback) {
    cancelarProgramado();
    if (!desbloquear()) return false;
    if (!(segundos > 0)) return false;

    var base = ahoraAudio() + segundos;
    finProgramado = base;
    alDisparar = callback || null;

    programarCuentaAtras(base, futuros);
    programarAlarma(base, null, futuros);

    /* Nodo mudo que termina exactamente al final de la fase. Su evento
       `onended` es la forma de enterarse a tiempo sin usar temporizadores,
       que es justo lo que el navegador limita. */
    try {
      /* Una fuente constante a cero, no un oscilador: no suena, no gasta
         y nadie la puede confundir con una nota. Solo está por su
         `onended`, que es el aviso puntual que los temporizadores del
         navegador ya no saben dar. */
      var g = audio.createGain();
      g.gain.value = 0;
      g.connect(salida || audio.destination);
      var o = audio.createConstantSource
        ? audio.createConstantSource()
        : audio.createOscillator();
      if (o.offset) o.offset.value = 0;
      o.connect(g);
      o.start(ahoraAudio());
      o.stop(base);
      o.onended = function () {
        var avisar = alDisparar;
        alDisparar = null;
        if (avisar) avisar();
      };
      futuros.push({ o: o, ini: ahoraAudio(), fin: base, mudo: true });
    } catch (err) { /* sin disparador quedan el latido normal y el sonido */ }

    return true;
  }

  /* ¿Esta nota está sonando en este instante? */
  function suena(n) {
    var t = ahoraAudio();
    return !n.mudo && n.ini <= t && n.fin > t;
  }

  /* Cancelar lo programado NUNCA corta una nota que ya empezó.

     Aquí estuvo el bug que obligaba a pausar para callar la alarma. Antes,
     las notas ya sonando podían seguir contadas como «futuras» o como
     «inmediatas» según quién llegara primero: el latido de JavaScript, que
     va a 250 ms —o a uno por minuto en segundo plano—, o el evento del
     reloj de audio. Con dos dueños posibles para la misma nota pasaban las
     dos cosas malas: `silenciar()` no la encontraba y tocar la pantalla no
     hacía nada, o al programar la fase siguiente se cortaba la alarma a
     medias. Ahora la regla no depende de quién gane la carrera:

       · lo que aún no ha empezado se anula,
       · lo que ya empezó sigue sonando y pasa a `inmediatos`,
         que es de donde `silenciar()` sí sabe sacarlo.                    */
  function cancelarProgramado() {
    var t = ahoraAudio();
    /* Si el final de la fase ya pasó, el aviso está sonando: se respeta
       ENTERO, repeticiones incluidas. Mirar nota a nota no basta —entre
       toque y toque hay silencio, y ahí lo habría cortado igual. */
    var avisoEnMarcha = finProgramado > 0 && t >= finProgramado - 0.05;
    var siguen = [];
    futuros.forEach(function (n) {
      if (n.mudo) { parar(n); return; }
      if (avisoEnMarcha && n.ini >= finProgramado - 0.01) { siguen.push(n); return; }
      if (n.ini > t) { parar(n); return; }
      siguen.push(n);
    });
    inmediatos = inmediatos.concat(siguen);
    futuros = [];
    finProgramado = 0;
    alDisparar = null;
  }

  /* ¿Está sonando ya el aviso de esta fase? Sirve para que quien procesa
     el fin de fase no dispare una segunda alarma encima de la programada. */
  function alarmaEnCurso() {
    return inmediatos.some(suena) || futuros.some(suena);
  }

  function hayProgramado() { return finProgramado > 0; }

  /* ---------------- sonidos inmediatos ---------------- */

  function senal(cual) {
    var lista = window.SENALES[cual];
    if (!lista) return;
    var v = volumen();
    if (!v) return;
    if (!audio && !desbloquear()) return;
    try {
      if (audio.state === "suspended") audio.resume();
      var t = ahoraAudio() + 0.01;
      lista.forEach(function (g) { golpe(g, t, v, inmediatos); });
    } catch (err) { /* sin audio quedan la voz, la vibración y el aviso */ }
  }

  function alarma(veces) {
    if (!audio && !desbloquear()) return 0;
    try {
      if (audio.state === "suspended") audio.resume();
      return programarAlarma(ahoraAudio() + 0.02, veces, inmediatos);
    } catch (err) { return 0; }
  }

  /* La secuencia COMPLETA, tal cual la vas a oír al final de una fase:
     la cuenta atrás y detrás la alarma. Es lo que suena al «Probar», y
     por eso probar sirve de algo. Devuelve los segundos que dura. */
  function probar() {
    if (!desbloquear()) return 0;
    silenciar();
    var segundos = Guardado.prefs().cuentaAtrasSeg;
    var base = ahoraAudio() + 0.05 + segundos;
    try {
      if (audio.state === "suspended") audio.resume();
      programarCuentaAtras(base, inmediatos);
      return programarAlarma(base, null, inmediatos) + segundos;
    } catch (err) { return 0; }
  }

  /* Callar lo que suena AHORA, esté en la lista que esté.

     La distinción que importa: tocar la pantalla a mitad del pomodoro no
     puede cancelar el aviso del final, pero sí tiene que callar la alarma
     que está sonando aunque todavía figure como programada. Por eso se
     mira si la nota YA EMPEZÓ, no en qué lista vive. Y pasado el final de
     la fase se calla la alarma entera, repeticiones incluidas: si no,
     callarla dejaría el siguiente toque esperando su turno.             */
  function silenciar() {
    var t = ahoraAudio();
    inmediatos.slice().forEach(parar);
    inmediatos = [];

    if (futuros.length) {
      var pasadoElFinal = finProgramado > 0 && t >= finProgramado - 0.05;
      var quedan = [];
      futuros.forEach(function (n) {
        if (n.mudo) { quedan.push(n); return; }      /* el disparador sigue */
        if (pasadoElFinal || suena(n)) parar(n);
        else quedan.push(n);
      });
      futuros = quedan;
    }
    Voz.callar();
  }

  function haySonido() {
    return inmediatos.some(suena) || futuros.some(suena);
  }

  /* ---------------- tic-tac ---------------- */

  /* Programador con adelanto: cada 200 ms se miran los tics que caen en
     el próximo medio segundo y se programan con hora exacta de audio.
     Es la forma estándar de que un metrónomo web no cojee.

     Tiene un efecto secundario útil: una pestaña que suena cuenta como
     «audible» para el navegador, y las pestañas audibles quedan exentas
     de la limitación de temporizadores. */
  function programarTics() {
    if (!audio) return;
    while (proximoTic < ahoraAudio() + ADELANTO) {
      var lista = window.SENALES[cuentaTic % 2 ? "tac" : "tic"];
      var v = volumen();
      if (v) lista.forEach(function (g) { golpe(g, proximoTic, v, inmediatos); });
      proximoTic += 1;
      cuentaTic++;
    }
  }

  function arrancarTicTac() {
    if (!Guardado.prefs().tictac) return;
    if (relojTic) return;
    if (!audio && !desbloquear()) return;
    proximoTic = ahoraAudio() + 0.2;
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
     de un botón y no se pide al cargar la app. Pedirlo de golpe al entrar
     es la forma más rápida de que te digan que no. */
  function pedirPermiso() {
    if (typeof Notification === "undefined") return Promise.resolve("no-soportado");
    try {
      var r = Notification.requestPermission();
      return (r && typeof r.then === "function") ? r : Promise.resolve(Notification.permission);
    } catch (err) {
      return Promise.resolve(Notification.permission);
    }
  }

  /* `requireInteraction` es lo que la convierte en un aviso de verdad:
     se queda en pantalla hasta que la cierras, en vez de desaparecer a
     los cinco segundos mientras miras otra cosa.

     Se intenta primero por el service worker: en Android es la única
     forma que funciona, y además admite que siga ahí con la pestaña
     cerrada. Si no hay, se usa la notificación normal. */
  function notificar(titulo, cuerpo) {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    var opciones = {
      body: cuerpo,
      icon: "assets/iconos/icono-192.png",
      badge: "assets/iconos/icono-192.png",
      /* Misma etiqueta = la notificación nueva reemplaza a la anterior.
         Sin esto se acumulan diez avisos de pomodoros viejos. */
      tag: "kairos-fase",
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 120, 300]
    };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.showNotification) reg.showNotification(titulo, opciones);
        else sencilla(titulo, opciones);
      }).catch(function () { sencilla(titulo, opciones); });
      return;
    }
    sencilla(titulo, opciones);
  }

  function sencilla(titulo, opciones) {
    try {
      var n = new Notification(titulo, opciones);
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
     canales a la vez. Si el aviso ya venía programado y está sonando,
     no se dispara otra alarma encima: sería la misma dos veces. */
  function anunciar(cual, titulo, cuerpo, frase) {
    var esFin = (cual === "finEnfoque" || cual === "finDescanso");
    if (esFin) {
      if (!alarmaEnCurso()) alarma();
    } else {
      senal(cual);
    }
    vibrar(cual);
    if (frase) Voz.decir(frase);
    if (document.visibilityState !== "visible" && titulo) notificar(titulo, cuerpo);
  }

  /* Cualquier toque calla la alarma. En captura, para que valga también
     cuando el toque cae sobre un botón. */
  ["pointerdown", "keydown"].forEach(function (ev) {
    document.addEventListener(ev, function () {
      if (haySonido()) silenciar();
    }, true);
  });

  return {
    desbloquear: desbloquear,
    programarFinal: programarFinal,
    cancelarProgramado: cancelarProgramado,
    hayProgramado: hayProgramado,
    alarmaEnCurso: alarmaEnCurso,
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
