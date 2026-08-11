/* ============================================================
   KAIRÓS — MOTOR DEL TEMPORIZADOR

   Máquina de estados pura: NO toca el DOM, NO toca localStorage,
   NO lee el reloj por su cuenta. Quien lo llama le pasa `ahora`.
   Por eso se puede probar entero en Node, en milisegundos, sin
   navegador y sin esperar 25 minutos (`pruebas/prueba-motor.js`).

   Decisiones que importan
   -----------------------
   · El tiempo se mide con MARCAS DE RELOJ (`finEn`), nunca sumando
     intervalos. `setInterval` se retrasa siempre —el navegador lo
     limita a una vez por segundo en pestañas de fondo— y ese error
     se acumula. Restando dos marcas no hay error que acumular:
     da igual si el tic llegó tarde o si el celular estuvo dormido.

   · `tic()` DEVUELVE EVENTOS en vez de hacer cosas. Quien lo llama
     decide si suena, si notifica o si guarda. El motor solo sabe
     de fases.

   · Si al procesar un tic descubrimos que la fase terminó hace más
     de TOLERANCIA, NO se encadena la siguiente automáticamente.
     Que hayan pasado 40 minutos entre dos tics significa que la
     página estuvo congelada, no que alguien trabajara. Se avisa y
     se espera a que la persona decida.

   Fases: "inactivo" · "enfoque" · "corto" · "largo" · "espera"
   ============================================================ */

