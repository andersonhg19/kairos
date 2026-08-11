/* ============================================================
   PRUEBA DE HUMO

   Carga la app entera en un DOM simulado (jsdom) y la usa como
   la usaría una persona: crea tareas, arranca el pomodoro, lo
   pausa, anota interrupciones, lo termina, mira el registro,
   cambia los ajustes.

   El truco que hace esto posible: se sustituye `Date.now` por un
   reloj de mentira. Así un pomodoro de 25 minutos se completa de
   verdad —con su registro, su tarea y su descanso encadenado—
   en un milisegundo.

   Uso:  npm install   (una sola vez)
         node pruebas/prueba-humo.js
   ============================================================ */

const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const RAIZ = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");

const errores = [];
let hechas = 0;
let pantallas = 0;

function comprobar(cond, msg) {
  hechas++;
  if (!cond) errores.push("FALLA: " + msg);
}
function igual(a, b, msg) {
  hechas++;
  if (a !== b) errores.push("FALLA: " + msg + "  (esperado " + b + ", llegó " + a + ")");
}

const dom = new JSDOM(html, {
  url: "http://localhost/index.html",
  runScripts: "outside-only",
  pretendToBeVisual: true
});
const { window } = dom;
const doc = window.document;

/* jsdom todavía está «cargando» cuando devuelve el control, así que la
   app se engancha a DOMContentLoaded igual que en un navegador de verdad.
   Se espera a ese evento en vez de llamar a `iniciar()` a mano: probar el
   arranque real es justo lo que aquí interesa. */
function documentoListo() {
  if (doc.readyState !== "loading") return Promise.resolve();
  return new Promise(r => window.addEventListener("DOMContentLoaded", r, { once: true }));
}

window.addEventListener("error", e => errores.push("window.onerror: " + e.message));

/* ---------- APIs que la app usa y jsdom no trae ---------- */
const dicho = [];
window.speechSynthesis = {
  getVoices: () => [{ lang: "es-CO", name: "prueba" }],
  speak(f) { dicho.push(f.text); },
  cancel() {},
  addEventListener() {}
};
window.SpeechSynthesisUtterance = function (t) { this.text = t; };
window.navigator.vibrate = () => true;
window.scrollTo = () => {};
/* jsdom no dibuja: sin este tope, el icono de alarma de la pestaña
   ensucia la salida con un «not implemented» por cada aviso. */
window.HTMLCanvasElement.prototype.getContext = () => null;
let confirmaciones = 0;
let respuestaConfirm = true;
window.confirm = () => { confirmaciones++; return respuestaConfirm; };

/* ---------- el reloj de mentira ---------- */
const T0 = Date.UTC(2026, 7, 11, 9, 0, 0);   /* 11 de agosto de 2026, 9:00 */
let ahora = T0;
const RealDate = window.Date;
window.Date.now = () => ahora;
function avanzar(minutos) { ahora += minutos * 60000; }
function latir() { window.App.latir(); }

/* ---------- se cargan los scripts que declara el propio HTML ---------- */
const SCRIPTS = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
comprobar(SCRIPTS.length >= 5, "index.html debería declarar al menos 5 scripts");
for (const f of SCRIPTS) {
  try { window.eval(fs.readFileSync(path.join(RAIZ, f), "utf8")); }
  catch (e) { errores.push("FALLA: al cargar " + f + ": " + e.message); }
}

function ir(hash) {
  window.location.hash = hash;
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  pantallas++;
}
function texto() { return doc.getElementById("contenido").textContent; }
function $(sel) { return doc.querySelector(sel); }
function $$(sel) { return [...doc.querySelectorAll(sel)]; }
function pulsar(sel) {
  const b = $(sel);
  if (!b) { errores.push("FALLA: no existe el botón " + sel); return false; }
  b.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  return true;
}

/* Deja el temporizador en reposo antes de una prueba que necesita partir
   de ahí. No es una comprobación: es montar el escenario. */
function aReposo() {
  window.Motor.anular();
  window.Guardado.guardarSesion(null);
  window.App.pintar();
}

documentoListo().then(principal).then(informar);

