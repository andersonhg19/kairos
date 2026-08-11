/* ============================================================
   PRUEBA DE AVISOS

   Existe porque la primera versión «sonaba» —el código se
   ejecutaba, el AudioContext estaba vivo— y aun así nadie se
   enteraba: el aviso duraba 0,62 segundos. Comprobar que la
   función se llama no sirve de nada. Hay que medir el sonido.

   Se espía el Web Audio de verdad: cada oscilador que se crea
   queda anotado con su frecuencia y con cuándo empieza y cuándo
   acaba. Con eso se puede afirmar cuánto DURA la alarma, cuántas
   veces suena, si el volumen la apaga y si tocar la pantalla la
   calla.

   Uso:  node pruebas/prueba-avisos.js
   ============================================================ */

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { servir, marcador, RAIZ } = require("./ayuda");

const M = marcador("prueba de avisos");

/* La lista de sonidos se lee de config.js, no se copia aquí: así añadir
   un sonido nuevo lo mete solo en la prueba. */
const ventana = {};
new Function("window", fs.readFileSync(path.join(RAIZ, "assets/js/config.js"), "utf8"))(ventana);
const window_SONIDOS = ventana.SONIDOS.map(s => s.clave);

/* Espía del Web Audio. Anota toda nota programada. */
const ESPIA = () => {
  window.__audio = { notas: [], cortes: 0 };
  const AC = window.AudioContext || window.webkitAudioContext;
  window.AudioContext = function () {
    const ctx = new AC();
    const crear = ctx.createOscillator.bind(ctx);
    ctx.createOscillator = function () {
      const o = crear();
      const start = o.start.bind(o);
      const stop = o.stop.bind(o);
      const nota = { f: 0, f2: 0, onda: "", inicio: 0, fin: 0, cortada: false };
      /* La frecuencia se PROGRAMA con setValueAtTime, así que leer
         `frequency.value` al arrancar devuelve el valor por defecto (440)
         y no el que va a sonar. Hay que espiar la programación. */
      const ponerF = o.frequency.setValueAtTime.bind(o.frequency);
      o.frequency.setValueAtTime = function (v, t) { nota.f = Math.round(v); return ponerF(v, t); };
      const rampaF = o.frequency.linearRampToValueAtTime.bind(o.frequency);
      o.frequency.linearRampToValueAtTime = function (v, t) {
        nota.f2 = Math.round(v); return rampaF(v, t);
      };
      o.start = function (t) {
        if (!nota.f) nota.f = Math.round(o.frequency.value);
        nota.onda = o.type;
        nota.inicio = (t === undefined ? ctx.currentTime : t);
        window.__audio.notas.push(nota);
        return start(t);
      };
      o.stop = function (t) {
        if (t === undefined) { nota.cortada = true; window.__audio.cortes++; }
        else nota.fin = t;
        return stop(t);
      };
      return o;
    };
    window.__ctx = ctx;
    return ctx;
  };
  window.__reiniciarAudio = () => { window.__audio = { notas: [], cortes: 0 }; };
  window.__resumen = () => {
    const n = window.__audio.notas;
    if (!n.length) return { total: 0, duracion: 0, cortes: window.__audio.cortes };
    return {
      total: n.length,
      duracion: Math.max.apply(null, n.map(x => x.fin || x.inicio)) -
                Math.min.apply(null, n.map(x => x.inicio)),
      frecuencias: n.map(x => x.f),
      ondas: [...new Set(n.map(x => x.onda))],
      cortes: window.__audio.cortes
    };
  };
};

/* Espía de la voz.

   OJO: `window.speechSynthesis` es una propiedad de solo lectura del
   navegador. Asignarle encima no falla, simplemente NO hace nada, y la
   prueba se queda mirando un espía que nunca se llena mientras habla el
   sintetizador de verdad. Hay que reemplazarla con defineProperty. */
