/* ============================================================
   TAREAS

   La lista del día, con la estimación en POMODOROS que pide el
   método. No es una app de tareas: no hay proyectos, etiquetas
   ni fechas. Solo lo que vas a hacer hoy y cuánto crees que
   cuesta, que es lo único que el método necesita para funcionar.

   Sin DOM: se prueba desde Node igual que el motor.
   ============================================================ */

window.Tareas = (function () {
  "use strict";

  var MAX_TEXTO = 120;
  var MAX_TAREAS = 200;

  /* El método dice: más de 5–7 pomodoros → pártela; menos de 1 →
     júntala con otras. La app avisa, no impide: es tu lista. */
  var AVISO_LARGA = 5;

  function normalizar(t) {
    return {
      id: String(t.id),
      texto: String(t.texto || "").slice(0, MAX_TEXTO),
      estimados: Math.max(1, Math.min(20, Math.round(Number(t.estimados) || 1))),
      hechos: Math.max(0, Math.round(Number(t.hechos) || 0)),
      internas: Math.max(0, Math.round(Number(t.internas) || 0)),
      externas: Math.max(0, Math.round(Number(t.externas) || 0)),
      hecha: !!t.hecha,
      activa: !!t.activa,
      creada: Number(t.creada) || 0
    };
  }

  function listar() {
    return Guardado.tareas().map(normalizar);
  }

  function guardar(lista) {
    Guardado.guardarTareas(lista.slice(0, MAX_TAREAS).map(normalizar));
  }

  function nuevoId() {
    return "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function crear(texto, estimados) {
    texto = String(texto || "").trim();
    if (!texto) return null;
    var lista = listar();
    var t = normalizar({
      id: nuevoId(),
      texto: texto,
      estimados: estimados,
      creada: Date.now()
    });
    /* La primera tarea de una lista vacía se activa sola: si no, la
       pantalla del temporizador te pide elegir tarea cuando solo hay una. */
    if (!lista.some(function (x) { return x.activa && !x.hecha; })) t.activa = true;
    lista.push(t);
    guardar(lista);
    return t;
  }

  function buscar(id) {
    return listar().filter(function (t) { return t.id === id; })[0] || null;
  }

  /* Solo una tarea activa a la vez: el método es «una cosa por pomodoro». */
  function activar(id) {
    var lista = listar();
    lista.forEach(function (t) { t.activa = (t.id === id && !t.hecha); });
    guardar(lista);
  }

  function activa() {
    return listar().filter(function (t) { return t.activa && !t.hecha; })[0] || null;
  }

  /* Ajustar la estimación sobre la marcha. Existe porque el método vive
     de eso: calculas 3, te salen 5, y el dato solo sirve si lo corriges
     en el momento en vez de borrar la tarea y crearla otra vez. */
  function cambiarEstimacion(id, delta) {
    var lista = listar();
    lista.forEach(function (t) {
      if (t.id === id) t.estimados = Math.max(1, Math.min(20, t.estimados + delta));
    });
    guardar(lista);
  }

  function editar(id, campos) {
    var lista = listar();
    lista.forEach(function (t) {
      if (t.id !== id) return;
      if (campos.texto !== undefined) t.texto = String(campos.texto).trim() || t.texto;
      if (campos.estimados !== undefined) t.estimados = campos.estimados;
    });
    guardar(lista);
  }

  /* Al dar una tarea por hecha se desactiva y pasa el turno a la
     siguiente pendiente. Quedarse sin tarea activa teniendo pendientes
     obliga a un toque extra justo cuando quieres arrancar el pomodoro. */
  function marcarHecha(id, hecha) {
    var lista = listar();
    var siguiente = null;
    lista.forEach(function (t) {
      if (t.id === id) { t.hecha = !!hecha; if (t.hecha) t.activa = false; }
    });
    if (!lista.some(function (t) { return t.activa && !t.hecha; })) {
      siguiente = lista.filter(function (t) { return !t.hecha; })[0];
      if (siguiente) siguiente.activa = true;
    }
    guardar(lista);
  }

  function borrar(id) {
    var lista = listar().filter(function (t) { return t.id !== id; });
    if (!lista.some(function (t) { return t.activa && !t.hecha; })) {
      var s = lista.filter(function (t) { return !t.hecha; })[0];
      if (s) s.activa = true;
    }
    guardar(lista);
  }

  function limpiarHechas() {
    guardar(listar().filter(function (t) { return !t.hecha; }));
  }

  function mover(id, delta) {
    var lista = listar();
    var i = lista.findIndex(function (t) { return t.id === id; });
    var j = i + delta;
    if (i < 0 || j < 0 || j >= lista.length) return;
    var tmp = lista[i]; lista[i] = lista[j]; lista[j] = tmp;
    guardar(lista);
  }

  /* Lo que se llama al sonar un pomodoro: se le apunta a la tarea que
     estaba activa, junto con las interrupciones que hubo dentro. */
  function apuntarPomodoro(id, internas, externas) {
    if (!id) return null;
    var lista = listar();
    var tocada = null;
    lista.forEach(function (t) {
      if (t.id !== id) return;
      t.hechos += 1;
      t.internas += Math.max(0, internas | 0);
      t.externas += Math.max(0, externas | 0);
      tocada = t;
    });
    if (tocada) guardar(lista);
    return tocada;
  }

  function quitarPomodoro(id) {
    if (!id) return;
    var lista = listar();
    lista.forEach(function (t) {
      if (t.id === id) t.hechos = Math.max(0, t.hechos - 1);
    });
    guardar(lista);
  }

  function resumen() {
    var lista = listar();
    var pendientes = lista.filter(function (t) { return !t.hecha; });
    return {
      total: lista.length,
      pendientes: pendientes.length,
      hechas: lista.length - pendientes.length,
      estimados: pendientes.reduce(function (a, t) { return a + t.estimados; }, 0),
      /* Lo que de verdad falta: lo estimado menos lo que ya se hizo. Una
         tarea de 8 con 6 hechos no son 8 pomodoros de trabajo por delante. */
      restantes: pendientes.reduce(function (a, t) {
        return a + Math.max(0, t.estimados - t.hechos);
      }, 0),
      hechos: lista.reduce(function (a, t) { return a + t.hechos; }, 0)
    };
  }

  return {
    listar: listar,
    crear: crear,
    buscar: buscar,
    activar: activar,
    activa: activa,
    editar: editar,
    cambiarEstimacion: cambiarEstimacion,
    marcarHecha: marcarHecha,
    borrar: borrar,
    limpiarHechas: limpiarHechas,
    mover: mover,
    apuntarPomodoro: apuntarPomodoro,
    quitarPomodoro: quitarPomodoro,
    resumen: resumen,
    AVISO_LARGA: AVISO_LARGA,
    MAX_TEXTO: MAX_TEXTO
  };
})();
