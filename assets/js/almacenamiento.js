/* ============================================================
   ALMACENAMIENTO LOCAL

   Lo ÚNICO que toca localStorage en toda la app. Si algún día se
   le pone servidor, solo cambia este archivo.

   Todo vive bajo una sola clave, en un solo JSON:
     { prefs, tareas, sesion, registro }

   `sesion` es el temporizador en curso. Se guarda para que cerrar
   la pestaña o bloquear el celular no pierda el pomodoro.
   ============================================================ */

window.Guardado = (function () {
  "use strict";

  var CLAVE = (window.APP && window.APP.clave) || "kairos-v1";

  /* Cuántos días de registro se conservan. Un año largo cabe de sobra
     en localStorage (unos 80 bytes por día) y permite ver la evolución. */
  var DIAS_REGISTRO = 500;

  function leerTodo() {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || {}; }
    catch (e) { return {}; }
  }

  function escribirTodo(datos) {
    try { localStorage.setItem(CLAVE, JSON.stringify(datos)); }
    catch (e) { /* modo privado o sin espacio: la app sigue funcionando */ }
  }

  function aFecha(d) {
    return d.getFullYear() + "-" +
           String(d.getMonth() + 1).padStart(2, "0") + "-" +
           String(d.getDate()).padStart(2, "0");
  }

  function hoy(ms) { return aFecha(ms ? new Date(ms) : new Date()); }

  /* Día ANTERIOR a una fecha "AAAA-MM-DD". Se construye con mediodía para
     que el cambio de horario de verano no lo desplace un día. */
  function diaAntes(fecha) {
    var p = fecha.split("-");
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
    d.setDate(d.getDate() - 1);
    return aFecha(d);
  }

  function diaVacio() {
    return { pomodoros: 0, segundos: 0, internas: 0, externas: 0 };
  }

  return {
    hoy: hoy,
    diaAntes: diaAntes,

    /* -------- preferencias -------- */
    prefs: function () {
      var p = leerTodo().prefs || {};
      var salida = {};
      Object.keys(window.POR_DEFECTO).forEach(function (k) {
        var esperado = typeof window.POR_DEFECTO[k];
        salida[k] = (typeof p[k] === esperado) ? p[k] : window.POR_DEFECTO[k];
      });
      /* Los números vienen del usuario: se recortan a su rango antes de
         entregarlos, para que nadie más tenga que desconfiar de ellos. */
      Object.keys(window.LIMITES).forEach(function (k) {
        var L = window.LIMITES[k];
        salida[k] = Math.max(L.min, Math.min(L.max, Math.round(salida[k])));
      });
      return salida;
    },

    guardarPrefs: function (p) {
      var d = leerTodo();
      d.prefs = p;
      escribirTodo(d);
    },

    /* -------- tareas -------- */
    tareas: function () {
      var t = leerTodo().tareas;
      return Array.isArray(t) ? t : [];
    },

    guardarTareas: function (lista) {
      var d = leerTodo();
      d.tareas = lista;
      escribirTodo(d);
    },

    /* -------- temporizador en curso -------- */
    sesion: function () { return leerTodo().sesion || null; },

    guardarSesion: function (s) {
      var d = leerTodo();
      if (s) d.sesion = s; else delete d.sesion;
      escribirTodo(d);
    },

    /* -------- registro diario --------
       La unidad es el DÍA, con la fecha del momento en que SONÓ el
       pomodoro. Un pomodoro que empieza a las 23:50 y termina a las
       00:15 cuenta para el día nuevo: es cuando quedó hecho. */
    registro: function () { return leerTodo().registro || {}; },

    dia: function (fecha) {
      var r = leerTodo().registro || {};
      return Object.assign(diaVacio(), r[fecha || hoy()] || {});
    },

    anotarPomodoro: function (segundos, fechaMs) {
      var d = leerTodo();
      var f = hoy(fechaMs);
      d.registro = d.registro || {};
      var dia = Object.assign(diaVacio(), d.registro[f] || {});
      dia.pomodoros += 1;
      dia.segundos += Math.max(0, Math.round(segundos));
      d.registro[f] = dia;
      podar(d);
      escribirTodo(d);
      return dia;
    },

    /* Deshacer el último pomodoro contado: existe porque la app pregunta
       antes de dar por bueno un pomodoro que terminó estando cerrada, y
       porque equivocarse contando es peor que no contar. */
    quitarPomodoro: function (segundos, fechaMs) {
      var d = leerTodo();
      var f = hoy(fechaMs);
      d.registro = d.registro || {};
      var dia = Object.assign(diaVacio(), d.registro[f] || {});
      dia.pomodoros = Math.max(0, dia.pomodoros - 1);
      dia.segundos = Math.max(0, dia.segundos - Math.max(0, Math.round(segundos)));
      d.registro[f] = dia;
      escribirTodo(d);
      return dia;
    },

    anotarInterrupciones: function (internas, externas, fechaMs) {
      if (!internas && !externas) return;
      var d = leerTodo();
      var f = hoy(fechaMs);
      d.registro = d.registro || {};
      var dia = Object.assign(diaVacio(), d.registro[f] || {});
      dia.internas += Math.max(0, internas | 0);
      dia.externas += Math.max(0, externas | 0);
      d.registro[f] = dia;
      podar(d);
      escribirTodo(d);
    },

    /* Los últimos N días, del más antiguo al más reciente, sin huecos:
       los días sin nada salen en cero para que el gráfico no mienta. */
    ultimosDias: function (n) {
      var r = leerTodo().registro || {};
      var salida = [];
      var f = hoy();
      for (var i = 0; i < n; i++) {
        salida.unshift(Object.assign({ fecha: f }, diaVacio(), r[f] || {}));
        f = diaAntes(f);
      }
      return salida;
    },

    /* Días seguidos con al menos un pomodoro, contando hacia atrás.
       Hoy sin pomodoros NO rompe la racha (el día no ha terminado);
       ayer sin pomodoros, sí. */
    racha: function () {
      var r = leerTodo().registro || {};
      var f = hoy();
      var n = 0;
      if (!(r[f] && r[f].pomodoros > 0)) f = diaAntes(f);
      while (r[f] && r[f].pomodoros > 0) { n++; f = diaAntes(f); }
      return n;
    },

    /* -------- transparencia -------- */
    resumen: function () {
      var d = leerTodo();
      var bytes = 0;
      try { bytes = (localStorage.getItem(CLAVE) || "").length; } catch (e) {}
      var total = 0;
      Object.values(d.registro || {}).forEach(function (x) { total += x.pomodoros || 0; });
      return {
        tareas: (d.tareas || []).length,
        dias: Object.keys(d.registro || {}).length,
        pomodoros: total,
        bytes: bytes,
        disponible: (function () {
          try { localStorage.setItem("__k", "1"); localStorage.removeItem("__k"); return true; }
          catch (e) { return false; }
        })()
      };
    },

    /* Todos los días con algo registrado, del más antiguo al más
       reciente. Para los totales y para el CSV. */
    todosLosDias: function () {
      var r = leerTodo().registro || {};
      return Object.keys(r).sort().map(function (f) {
        return Object.assign({ fecha: f }, diaVacio(), r[f]);
      });
    },

    totales: function () {
      var t = { pomodoros: 0, segundos: 0, internas: 0, externas: 0, dias: 0, mes: 0, segundosMes: 0 };
      var mes = hoy().slice(0, 7);
      this.todosLosDias().forEach(function (d) {
        t.pomodoros += d.pomodoros;
        t.segundos += d.segundos;
        t.internas += d.internas;
        t.externas += d.externas;
        if (d.pomodoros > 0) t.dias++;
        if (d.fecha.slice(0, 7) === mes) { t.mes += d.pomodoros; t.segundosMes += d.segundos; }
      });
      return t;
    },

    exportar: function () {
      return JSON.stringify({
        app: "Kairós",
        version: window.VERSION_APP,
        exportado: new Date().toISOString(),
        datos: leerTodo()
      }, null, 2);
    },

    /* El registro en CSV, para abrirlo en una hoja de cálculo. El JSON
       sirve para volver a cargarlo aquí; el CSV, para mirarlo fuera. */
    exportarCsv: function () {
      var lineas = ["fecha,pomodoros,minutos,interrupciones_propias,interrupciones_externas"];
      this.todosLosDias().forEach(function (d) {
        lineas.push([d.fecha, d.pomodoros, Math.round(d.segundos / 60),
                     d.internas, d.externas].join(","));
      });
      return lineas.join("\r\n");
    },

    /* Cargar una copia descargada antes. Devuelve un texto explicando qué
       pasó: importar es irreversible y hay que poder decirlo con
       palabras, no con un booleano.

       Se valida la FORMA, no solo que sea JSON: un archivo cualquiera
       parsea bien y dejaría la app con basura dentro. */
    importar: function (texto) {
      var raiz;
      try { raiz = JSON.parse(texto); }
      catch (e) { return { ok: false, mensaje: "Ese archivo no es una copia de Kairós: no es JSON." }; }

      var datos = (raiz && raiz.datos) ? raiz.datos : raiz;
      if (!datos || typeof datos !== "object" || Array.isArray(datos)) {
        return { ok: false, mensaje: "Ese archivo no tiene la forma de una copia de Kairós." };
      }
      var tieneAlgo = ["prefs", "tareas", "registro", "sesion"]
        .some(function (k) { return datos[k] !== undefined; });
      if (!tieneAlgo) {
        return { ok: false, mensaje: "En ese archivo no hay ni tareas ni registro de Kairós." };
      }
      if (datos.tareas !== undefined && !Array.isArray(datos.tareas)) {
        return { ok: false, mensaje: "La lista de tareas de esa copia está dañada." };
      }
      if (datos.registro !== undefined &&
          (typeof datos.registro !== "object" || Array.isArray(datos.registro))) {
        return { ok: false, mensaje: "El registro de esa copia está dañado." };
      }

      var limpio = {};
      ["prefs", "tareas", "registro"].forEach(function (k) {
        if (datos[k] !== undefined) limpio[k] = datos[k];
      });
      escribirTodo(limpio);

      var dias = Object.keys(limpio.registro || {}).length;
      var tareas = (limpio.tareas || []).length;
      return {
        ok: true,
        mensaje: "Copia cargada: " + tareas + " tareas y " + dias + " días de registro."
      };
    },

    borrarTodo: function () { try { localStorage.removeItem(CLAVE); } catch (e) {} }
  };

  function podar(d) {
    var claves = Object.keys(d.registro || {});
    if (claves.length <= DIAS_REGISTRO) return;
    claves.sort();
    claves.slice(0, claves.length - DIAS_REGISTRO)
          .forEach(function (k) { delete d.registro[k]; });
  }
})();