window.Motor = (function () {
  "use strict";

  var MINUTO = 60000;

  /* Margen para dar por bueno un encadenado automático. Por debajo de
     esto asumimos que el temporizador siguió vivo (una pestaña de fondo
     late al menos una vez por segundo); por encima, que estuvo congelada. */
  var TOLERANCIA_MS = 2 * MINUTO;

  /* Una fase que terminó hace más de esto al restaurar la app se
     descarta sin preguntar: nadie dejó un pomodoro corriendo ayer. */
  var CADUCIDAD_MS = 2 * 60 * MINUTO;

  var cfg = null;

  /* Nace ya en reposo, no en `null`: así `estado()` se puede preguntar
     desde el primer instante, antes de configurar nada, y devuelve algo
     con sentido en vez de reventar. */
  var e = nuevoEstado();

  /* ---------------- estado ---------------- */

  function nuevoEstado() {
    return {
      fase: "inactivo",
      proxima: "enfoque",
      inicioEn: 0,
      finEn: 0,
      duracionMs: 0,
      pausadoEn: 0,
      completados: 0,   /* pomodoros hechos desde el último descanso largo */
      tareaId: null,
      internas: 0,
      externas: 0
    };
  }

  function normalizar(c) {
    var salida = {};
    Object.keys(window.POR_DEFECTO).forEach(function (k) {
      salida[k] = (c && c[k] !== undefined) ? c[k] : window.POR_DEFECTO[k];
    });
    Object.keys(window.LIMITES).forEach(function (k) {
      var L = window.LIMITES[k];
      var v = Number(salida[k]);
      if (!isFinite(v)) v = window.POR_DEFECTO[k];
      salida[k] = Math.max(L.min, Math.min(L.max, Math.round(v)));
    });
    salida.autoDescanso = !!salida.autoDescanso;
    salida.autoEnfoque = !!salida.autoEnfoque;
    return salida;
  }

  function duracionDe(fase) {
    if (fase === "enfoque") return cfg.enfoque * MINUTO;
    if (fase === "corto") return cfg.corto * MINUTO;
    if (fase === "largo") return cfg.largo * MINUTO;
    return 0;
  }

  function corriendo() {
    return e.fase === "enfoque" || e.fase === "corto" || e.fase === "largo";
  }

  function esDescanso(fase) { return fase === "corto" || fase === "largo"; }

  /* Qué toca después de terminar `fase`. El descanso largo llega cuando
     se completa la serie; el contador se reinicia al TERMINAR ese largo,
     no al empezarlo, para que la pantalla siga diciendo «4 de 4». */
  function siguienteDe(fase, completados) {
    if (fase === "enfoque") {
      return (completados >= cfg.cadaCuantos) ? "largo" : "corto";
    }
    return "enfoque";
  }

  /* ---------------- arranque y parada ---------------- */

  function arrancarInterno(fase, en) {
    e.fase = fase;
    e.inicioEn = en;
    e.duracionMs = duracionDe(fase);
    e.finEn = en + e.duracionMs;
    e.pausadoEn = 0;
    if (fase === "enfoque") { e.internas = 0; e.externas = 0; }
  }

  function configurar(c) {
    cfg = normalizar(c);
    /* Cambiar duraciones a mitad de una fase NO altera la fase en curso:
       la que ya arrancó termina como arrancó. El cambio se nota en la
       siguiente. Recalcular `finEn` en caliente puede darlo por acabado
       de golpe, y eso desconcierta más de lo que ayuda. */
  }

  function arrancar(fase, ahora, tareaId) {
    if (!cfg) configurar(null);
    if (fase !== "enfoque" && !esDescanso(fase)) return [];
    if (tareaId !== undefined) e.tareaId = tareaId;
    arrancarInterno(fase, ahora);
    return [{ tipo: "faseIniciada", fase: fase, automatica: false }];
  }

  /* Arranca lo que toque: la fase en espera, o un enfoque si no hay nada. */
  function arrancarSiguiente(ahora, tareaId) {
    var fase = (e.fase === "espera") ? e.proxima : "enfoque";
    return arrancar(fase, ahora, tareaId);
  }

  function pausar(ahora) {
    if (!corriendo() || e.pausadoEn) return [];
    e.pausadoEn = ahora;
    return [{ tipo: "pausado" }];
  }

  function reanudar(ahora) {
    if (!e.pausadoEn) return [];
    var parado = ahora - e.pausadoEn;
    e.inicioEn += parado;
    e.finEn += parado;
    e.pausadoEn = 0;
    return [{ tipo: "reanudado" }];
  }

  function alternarPausa(ahora) {
    return e.pausadoEn ? reanudar(ahora) : pausar(ahora);
  }

  /* Añadir minutos alarga también la duración: si no, el anillo se
     desborda y marca más de una vuelta. */
  function sumar(minutos, ahora) {
    if (!corriendo()) return [];
    var ms = minutos * MINUTO;
    e.finEn += ms;
    e.duracionMs += ms;
    if (e.finEn < ahora) e.finEn = ahora;
    return [{ tipo: "alargado", minutos: minutos }];
  }

  /* ANULAR: la regla de Cirillo. Un pomodoro interrumpido no cuenta y no
     se puede partir. Se vuelve al estado de reposo, sin contar nada y sin
     tocar el contador de la serie. Vale también para cortar un descanso. */
  function anular() {
    var fase = e.fase;
    if (fase === "inactivo") return [];
    e.fase = "inactivo";
    e.proxima = "enfoque";
    e.finEn = 0;
    e.duracionMs = 0;
    e.pausadoEn = 0;
    e.internas = 0;
    e.externas = 0;
    return [{ tipo: "anulado", fase: fase }];
  }

  /* SALTAR: solo para descansos. Saltarse un descanso está permitido —es
     tu decisión— y no rompe la serie. Saltarse un enfoque es anularlo,
     así que este camino ni lo intenta. */
  function saltar(ahora) {
    var descansoEnCurso = esDescanso(e.fase);
    var descansoEnEspera = (e.fase === "espera" && esDescanso(e.proxima));
    /* Se puede saltar el descanso que está corriendo y también el que
       todavía no ha empezado. Lo segundo no es un detalle: cuando el
       encadenado automático está apagado, el descanso SIEMPRE está en
       espera, que es justo cuando alguien decide saltárselo. */
    if (!descansoEnCurso && !descansoEnEspera) return [];

    var cual = descansoEnCurso ? e.fase : e.proxima;
    if (cual === "largo") e.completados = 0;

    e.fase = "espera";
    e.proxima = "enfoque";
    e.finEn = 0;
    e.duracionMs = 0;
    e.pausadoEn = 0;

    var eventos = [{ tipo: "saltado", fase: "descanso" }];
    if (cfg.autoEnfoque) {
      arrancarInterno("enfoque", ahora);
      eventos.push({ tipo: "faseIniciada", fase: "enfoque", automatica: true });
    }
    return eventos;
  }

  /* Anotar una interrupción sin salir del pomodoro: eso es justo lo que
     pide el método. Solo cuentan durante el enfoque. */
  function anotar(tipo) {
    if (e.fase !== "enfoque") return [];
    if (tipo === "interna") e.internas++;
    else if (tipo === "externa") e.externas++;
    else return [];
    return [{ tipo: "interrupcion", clase: tipo, internas: e.internas, externas: e.externas }];
  }

  function elegirTarea(id) { e.tareaId = id; }

  /* ---------------- el tic ---------------- */

  function tic(ahora) {
    var eventos = [];
    if (!cfg) configurar(null);
    var vueltas = 0;

    while (corriendo() && !e.pausadoEn && ahora >= e.finEn) {
      if (++vueltas > 50) break;            /* guardia: nunca un bucle eterno */

      var terminada = e.fase;
      var finReal = e.finEn;
      var atraso = ahora - finReal;

      if (terminada === "enfoque") e.completados++;
      var proxima = siguienteDe(terminada, e.completados);
      if (terminada === "largo") e.completados = 0;

      eventos.push({
        tipo: "faseTerminada",
        fase: terminada,
        en: finReal,
        atrasoMs: atraso,
        duracionMs: e.duracionMs,
        tareaId: e.tareaId,
        internas: e.internas,
        externas: e.externas,
        proxima: proxima
      });

      var auto = esDescanso(proxima) ? cfg.autoDescanso : cfg.autoEnfoque;

      /* Encadenar desde `finReal` y no desde `ahora`: si el tic llegó
         300 ms tarde, la fase siguiente no debe perder esos 300 ms. */
      if (auto && atraso <= TOLERANCIA_MS) {
        arrancarInterno(proxima, finReal);
        eventos.push({ tipo: "faseIniciada", fase: proxima, automatica: true });
        continue;
      }

      e.fase = "espera";
      e.proxima = proxima;
      e.finEn = 0;
      e.duracionMs = 0;
      e.pausadoEn = 0;
      if (auto && atraso > TOLERANCIA_MS) {
        eventos.push({ tipo: "encadenadoOmitido", proxima: proxima, atrasoMs: atraso });
      }
      break;
    }

    return eventos;
  }

  /* ---------------- foto del estado, para pintar ---------------- */

  function instantanea(ahora) {
    var restante = 0;
    if (corriendo()) {
      var referencia = e.pausadoEn || ahora;
      restante = Math.max(0, e.finEn - referencia);
    }
    return {
      fase: e.fase,
      proxima: e.proxima,
      pausado: !!e.pausadoEn,
      enMarcha: corriendo() && !e.pausadoEn,
      restanteMs: restante,
      duracionMs: e.duracionMs,
      /* fracción de fase YA CONSUMIDA, de 0 a 1 */
      fraccion: e.duracionMs ? Math.max(0, Math.min(1, 1 - restante / e.duracionMs)) : 0,
      completados: e.completados,
      cadaCuantos: cfg ? cfg.cadaCuantos : window.POR_DEFECTO.cadaCuantos,
      tareaId: e.tareaId,
      internas: e.internas,
      externas: e.externas,
      finEn: e.finEn
    };
  }

  /* ---------------- persistencia ---------------- */

  function serializar() {
    /* En reposo no hay nada que guardar: devolver null hace que quien
       llama borre la sesión en vez de dejar basura. */
    if (e.fase === "inactivo") return null;
    return JSON.parse(JSON.stringify(e));
  }

  /* Devuelve los eventos de lo que pasó mientras la app estuvo cerrada.
     El camino es el mismo que en marcha: se restaura y se hace un tic. */
  function restaurar(guardado, ahora) {
    if (!cfg) configurar(null);
    e = nuevoEstado();
    if (!guardado || typeof guardado !== "object") return [];

    var base = nuevoEstado();
    Object.keys(base).forEach(function (k) {
      if (typeof guardado[k] === typeof base[k] || (k === "tareaId" && guardado[k] != null)) {
        e[k] = guardado[k];
      }
    });

    if (e.fase === "inactivo") return [];

    /* Pausado: se queda exactamente donde lo dejaron, sin descontar el
       tiempo que la app estuvo cerrada. */
    if (e.pausadoEn) return [];

    if (corriendo() && ahora - e.finEn > CADUCIDAD_MS) {
      var caducada = e.fase;
      var cuando = e.finEn;
      e = nuevoEstado();
      return [{ tipo: "caducado", fase: caducada, en: cuando }];
    }

    return tic(ahora);
  }

  return {
    configurar: configurar,
    arrancar: arrancar,
    arrancarSiguiente: arrancarSiguiente,
    pausar: pausar,
    reanudar: reanudar,
    alternarPausa: alternarPausa,
    sumar: sumar,
    anular: anular,
    saltar: saltar,
    anotar: anotar,
    elegirTarea: elegirTarea,
    tic: tic,
    estado: instantanea,
    serializar: serializar,
    restaurar: restaurar,

    /* expuesto para las pruebas */
    _reiniciar: function () { e = nuevoEstado(); cfg = null; },
    _TOLERANCIA_MS: TOLERANCIA_MS,
    _CADUCIDAD_MS: CADUCIDAD_MS
  };
})();