function principal() {

/* ============================================================
   1. Arranque
   ============================================================ */
comprobar(!!window.Motor, "no se cargó el motor");
comprobar(!!window.Tareas, "no se cargó tareas.js");
comprobar(!!window.Guardado, "no se cargó almacenamiento.js");
comprobar($("#panelAjustes").hidden, "el panel de ajustes debe arrancar oculto");
comprobar($("#banderin").hidden, "el banderín debe arrancar oculto");
igual(window.location.hash, "#/", "la app arranca en el temporizador");
pantallas++;

comprobar(/Listo para empezar/.test(texto()), "la pantalla inicial invita a empezar");
igual($("#relojNumero").textContent, "25:00", "el reloj en reposo muestra la duración del pomodoro");
comprobar(/Sin tarea elegida/.test(texto()), "sin tareas, lo dice");
igual($$(".pestana").length, 4, "hay 4 pestañas");
igual($('.pestana[aria-current="page"]').dataset.vista, "temporizador",
  "la pestaña activa es la del temporizador");

/* ============================================================
   2. Rutas
   ============================================================ */
["#/tareas", "#/registro", "#/guia", "#/"].forEach(h => {
  ir(h);
  comprobar(texto().trim().length > 40, "la ruta " + h + " pinta algo");
});

ir("#/tareas");
comprobar(/Tareas de hoy/.test(texto()), "la vista de tareas tiene su título");
ir("#/registro");
comprobar(/Registro/.test(texto()) && /Constancia/.test(texto()), "el registro está completo");
ir("#/guia");
window.GUIA.forEach(s => comprobar(texto().includes(s.titulo),
  "la guía no muestra la sección «" + s.titulo + "»"));

/* Ruta inventada: al temporizador, sin pantalla en blanco */
window.location.hash = "#/lo-que-sea";
window.dispatchEvent(new window.HashChangeEvent("hashchange"));
igual(window.location.hash, "#/", "una ruta inventada devuelve al temporizador");
pantallas++;

/* ============================================================
   3. Tareas
   ============================================================ */
ir("#/tareas");
comprobar(/Todavía no hay tareas/.test(texto()), "la lista vacía se explica");

function crearTarea(t, n) {
  $("#tareaTexto").value = t;
  $("#tareaEstimados").value = String(n);
  $("#altaTarea").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}

crearTarea("Escribir el informe", 3);
igual($$(".tarea").length, 1, "la tarea se añadió");
comprobar(/Escribir el informe/.test(texto()), "y se ve su texto");
igual($(".tarea").dataset.activa, "si", "la primera tarea queda activa sola");
igual($("#tareaTexto").value, "", "el campo se vacía tras añadir");

crearTarea("Responder correos", 1);
crearTarea("Preparar la reunión", 8);
igual($$(".tarea").length, 3, "hay tres tareas");
igual($$('.tarea[data-activa="si"]').length, 1, "solo una está activa");
comprobar(/más de 5 pomodoros/.test(texto()),
  "avisa de que una tarea de 8 pomodoros hay que partirla");

/* Cambiar de tarea activa */
const segunda = $$(".tarea")[1];
segunda.querySelector('[data-accion="activar"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
igual($$(".tarea")[1].dataset.activa, "si", "se puede cambiar la tarea activa");
igual($$('.tarea[data-activa="si"]').length, 1, "y sigue habiendo solo una");

/* Corregir la estimación sobre la marcha */
const estimadosAntes = window.Tareas.listar()[0].estimados;
$$(".tarea")[0].querySelector('[data-accion="masEst"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
igual(window.Tareas.listar()[0].estimados, estimadosAntes + 1, "se puede subir la estimación");
$$(".tarea")[0].querySelector('[data-accion="menosEst"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
igual(window.Tareas.listar()[0].estimados, estimadosAntes, "y bajarla");
for (let i = 0; i < 30; i++) {
  $$(".tarea")[0].querySelector('[data-accion="menosEst"]')
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
}
igual(window.Tareas.listar()[0].estimados, 1, "pero nunca por debajo de 1 pomodoro");
for (let i = 0; i < 2; i++) {
  $$(".tarea")[0].querySelector('[data-accion="masEst"]')
    .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
}

comprobar(/terminas a las \d+:\d\d/.test(texto()),
  "la lista debería decir a qué hora terminarías");

/* Reordenar */
const antes = $$(".tarea-texto").map(x => x.textContent);
$$(".tarea")[2].querySelector('[data-accion="subir"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
const despues = $$(".tarea-texto").map(x => x.textContent);
comprobar(antes[2] === despues[1], "la tarea sube de posición");

/* Marcar hecha: pasa el turno a otra */
const casilla = $$(".tarea")[1].querySelector('input[data-accion="hecha"]');
const idHecha = casilla.closest(".tarea").dataset.id;
casilla.checked = true;
casilla.dispatchEvent(new window.Event("change", { bubbles: true }));
igual($$('.tarea[data-hecha="si"]').length, 1, "queda marcada como hecha");
igual($$('.tarea[data-activa="si"]').length, 1, "y otra toma el relevo");
comprobar(window.Tareas.activa().id !== idHecha, "la activa ya no es la que se dio por hecha");

/* Texto peligroso: no debe inyectar HTML */
crearTarea('<img src=x onerror="window.roto=1">', 1);
igual($$("#contenido img").length, 0, "el texto de una tarea no puede meter etiquetas");
comprobar(!window.roto, "ni ejecutar nada");
window.Tareas.listar().filter(t => t.texto.includes("img")).forEach(t => window.Tareas.borrar(t.id));

/* Borrar */
const cuantas = $$(".tarea").length;
window.App.pintar();
$$(".tarea")[0].querySelector('[data-accion="borrar"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
comprobar($$(".tarea").length < cuantas, "la tarea se borra");

/* Limpiar hechas */
pulsar('[data-accion="limpiar"]');
igual($$('.tarea[data-hecha="si"]').length, 0, "se quitan las hechas de un golpe");

/* ============================================================
   4. Un pomodoro completo
   ============================================================ */
ir("#/");
const tareaActiva = window.Tareas.activa();
comprobar(!!tareaActiva, "hay una tarea activa antes de empezar");
comprobar(texto().includes(tareaActiva.texto), "la pantalla dice en qué estás");

pulsar('[data-accion="empezar"]');
igual($(".pantalla").dataset.fase, "enfoque", "empieza el enfoque");
igual($("#relojNumero").textContent, "25:00", "el reloj marca 25:00");
comprobar(/ENFOQUE/.test($(".fase-nombre").textContent.toUpperCase()), "la fase va escrita");

avanzar(1); latir();
igual($("#relojNumero").textContent, "24:00", "el reloj baja");
comprobar(doc.title.startsWith("24:00"), "el título de la pestaña también lleva la cuenta");

/* Interrupciones */
pulsar('[data-accion="interna"]');
pulsar('[data-accion="interna"]');
pulsar('[data-accion="externa"]');
comprobar(/Yo mismo · 2/.test(texto()), "cuenta las interrupciones propias");
comprobar(/Alguien · 1/.test(texto()), "y las de fuera");

/* Apuntar lo que se te cruzó: el protocolo de Cirillo. Crea la tarea Y
   cuenta la interrupción interna, sin sacarte del pomodoro. */
const tareasAntes = window.Tareas.listar().length;
$("#apunteTexto").value = "Llamar al banco";
$("#apunte").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
igual(window.Tareas.listar().length, tareasAntes + 1, "lo apuntado se guarda como tarea");
comprobar(window.Tareas.listar().some(t => t.texto === "Llamar al banco"),
  "y con el texto que se escribió");
comprobar(/Yo mismo · 3/.test(texto()), "apuntar cuenta como interrupción interna");
igual(window.Motor.estado(ahora).fase, "enfoque", "y NO saca del pomodoro");
igual($("#apunteTexto").value, "", "el campo se vacía");

/* Pausa */
pulsar('[data-accion="pausa"]');
comprobar(/Reanudar/.test(texto()), "el botón pasa a Reanudar");
comprobar(/En pausa/.test(texto()), "y se dice que está en pausa");
avanzar(10); latir();
igual($("#relojNumero").textContent, "24:00", "en pausa el reloj no se mueve");
pulsar('[data-accion="pausa"]');
comprobar(/Pausar/.test(texto()), "vuelve a correr");

/* +5 min */
pulsar('[data-accion="mas"]');
igual($("#relojNumero").textContent, "29:00", "el botón +5 min alarga el pomodoro");

/* Hasta el final */
avanzar(30); latir();
igual(window.Guardado.dia().pomodoros, 1, "el pomodoro queda registrado");
igual(window.Guardado.dia().internas, 3, "y sus interrupciones internas (dos botones y un apunte)");
igual(window.Guardado.dia().externas, 1, "y las externas");
igual(window.Tareas.buscar(tareaActiva.id).hechos, 1, "se le apunta a la tarea que estaba activa");
comprobar(dicho.some(t => /Pomodoro terminado/i.test(t)),
  "la voz no anunció el final del pomodoro");
comprobar(dicho.some(t => /minutos/i.test(t)),
  "la voz debería decir cuánto dura el descanso");
igual($(".pantalla").dataset.fase, "corto",
  "el descanso corto arranca solo (viene activado de fábrica)");
comprobar($("#banderin").hidden, "sin atraso no hace falta banderín");

/* El descanso */
avanzar(6); latir();
igual(window.Motor.estado(ahora).fase, "espera", "el descanso termina y espera");
comprobar(/Toca enfoque/i.test(texto()) || /Empezar enfoque/i.test(texto()),
  "y ofrece empezar el siguiente pomodoro");
igual(window.Guardado.dia().pomodoros, 1, "el descanso no cuenta como pomodoro");

/* ============================================================
   5. Anular
   ============================================================ */
pulsar('[data-accion="empezar"]');
igual($(".pantalla").dataset.fase, "enfoque", "arranca el segundo pomodoro");
avanzar(3); latir();
pulsar('[data-accion="anular"]');
igual($(".pantalla").dataset.fase, "inactivo", "anular devuelve al reposo");
igual(window.Guardado.dia().pomodoros, 1, "el pomodoro anulado no cuenta");
avanzar(60); latir();
igual(window.Guardado.dia().pomodoros, 1, "y no aparece más tarde por su cuenta");

/* ============================================================
   6. Terminar en segundo plano: se pregunta antes de contar
   ============================================================ */
aReposo();
pulsar('[data-accion="empezar"]');
avanzar(40); latir();                     /* la pestaña estuvo congelada */
igual(window.Guardado.dia().pomodoros, 2, "se cuenta el pomodoro que sí terminó");
comprobar(!$("#banderin").hidden, "pero se avisa de que terminó sin mirar");
comprobar(/No contarlo/.test($("#banderinAcciones").textContent),
  "y se ofrece descontarlo");
$('#banderinAcciones [data-accion="descontar"]')
  .dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
igual(window.Guardado.dia().pomodoros, 1, "descontarlo lo quita del registro");
comprobar($("#banderin").hidden, "y cierra el aviso");

/* ============================================================
   7. Persistencia
   ============================================================ */
aReposo();
pulsar('[data-accion="empezar"]');
avanzar(2); latir();
const guardado = window.Guardado.sesion();
comprobar(!!guardado && guardado.fase === "enfoque",
  "el pomodoro en curso queda guardado por si se cierra la app");
pulsar('[data-accion="anular"]');
igual(window.Guardado.sesion(), null, "al anular no queda sesión colgada");

/* ============================================================
   8. Registro
   ============================================================ */
ir("#/registro");
comprobar(/1\s*pomodoros?/.test(texto()) || texto().includes("1"),
  "el registro muestra el pomodoro de hoy");
igual($$(".barra").length, 7, "el gráfico tiene 7 barras");
$$(".barra").forEach(b => comprobar(!!b.getAttribute("aria-label"),
  "cada barra debe describirse para el lector de pantalla"));
comprobar(/Constancia/.test(texto()), "hay racha");
comprobar(/Desde el principio/.test(texto()), "hay totales acumulados");

pulsar('[data-accion="dias30"]');
igual($$(".barra").length, 30, "se puede ver el mes entero");
igual($('[data-accion="dias30"]').getAttribute("aria-pressed"), "true", "y el rango queda marcado");
pulsar('[data-accion="dias7"]');
igual($$(".barra").length, 7, "y volver a la semana");

/* ============================================================
   9. Ajustes
   ============================================================ */
ir("#/");
pulsar("#btnAjustes");
comprobar(!$("#panelAjustes").hidden, "el panel se abre");
igual($("#btnAjustes").getAttribute("aria-expanded"), "true", "y lo dice a quien no lo ve");
igual($$("[data-preset]").length, window.PRESETS.length, "están todos los preajustes");
igual($$("[data-sonido]").length, window.SONIDOS.length, "están todos los sonidos");
igual($$(".fila-ajuste").length,
  window.CONTROLES_TIEMPO.length + window.CONTROLES_SONIDO.length,
  "faltan controles: los de tiempo y los de sonido");

/* Preajuste */
pulsar('[data-preset="hondo"]');
igual(window.Guardado.prefs().enfoque, 50, "el preajuste cambia la duración");
igual($('[data-preset="hondo"]').getAttribute("aria-pressed"), "true", "y queda marcado");
ir("#/");
igual($("#relojNumero").textContent, "50:00", "el reloj en reposo ya muestra la nueva");

/* ± */
pulsar("#btnAjustes");
pulsar('[data-campo="enfoque"][data-delta="-1"]');
igual(window.Guardado.prefs().enfoque, 45, "el botón − baja la duración");
for (let i = 0; i < 20; i++) pulsar('[data-campo="enfoque"][data-delta="-1"]');
igual(window.Guardado.prefs().enfoque, window.LIMITES.enfoque.min,
  "y no baja del mínimo por mucho que se insista");
pulsar('[data-preset="clasico"]');
igual(window.Guardado.prefs().enfoque, 25, "se vuelve al clásico");

/* Interruptores */
const chk = $("#chkAutoEnfoque");
chk.checked = true;
chk.dispatchEvent(new window.Event("change", { bubbles: true }));
igual(window.Guardado.prefs().autoEnfoque, true, "los interruptores se guardan");
chk.checked = false;
chk.dispatchEvent(new window.Event("change", { bubbles: true }));
igual(window.Guardado.prefs().autoEnfoque, false, "y se pueden apagar");

/* Temas y letra */
["claro", "maximo", "oscuro"].forEach(t => {
  pulsar('[data-tema="' + t + '"]');
  igual(doc.documentElement.getAttribute("data-tema"), t, "el tema " + t + " se aplica");
  igual(window.Guardado.prefs().tema, t, "y se guarda");
});
pulsar("#btnLetraMas");
comprobar(window.Guardado.prefs().escala > 1, "la letra crece");
comprobar(doc.documentElement.style.getPropertyValue("--escala").length > 0,
  "y el CSS se entera");
for (let i = 0; i < 20; i++) pulsar("#btnLetraMas");
comprobar(window.Guardado.prefs().escala <= 1.8, "pero tiene tope");
for (let i = 0; i < 20; i++) pulsar("#btnLetraMenos");
comprobar(window.Guardado.prefs().escala >= 0.9, "y suelo");

comprobar(/pomodoros en total/.test($("#resumenDatos").textContent),
  "los ajustes dicen qué hay guardado");
comprobar($("#versionApp").textContent.includes(window.VERSION_APP),
  "y qué versión es");

/* Escape cierra */
doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
comprobar($("#panelAjustes").hidden, "Escape cierra los ajustes");

/* ============================================================
   10. Teclado
   ============================================================ */
ir("#/");
aReposo();
doc.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
igual(window.Motor.estado(ahora).fase, "enfoque", "la barra espaciadora empieza");
doc.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
igual(window.Motor.estado(ahora).pausado, true, "y pausa");
doc.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
igual(window.Motor.estado(ahora).pausado, false, "y reanuda");
pulsar('[data-accion="anular"]');

/* Escribiendo en un campo, el espacio es un espacio */
ir("#/tareas");
const campo = $("#tareaTexto");
campo.value = "hola";
campo.dispatchEvent(new window.KeyboardEvent("keydown", { key: " ", bubbles: true }));
igual(window.Motor.estado(ahora).fase, "inactivo",
  "escribir un espacio en el campo NO arranca el temporizador");

/* ============================================================
   11. Sonido, copia de seguridad y CSV
   ============================================================ */
pulsar("#btnAjustes");
pulsar('[data-sonido="timbre"]');
igual(window.Guardado.prefs().sonidoClave, "timbre", "se puede elegir otro sonido");
igual($('[data-sonido="timbre"]').getAttribute("aria-pressed"), "true", "y queda marcado");

const volumenAntes = window.Guardado.prefs().volumen;
pulsar('[data-campo="volumen"][data-delta="-1"]');
comprobar(window.Guardado.prefs().volumen < volumenAntes, "el volumen baja");
for (let i = 0; i < 20; i++) pulsar('[data-campo="volumen"][data-delta="-1"]');
igual(window.Guardado.prefs().volumen, 0, "y llega a cero sin pasarse");
for (let i = 0; i < 20; i++) pulsar('[data-campo="volumen"][data-delta="1"]');
igual(window.Guardado.prefs().volumen, 100, "y sube hasta 100 sin pasarse");

const repeAntes = window.Guardado.prefs().repeticiones;
pulsar('[data-campo="repeticiones"][data-delta="1"]');
igual(window.Guardado.prefs().repeticiones, repeAntes + 1, "se pueden pedir más repeticiones");

const chkTic = $("#chkTicTac");
chkTic.checked = true;
chkTic.dispatchEvent(new window.Event("change", { bubbles: true }));
igual(window.Guardado.prefs().tictac, true, "el tic-tac se puede activar");
chkTic.checked = false;
chkTic.dispatchEvent(new window.Event("change", { bubbles: true }));

/* El CSV, tal como lo abriría una hoja de cálculo */
const csv = window.Guardado.exportarCsv().split("\r\n");
comprobar(csv[0].startsWith("fecha,pomodoros,minutos"), "la cabecera del CSV no es la esperada");
comprobar(csv.length >= 2, "el CSV debería traer al menos un día");
comprobar(/^\d{4}-\d\d-\d\d,\d+,\d+,\d+,\d+$/.test(csv[1]),
  "la fila del CSV está mal formada: " + csv[1]);

/* Cargar una copia: lo que no valida se rechaza sin tocar nada */
const copia = window.Guardado.exportar();
const antesDeImportar = window.Guardado.resumen().pomodoros;
comprobar(!window.Guardado.importar("esto no es json").ok, "un archivo cualquiera se rechaza");
comprobar(!window.Guardado.importar('{"hola":1}').ok, "un JSON sin datos de Kairós se rechaza");
comprobar(!window.Guardado.importar('{"datos":{"tareas":"no soy lista"}}').ok,
  "una copia con las tareas dañadas se rechaza");
igual(window.Guardado.resumen().pomodoros, antesDeImportar,
  "un rechazo no debe tocar lo que ya había");

window.Guardado.borrarTodo();
igual(window.Guardado.resumen().pomodoros, 0, "punto de partida limpio");
const r = window.Guardado.importar(copia);
comprobar(r.ok, "la copia buena tiene que cargarse: " + r.mensaje);
igual(window.Guardado.resumen().pomodoros, antesDeImportar, "y devolver los pomodoros");
comprobar(/tareas/.test(r.mensaje), "el mensaje dice qué se cargó");

/* ============================================================
   12. Borrar todo
   ============================================================ */
ir("#/");
pulsar("#btnAjustes");
respuestaConfirm = false;
pulsar("#btnBorrarDatos");
comprobar(window.Guardado.resumen().pomodoros > 0, "si dices que no, no se borra nada");
respuestaConfirm = true;
pulsar("#btnBorrarDatos");
igual(window.Guardado.resumen().pomodoros, 0, "si dices que sí, se borra el registro");
igual(window.Guardado.tareas().length, 0, "y las tareas");
igual(confirmaciones, 2, "siempre se pregunta antes de borrar");

}

/* ============================================================
   Resultado
   ============================================================ */
function informar() {
window.close();

console.log("\nPRUEBA DE HUMO");
console.log("  " + pantallas + " pantallas recorridas · " + hechas + " comprobaciones");
if (errores.length) {
  errores.forEach(e => console.error("  " + e));
  console.error("\n  " + errores.length + " fallos\n");
  process.exit(1);
}
console.log("  todo correcto\n");
}