const ESPIA_VOZ = () => {
  window.__dicho = [];
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      getVoices: () => [{ lang: "es-CO", name: "prueba" }],
      speak: f => window.__dicho.push(f.text),
      cancel: () => {},
      addEventListener: () => {}
    }
  });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: function (t) { this.text = t; }
  });
};

const RELOJ = () => {
  const real = Date.now;
  const leer = () => { try { return Number(sessionStorage.getItem("__salto") || 0); } catch (e) { return 0; } };
  Object.defineProperty(window, "__salto", {
    get: leer,
    set: v => { try { sessionStorage.setItem("__salto", String(v)); } catch (e) {} }
  });
  Date.now = () => real() + leer();
};

(async () => {
  const sitio = await servir();
  const navegador = await chromium.launch();

  async function abrir(prefs) {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on("pageerror", e => errores.push(e.message));
    await pagina.addInitScript(ESPIA);
    await pagina.addInitScript(ESPIA_VOZ);
    await pagina.addInitScript(RELOJ);
    if (prefs) {
      await pagina.addInitScript(([k, v]) => localStorage.setItem(k, v),
        ["kairos-v1", JSON.stringify({ prefs: prefs })]);
    }
    await pagina.goto(sitio.url, { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section");
    return { contexto, pagina, errores };
  }

  const avanzar = (pagina, minutos) =>
    pagina.evaluate(m => { window.__salto += m * 60000; window.App.latir(); }, minutos);
  const limpiar = pagina => pagina.evaluate(() => window.__reiniciarAudio());
  const resumen = pagina => pagina.evaluate(() => window.__resumen());

  /* ============================================================
     1. Al terminar el pomodoro SUENA, y suena lo justo

     Se miden solo las notas que arrancan en el instante del final. Sin
     ese filtro la prueba también contaba el aviso que queda ENCOLADO
     para el descanso —a cinco minutos vista— y daba «duración: 300 s»,
     pasando siempre y sin comprobar nada.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(200);

    const r = await pagina.evaluate(() => {
      const t = window.__ctx.currentTime;
      const n = window.__audio.notas.filter(x => x.inicio <= t + 1);
      return {
        total: n.length,
        duracion: n.length
          ? Math.max.apply(null, n.map(x => x.fin || x.inicio)) -
            Math.min.apply(null, n.map(x => x.inicio))
          : 0
      };
    });

    M.comprobar(r.total > 0, "al terminar el pomodoro no sonó absolutamente nada");
    M.comprobar(r.duracion >= 1.2,
      "el toque final dura " + r.duracion.toFixed(2) + " s: por debajo de 1,2 vuelve " +
      "a ser el chasquido inaudible de la v1");
    M.comprobar(r.duracion <= 3,
      "el toque final dura " + r.duracion.toFixed(2) + " s: de fábrica tiene que cerrar, " +
      "no alarmar (la v4 encadenaba 7 s de sirena y era insoportable)");
    await contexto.close();
  }

  /* ============================================================
     2. Suena las veces configuradas, ni una más ni una menos
     ============================================================ */
  {
    for (const veces of [1, 5]) {
      const { contexto, pagina } = await abrir({ repeticiones: veces, sonidoClave: "marimba" });
      await pagina.click('[data-accion="empezar"]');
      await limpiar(pagina);
      await avanzar(pagina, 26);
      await pagina.waitForTimeout(200);
      const r = await resumen(pagina);
      /* La marimba son 3 notas por toque; se le suman las de la cuenta atrás
         que hayan podido colarse, así que se comprueba el múltiplo exacto. */
      M.igual(r.frecuencias.filter(f => f === 659).length, veces,
        "con repeticiones=" + veces + " la primera nota debería sonar " + veces + " veces");
      await contexto.close();
    }
  }

  /* ============================================================
     3. Cada sonido suena distinto de verdad
     ============================================================ */
  {
    const firmas = {};
    for (const s of window_SONIDOS) {
      const { contexto, pagina } = await abrir({ sonidoClave: s, repeticiones: 1 });
      await pagina.click('[data-accion="empezar"]');
      await limpiar(pagina);
      await avanzar(pagina, 26);
      await pagina.waitForTimeout(200);
      const r = await resumen(pagina);
      M.comprobar(r.total > 0, "el sonido «" + s + "» no suena");
      firmas[s] = r.frecuencias.slice().sort().join(",") + "|" + r.ondas.sort().join(",");
      await contexto.close();
    }
    const distintas = new Set(Object.values(firmas));
    M.igual(distintas.size, window_SONIDOS.length,
      "hay sonidos que en realidad suenan igual");
  }

  /* ============================================================
     4. El volumen a cero calla de verdad; el interruptor también
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ volumen: 0 });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(200);
    M.igual((await resumen(pagina)).total, 0, "con el volumen a 0 no debería programarse ni una nota");
    await contexto.close();
  }
  {
    const { contexto, pagina } = await abrir({ sonido: false });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(200);
    M.igual((await resumen(pagina)).total, 0, "con el sonido apagado no debería sonar nada");
    /* ...pero la voz y la vibración siguen: son canales distintos */
    M.comprobar((await pagina.evaluate(() => window.__dicho.length)) > 0,
      "apagar el sonido no debería apagar también la voz");
    await contexto.close();
  }

  /* ============================================================
     5. Tocar la pantalla calla la alarma
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ repeticiones: 8 });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(150);
    M.comprobar((await resumen(pagina)).total > 0, "debería estar sonando la alarma");

    await pagina.mouse.click(195, 300);
    await pagina.waitForTimeout(100);
    const r = await resumen(pagina);
    M.comprobar(r.cortes > 0, "tocar la pantalla no calló la alarma");
    M.comprobar(!(await pagina.evaluate(() => window.Avisos.haySonido())),
      "después de tocar no debería quedar nada sonando");
    await contexto.close();
  }

  /* ============================================================
     6. La voz dice qué pasó y qué toca
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(150);
    const dicho = await pagina.evaluate(() => window.__dicho.join(" | "));
    M.comprobar(/pomodoro terminado/i.test(dicho), "la voz no anuncia el fin del pomodoro: " + dicho);
    M.comprobar(/descanso/i.test(dicho), "la voz no dice qué toca ahora: " + dicho);
    M.comprobar(/\d+\s*minutos/i.test(dicho), "la voz no dice cuánto dura el descanso: " + dicho);

    await avanzar(pagina, 6);
    await pagina.waitForTimeout(150);
    const dicho2 = await pagina.evaluate(() => window.__dicho.join(" | "));
    M.comprobar(/acab|siguiente/i.test(dicho2), "la voz no anuncia el fin del descanso");
    await contexto.close();
  }
  {
    const { contexto, pagina } = await abrir({ voz: false });
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(150);
    M.igual(await pagina.evaluate(() => window.__dicho.length), 0,
      "con la voz apagada no debería hablar");
    await contexto.close();
  }

  /* ============================================================
     7. Cuenta atrás: un pitido por segundo, los que se pidan

     Es lo que falló en la v2: sonaban tres, pero de 100 ms y flojos.
     Aquí no basta con contarlos: se mide también cuánto dura cada uno,
     porque un aviso de 100 ms no lo oye nadie.
     ============================================================ */
  for (const segundos of [3, 5]) {
    const { contexto, pagina } = await abrir({ enfoque: 5, cuentaAtrasSeg: segundos });
    await pagina.click('[data-accion="empezar"]');
    /* Se coloca el reloj justo antes del tramo y se deja correr de verdad */
    await pagina.evaluate(s => { window.__salto += 5 * 60000 - (s * 1000 + 600); }, segundos);
    await limpiar(pagina);
    await pagina.waitForTimeout(segundos * 1000 + 400);

    const r = await resumen(pagina);
    M.igual(r.total, segundos,
      "con cuenta atrás de " + segundos + " s deberían sonar " + segundos + " pitidos");

    const duraciones = await pagina.evaluate(() =>
      window.__audio.notas.map(n => +((n.fin || n.inicio) - n.inicio).toFixed(3)));
    M.comprobar(duraciones.every(d => d >= 0.15),
      "cada pitido tiene que durar al menos 150 ms; duraron " + duraciones.join(", ") + " s");

    /* El último cambia de tono: si no, son N pitidos iguales y no se sabe
       cuál era el último. */
    const fs = r.frecuencias;
    M.comprobar(fs[fs.length - 1] !== fs[0],
      "el último pitido debería sonar distinto: " + fs.join(", "));
    M.comprobar(fs.slice(0, -1).every(f => f === fs[0]),
      "los pitidos anteriores al último deberían ser todos iguales: " + fs.join(", "));
    await contexto.close();
  }
  {
    const { contexto, pagina } = await abrir({ enfoque: 5, cuentaAtrasSeg: 0 });
    await pagina.click('[data-accion="empezar"]');
    await pagina.evaluate(() => { window.__salto += 5 * 60000 - 3500; });
    await limpiar(pagina);
    await pagina.waitForTimeout(3000);
    M.igual((await resumen(pagina)).total, 0, "con la cuenta atrás en 0 no debería sonar nada");
    await contexto.close();
  }

  /* ============================================================
     7b. El pitido de arranque no se monta encima de la alarma
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ cuentaAtrasSeg: 0, sonidoClave: "pitido",
                                              repeticiones: 1 });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);          /* termina y encadena el descanso */
    await pagina.waitForTimeout(250);
    const r = await resumen(pagina);
    M.comprobar(r.frecuencias.every(f => f === 1000),
      "al encadenar, el pitido de arranque enturbia la alarma: " + r.frecuencias.join(", "));
    await contexto.close();
  }

  /* ============================================================
     8. El tic-tac: solo dentro del pomodoro, y a un tic por segundo
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ tictac: true });
    await limpiar(pagina);
    await pagina.waitForTimeout(1200);
    M.igual((await resumen(pagina)).total, 0, "en reposo no debe haber tic-tac");

    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await pagina.waitForTimeout(2600);
    const r = await resumen(pagina);
    M.comprobar(r.total >= 2 && r.total <= 5,
      "el tic-tac debería dar ~1 tic por segundo, dio " + r.total + " en 2,6 s");
    M.comprobar(new Set(r.frecuencias).size === 2,
      "el tic y el tac tienen que sonar distinto, o no es un tic-tac");

    /* En el descanso se calla */
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(300);
    await limpiar(pagina);
    await pagina.waitForTimeout(2200);
    const enDescanso = await resumen(pagina);
    M.igual(enDescanso.total, 0, "el tic-tac no debe seguir durante el descanso");
    await contexto.close();
  }
  {
    const { contexto, pagina } = await abrir({ tictac: false });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await pagina.waitForTimeout(2200);
    M.igual((await resumen(pagina)).total, 0, "con el tic-tac apagado no debe sonar");
    await contexto.close();
  }

  /* ============================================================
     9. El botón «Probar» suena igual que el aviso de verdad
        Es la única forma de que alguien sepa, ANTES de perder un
        pomodoro, si el sonido le funciona.
     ============================================================ */
  {
    const { contexto, pagina, errores } = await abrir({ cuentaAtrasSeg: 5 });
    await pagina.click("#btnAjustes");
    await limpiar(pagina);
    await pagina.click("#btnProbar");
    await pagina.waitForTimeout(300);
    const prueba = await resumen(pagina);
    M.comprobar(prueba.total > 0, "el botón Probar no suena");
    /* Probar tiene que sonar EXACTAMENTE como el final de un pomodoro:
       los 5 s de cuenta atrás y detrás la alarma. Si probara solo la
       alarma, la prueba engañaría justo en lo que se quiere comprobar. */
    M.comprobar(prueba.frecuencias.filter(f => f === 1600).length >= 4,
      "al probar debería sonar también la cuenta atrás, no solo la alarma");
    M.comprobar(prueba.duracion >= 5 + 1.5,
      "probar dura " + prueba.duracion.toFixed(2) + " s: tiene que cubrir la cuenta " +
      "atrás (5 s) y el toque final entero");
    M.comprobar(/cuenta atrás/i.test(await pagina.textContent("#notaProbar")),
      "debería explicarse por escrito qué se está oyendo");
    M.igual(errores.length, 0, "errores en consola: " + errores.join(" | "));
    await contexto.close();
  }

  /* ============================================================
     10. Elegir un sonido lo hace sonar en el momento
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click("#btnAjustes");
    await limpiar(pagina);
    await pagina.click('[data-sonido="pitido"]');
    await pagina.waitForTimeout(150);
    const r = await resumen(pagina);
    M.comprobar(r.total > 0, "elegir un sonido debería dejarte oírlo");
    M.comprobar(r.frecuencias.every(f => f === 1000), "y debería sonar el que elegiste");
    await contexto.close();
  }

  /* ============================================================
     11. EL AVISO QUEDA ENCOLADO POR ADELANTADO

     Ésta es la prueba que justifica todo el rediseño. El navegador
     limita los temporizadores de una pestaña oculta a uno por minuto
     pasados 5 minutos, así que un aviso que dependa del latido de
     JavaScript no llega. Aquí se comprueba que, nada más arrancar la
     fase, el sonido entero ya está programado en el reloj del audio
     para el instante exacto del final: a partir de ahí da igual lo
     que le pase a JavaScript.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ enfoque: 5, cuentaAtrasSeg: 5,
                                               repeticiones: 2, sonidoClave: "pitido" });
    await limpiar(pagina);
    await pagina.click('[data-accion="empezar"]');
    await pagina.waitForTimeout(200);

    const datos = await pagina.evaluate(() => ({
      ahora: window.__ctx.currentTime,
      notas: window.__audio.notas.map(n => ({ f: n.f, ini: n.inicio }))
    }));
    const fin = datos.ahora + 300;      /* 5 minutos */

    M.comprobar(datos.notas.length >= 5 + 3 * 2,
      "al empezar debería quedar programado todo el aviso; hay " + datos.notas.length + " notas");

    const cuenta = datos.notas.filter(n => n.f === 1600 || n.f === 2400);
    M.igual(cuenta.length, 5, "los 5 pitidos de la cuenta atrás tienen que quedar encolados");
    cuenta.forEach(n => {
      const antesDelFin = fin - n.ini;
      M.comprobar(antesDelFin > 0.5 && antesDelFin < 5.5,
        "un pitido quedó programado a " + antesDelFin.toFixed(1) + " s del final, fuera de sitio");
    });

    const alarma = datos.notas.filter(n => n.f === 1000);
    M.comprobar(alarma.length > 0, "la alarma no quedó programada");
    M.comprobar(Math.abs(Math.min(...alarma.map(n => n.ini)) - fin) < 1,
      "la alarma no está encolada para el instante del final");

    /* Y tocar la pantalla a mitad del pomodoro NO puede cancelarla:
       silenciar es para lo que suena ahora, no para lo que viene. */
    await pagina.mouse.click(195, 700);
    await pagina.waitForTimeout(100);
    M.comprobar(await pagina.evaluate(() => window.Avisos.hayProgramado()),
      "tocar la pantalla a mitad del pomodoro canceló el aviso del final");
    await contexto.close();
  }

  /* Pausar, alargar, cambiar el sonido y anular tienen que rehacerlo:
     el aviso encolado lleva dentro la hora vieja y los ajustes viejos. */
  {
    const { contexto, pagina } = await abrir({ enfoque: 5, cuentaAtrasSeg: 0,
                                               repeticiones: 1, sonidoClave: "pitido" });
    await pagina.click('[data-accion="empezar"]');
    const cuando = () => pagina.evaluate(() =>
      Math.min.apply(null, window.__audio.notas.filter(n => n.f === 1000).map(n => n.inicio)));

    const antes = await cuando();       /* lo encolado al arrancar */
    await limpiar(pagina);              /* y ahora solo lo que se reprograme */

    await pagina.click('[data-accion="mas"]');          /* +5 min */
    await pagina.waitForTimeout(120);
    const despues = await cuando();
    M.comprobar(despues - antes > 250,
      "alargar la fase no movió el aviso encolado (se movió " +
      (despues - antes).toFixed(0) + " s, deberían ser ~300)");

    await pagina.click('[data-accion="pausa"]');
    await pagina.waitForTimeout(120);
    M.comprobar(!(await pagina.evaluate(() => window.Avisos.hayProgramado())),
      "en pausa no puede quedar un aviso encolado: sonaría con el reloj parado");

    await pagina.click('[data-accion="pausa"]');
    await pagina.waitForTimeout(120);
    M.comprobar(await pagina.evaluate(() => window.Avisos.hayProgramado()),
      "al reanudar hay que volver a encolar el aviso");

    await pagina.click('[data-accion="anular"]');
    await pagina.waitForTimeout(120);
    M.comprobar(!(await pagina.evaluate(() => window.Avisos.hayProgramado())),
      "anular el pomodoro tiene que cancelar su aviso");
    await contexto.close();
  }

  /* ============================================================
     12. La sirena está donde el oído la oye
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ sonidoClave: "sirena", repeticiones: 1, cuentaAtrasSeg: 0 });
    await pagina.click('[data-accion="empezar"]');
    await limpiar(pagina);
    await avanzar(pagina, 26);
    await pagina.waitForTimeout(200);
    const notas = await pagina.evaluate(() =>
      window.__audio.notas.map(n => ({ f: n.f, f2: n.f2 })));
    M.comprobar(notas.length > 0, "la sirena no suena");
    /* 2000–4000 Hz es la banda en la que el oído es más sensible y donde
       un aviso se separa de las voces de un vídeo. */
    M.comprobar(notas.every(n => n.f >= 1500 && n.f <= 4000),
      "la sirena tiene que vivir en la banda audible de verdad: " +
      notas.map(n => n.f).join(", "));
    M.comprobar(notas.every(n => n.f2 && n.f2 !== n.f),
      "cada golpe de la sirena tiene que BARRER de frecuencia; sin barrido " +
      "es una nota, y una nota se confunde con el vídeo");
    await contexto.close();
  }

  /* ============================================================
     13. EL AVISO NO PUEDE «IRSE DE LA OLLA»

     Con los ajustes de fábrica el aviso tiene que avisar y callarse. Es
     tan error pasarse como quedarse corto: la v4 encadenaba una sirena
     tres veces y Anderson la describió como «bastante fastidiosa». Un
     aviso que molesta se acaba apagando, y una app que no avisa no sirve.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();          /* sin tocar ajustes */
    await pagina.click("#btnAjustes");
    await limpiar(pagina);
    await pagina.click("#btnProbar");                    /* cuenta atrás + final */
    await pagina.waitForTimeout(300);

    const r = await resumen(pagina);
    M.comprobar(r.duracion <= 8,
      "de fábrica, el aviso entero dura " + r.duracion.toFixed(1) + " s; " +
      "más de 8 deja de ser un aviso y pasa a ser un despertador");

    /* Y el toque final, por su cuenta, tiene que ser breve */
    const notas = await pagina.evaluate(() => window.__audio.notas.map(n => ({
      f: n.f, ini: n.inicio, fin: n.fin
    })));
    const cuenta = notas.filter(n => n.f === 1600 || n.f === 2400);
    const finalDeLaCuenta = Math.max.apply(null, cuenta.map(n => n.fin));
    const toque = notas.filter(n => n.ini >= finalDeLaCuenta - 0.05);
    const duraToque = Math.max.apply(null, toque.map(n => n.fin)) -
                      Math.min.apply(null, toque.map(n => n.ini));
    M.comprobar(duraToque <= 3,
      "el toque final dura " + duraToque.toFixed(1) + " s; de fábrica tiene que " +
      "cerrar, no insistir");
    await contexto.close();
  }

  /* ============================================================
     14. TOCAR LA PANTALLA CALLA LA ALARMA PROGRAMADA

     El bug que obligaba a pausar y reanudar. La alarma sale de la cola de
     audio, y mientras el latido de JavaScript no la «adoptara» —cosa que
     en segundo plano puede tardar hasta un minuto— `silenciar()` no la
     encontraba y tocar la pantalla no hacía nada.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ repeticiones: 8, cuentaAtrasSeg: 0,
                                               sonidoClave: "pitido" });
    await pagina.click('[data-accion="empezar"]');       /* desbloquea el audio */

    /* Se encola un aviso para dentro de 0,2 s SIN que el latido lo procese.
       El contador se pone a cero DESPUES: al reprogramar se cancela el
       aviso que la app habia encolado al arrancar, y esos cortes son
       legitimos pero no son los que se quieren medir. */
    await pagina.evaluate(() => window.Avisos.programarFinal(0.2, function () {}));
    await limpiar(pagina);
    await pagina.waitForTimeout(500);

    M.comprobar(await pagina.evaluate(() => window.Avisos.haySonido()),
      "la alarma programada debería estar sonando y no se detecta como sonido");

    await pagina.mouse.click(195, 400);
    await pagina.waitForTimeout(150);
    M.comprobar(!(await pagina.evaluate(() => window.Avisos.haySonido())),
      "tocar la pantalla NO calló la alarma programada (había que pausar para callarla)");
    M.comprobar((await resumen(pagina)).cortes > 0,
      "no se cortó ni una nota: la alarma sigue en la cola de audio");
    await contexto.close();
  }

  /* ============================================================
     15. REPROGRAMAR NO CORTA LA ALARMA QUE ACABA DE EMPEZAR

     La otra cara de la misma carrera: si el latido procesaba el fin de
     fase antes que el evento de audio, al encolar el aviso del descanso
     se cancelaba «lo programado»... incluida la alarma que ya sonaba.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ repeticiones: 8, cuentaAtrasSeg: 0,
                                               sonidoClave: "pitido" });
    await pagina.click('[data-accion="empezar"]');

    await pagina.evaluate(() => window.Avisos.programarFinal(0.2, function () {}));
    await limpiar(pagina);                              /* ver nota del caso 14 */
    await pagina.waitForTimeout(500);                    /* ya está sonando */

    /* Llega el latido y encola el aviso de la fase siguiente */
    await pagina.evaluate(() => window.Avisos.programarFinal(300, function () {}));
    await pagina.waitForTimeout(100);

    /* Se mide que no se CORTÓ ninguna nota, no si suena en este instante:
       entre toque y toque hay silencio y preguntar «¿suena ahora?» en el
       hueco daría un fallo falso. `cortes` cuenta los stop() forzados. */
    M.igual((await resumen(pagina)).cortes, 0,
      "reprogramar la fase siguiente cortó notas de la alarma que ya sonaba");
    M.comprobar(await pagina.evaluate(() => window.Avisos.hayProgramado()),
      "y aun así tiene que quedar encolado el aviso de la fase nueva");

    /* Y al final la alarma sigue viva: se puede callar tocando */
    M.comprobar(await pagina.evaluate(() => {
      window.Avisos.silenciar();
      return window.__audio.cortes > 0;
    }), "la alarma respetada tiene que poder callarse después");
    await contexto.close();
  }

  await navegador.close();
  await sitio.cerrar();
  M.informar("sonido medido con el reloj del audio");
})();
