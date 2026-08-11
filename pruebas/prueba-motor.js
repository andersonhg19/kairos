/* ============================================================
   PRUEBA DEL MOTOR

   El motor no toca el DOM ni lee el reloj: recibe `ahora` como
   argumento. Eso permite probar 25 minutos en un microsegundo y,
   sobre todo, probar lo que en un navegador es casi imposible de
   reproducir a mano: que la pestaña se congele 40 minutos, que
   el celular se duerma a mitad del descanso, que la app se cierre
   con un pomodoro corriendo.

   Sin dependencias. Uso:  node pruebas/prueba-motor.js
   ============================================================ */

const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");
global.window = {};

["assets/js/config.js", "assets/js/motor.js"].forEach(f => {
  const codigo = fs.readFileSync(path.join(RAIZ, f), "utf8");
  new Function("window", codigo)(global.window);
});

const M = window.Motor;
const S = 1000;
const MIN = 60 * S;
const T0 = 1700000000000;          /* una marca cualquiera, fija */

const errores = [];
let hechas = 0;

function comprobar(cond, msg) {
  hechas++;
  if (!cond) errores.push("FALLA: " + msg);
}

function igual(a, b, msg) {
  hechas++;
  if (a !== b) errores.push("FALLA: " + msg + "  (esperado " + b + ", llegó " + a + ")");
}

function casi(a, b, msg, margen) {
  hechas++;
  if (Math.abs(a - b) > (margen || 1)) {
    errores.push("FALLA: " + msg + "  (esperado ~" + b + ", llegó " + a + ")");
  }
}

const BASE = {
  enfoque: 25, corto: 5, largo: 15, cadaCuantos: 4, metaDiaria: 8,
  autoDescanso: false, autoEnfoque: false,
  sonido: true, vibrar: true, pantalla: false, tema: "oscuro", escala: 1
};

function nuevo(cambios) {
  M._reiniciar();
  M.configurar(Object.assign({}, BASE, cambios || {}));
  return M;
}

function tipos(eventos) { return eventos.map(e => e.tipo).join(","); }
function primero(eventos, tipo) { return eventos.filter(e => e.tipo === tipo)[0]; }

/* ============================================================
   1. Lo básico
   ============================================================ */
{
  nuevo();
  const e0 = M.estado(T0);
  igual(e0.fase, "inactivo", "arranca en reposo");
  igual(e0.restanteMs, 0, "en reposo no queda tiempo");
  igual(e0.enMarcha, false, "en reposo no está en marcha");
  igual(M.tic(T0 + 10 * MIN).length, 0, "en reposo el tic no produce eventos");
  igual(M.serializar(), null, "en reposo no hay nada que guardar");

  M.arrancar("enfoque", T0);
  const e1 = M.estado(T0);
  igual(e1.fase, "enfoque", "arranca el enfoque");
  igual(e1.restanteMs, 25 * MIN, "el enfoque dura lo configurado");
  igual(e1.fraccion, 0, "al empezar no se ha consumido nada");
  igual(e1.enMarcha, true, "está en marcha");

  const e2 = M.estado(T0 + 10 * MIN);
  igual(e2.restanteMs, 15 * MIN, "a los 10 minutos quedan 15");
  casi(e2.fraccion, 0.4, "a los 10 de 25 la fracción es 0,4", 0.001);
}

/* ============================================================
   2. El tiempo se mide con el reloj, no sumando tics
   Es LA razón de ser del motor: da igual cuándo llegue el tic.
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  /* Un solo tic tardísimo (pestaña de fondo, celular dormido) */
  M.tic(T0 + 3 * MIN);
  igual(M.estado(T0 + 3 * MIN).restanteMs, 22 * MIN,
    "un tic que llega tarde no adelanta ni atrasa el reloj");

  /* Mil tics seguidos tampoco lo mueven */
  for (let i = 0; i < 1000; i++) M.tic(T0 + 3 * MIN);
  igual(M.estado(T0 + 3 * MIN).restanteMs, 22 * MIN,
    "repetir el tic no consume tiempo");
}

/* ============================================================
   3. Fin de fase y qué toca después
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  igual(M.tic(T0 + 25 * MIN - 1).length, 0, "un milisegundo antes no ha terminado");

  const ev = M.tic(T0 + 25 * MIN);
  igual(tipos(ev), "faseTerminada", "al llegar al final termina la fase");
  const f = primero(ev, "faseTerminada");
  igual(f.fase, "enfoque", "la fase terminada es el enfoque");
  igual(f.proxima, "corto", "tras el primer pomodoro toca descanso corto");
  igual(f.duracionMs, 25 * MIN, "el evento lleva la duración real de la fase");
  igual(f.atrasoMs, 0, "sin atraso si el tic llega puntual");
  igual(M.estado(T0 + 25 * MIN).fase, "espera",
    "sin encadenado automático se queda esperando");
  igual(M.estado(T0 + 25 * MIN).proxima, "corto", "y sabe qué toca");
  igual(M.estado(T0 + 25 * MIN).completados, 1, "cuenta un pomodoro");
}

/* ============================================================
   4. La serie: descanso largo cada N pomodoros
   ============================================================ */
{
  nuevo({ autoDescanso: true, autoEnfoque: true });
  let t = T0;
  M.arrancar("enfoque", t);
  const proximas = [];
  /* Cuatro pomodoros seguidos, encadenando */
  for (let i = 0; i < 4; i++) {
    t += 25 * MIN;
    const ev = M.tic(t);
    proximas.push(primero(ev, "faseTerminada").proxima);
    /* y su descanso */
    t += (i === 3 ? 15 : 5) * MIN;
    M.tic(t);
  }
  igual(proximas.join(","), "corto,corto,corto,largo",
    "el descanso largo llega al cuarto pomodoro, no antes");
  igual(M.estado(t).completados, 0,
    "al terminar el descanso largo la serie vuelve a empezar");
  igual(M.estado(t).fase, "enfoque", "y encadena el siguiente pomodoro");
}

{
  nuevo({ cadaCuantos: 2, autoDescanso: true, autoEnfoque: true });
  let t = T0;
  M.arrancar("enfoque", t);
  t += 25 * MIN; M.tic(t);
  t += 5 * MIN;  M.tic(t);
  t += 25 * MIN;
  igual(primero(M.tic(t), "faseTerminada").proxima, "largo",
    "con cadaCuantos=2 el largo llega al segundo pomodoro");
}

/* ============================================================
   5. Encadenado: la fase siguiente empieza cuando terminó la
      anterior, no cuando llegó el tic
   ============================================================ */
{
  nuevo({ autoDescanso: true });
  M.arrancar("enfoque", T0);
  /* El tic llega 90 s tarde: dentro de tolerancia, así que encadena */
  const ev = M.tic(T0 + 25 * MIN + 90 * S);
  igual(tipos(ev), "faseTerminada,faseIniciada", "encadena el descanso");
  comprobar(primero(ev, "faseIniciada").automatica, "y consta como automático");
  igual(M.estado(T0 + 25 * MIN + 90 * S).restanteMs, 5 * MIN - 90 * S,
    "el descanso ya lleva 90 s corriendo: no se regala tiempo");
}

/* ============================================================
   6. Congelada de verdad: no se encadena a ciegas
      Si entre dos tics pasaron 40 minutos, la página estuvo
      congelada. Encadenar ahí inventaría descansos y pomodoros.
   ============================================================ */
{
  nuevo({ autoDescanso: true, autoEnfoque: true });
  M.arrancar("enfoque", T0);
  const ev = M.tic(T0 + 25 * MIN + 40 * MIN);
  igual(ev.filter(e => e.tipo === "faseTerminada").length, 1,
    "solo termina UNA fase, no cuatro seguidas");
  comprobar(!!primero(ev, "encadenadoOmitido"), "avisa de que no encadenó");
  igual(M.estado(T0 + 65 * MIN).fase, "espera", "queda esperando decisión");
  comprobar(primero(ev, "faseTerminada").atrasoMs > M._TOLERANCIA_MS,
    "el evento lleva el atraso para poder avisar de él");
}

/* ============================================================
   7. Pausa
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  M.pausar(T0 + 5 * MIN);
  igual(M.estado(T0 + 5 * MIN).pausado, true, "queda en pausa");
  igual(M.estado(T0 + 30 * MIN).restanteMs, 20 * MIN,
    "en pausa el tiempo no corre por mucho que pase el reloj");
  igual(M.tic(T0 + 90 * MIN).length, 0, "en pausa la fase no termina sola");

  M.reanudar(T0 + 30 * MIN);
  igual(M.estado(T0 + 30 * MIN).restanteMs, 20 * MIN, "al reanudar queda lo mismo");
  igual(M.estado(T0 + 35 * MIN).restanteMs, 15 * MIN, "y vuelve a correr");
  igual(M.tic(T0 + 50 * MIN - 1).length, 0,
    "todavía no ha terminado: la pausa corrió el final 25 minutos");
  igual(tipos(M.tic(T0 + 50 * MIN)), "faseTerminada",
    "y termina exactamente 25 minutos más tarde");
}

{
  nuevo();
  M.arrancar("enfoque", T0);
  M.alternarPausa(T0 + MIN);
  igual(M.estado(T0 + MIN).pausado, true, "alternar pausa pausa");
  M.alternarPausa(T0 + 2 * MIN);
  igual(M.estado(T0 + 2 * MIN).pausado, false, "y alternar otra vez reanuda");
  igual(M.pausar(T0 + 2 * MIN).length, 1, "se puede volver a pausar");
  igual(M.pausar(T0 + 2 * MIN).length, 0, "pausar dos veces no hace nada");
}

/* ============================================================
   8. Añadir minutos
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  M.sumar(5, T0 + 20 * MIN);
  igual(M.estado(T0 + 20 * MIN).restanteMs, 10 * MIN, "+5 min alarga lo que queda");
  igual(M.estado(T0 + 20 * MIN).duracionMs, 30 * MIN,
    "y también la duración total, o el anillo daría más de una vuelta");
  comprobar(M.estado(T0 + 20 * MIN).fraccion <= 1, "la fracción nunca pasa de 1");
  igual(M.sumar(5, T0).length, 1, "sumar devuelve su evento");
  nuevo();
  igual(M.sumar(5, T0).length, 0, "en reposo no se puede alargar nada");
}

/* ============================================================
   9. Anular: la regla del método
   ============================================================ */
{
  nuevo({ autoDescanso: true });
  M.arrancar("enfoque", T0);
  M.tic(T0 + 25 * MIN);          /* un pomodoro bueno */
  M.tic(T0 + 30 * MIN);          /* y su descanso */
  igual(M.estado(T0 + 30 * MIN).completados, 1, "va uno");

  M.arrancar("enfoque", T0 + 30 * MIN);
  const ev = M.anular();
  igual(tipos(ev), "anulado", "anular avisa de que se anuló");
  igual(M.estado(T0 + 40 * MIN).fase, "inactivo", "vuelve a reposo");
  igual(M.estado(T0 + 40 * MIN).completados, 1,
    "el pomodoro anulado NO cuenta, y los anteriores no se pierden");
  igual(M.tic(T0 + 90 * MIN).length, 0,
    "un pomodoro anulado no puede terminar más tarde por su cuenta");
  igual(M.anular().length, 0, "anular en reposo no hace nada");
}

/* ============================================================
   10. Saltar el descanso
   ============================================================ */
{
  nuevo();
  M.arrancar("corto", T0);
  const ev = M.saltar(T0 + MIN);
  igual(tipos(ev), "saltado", "el descanso se puede saltar");
  igual(M.estado(T0 + MIN).fase, "espera", "y deja esperando");
  igual(M.estado(T0 + MIN).proxima, "enfoque", "lo siguiente es un pomodoro");

  nuevo();
  M.arrancar("enfoque", T0);
  igual(M.saltar(T0 + MIN).length, 0,
    "un pomodoro NO se salta: o se termina o se anula");
  igual(M.estado(T0 + MIN).fase, "enfoque", "y sigue corriendo");

  /* El caso que de verdad ocurre: con el encadenado apagado el descanso
     nunca llega a arrancar, se queda en espera. Saltarlo desde ahí tiene
     que llevar al pomodoro, no arrancar el descanso que se quería saltar. */
  nuevo();
  M.arrancar("enfoque", T0);
  M.tic(T0 + 25 * MIN);
  igual(M.estado(T0 + 25 * MIN).proxima, "corto", "queda un descanso en espera");
  igual(tipos(M.saltar(T0 + 25 * MIN)), "saltado", "y se puede saltar desde ahí");
  igual(M.estado(T0 + 25 * MIN).proxima, "enfoque",
    "saltar un descanso en espera lleva al pomodoro, no lo arranca");
  igual(M.estado(T0 + 25 * MIN).fase, "espera", "sin arrancar nada por su cuenta");
  igual(M.saltar(T0 + 25 * MIN).length, 0,
    "y con un pomodoro en espera ya no hay nada que saltar");

  nuevo({ autoEnfoque: true });
  M.arrancar("largo", T0);
  M.saltar(T0 + MIN);
  igual(M.estado(T0 + MIN).fase, "enfoque",
    "saltar el largo con encadenado arranca el pomodoro");
  igual(M.estado(T0 + MIN).completados, 0, "y reinicia la serie igual que si hubiera terminado");
}

/* ============================================================
   11. Interrupciones
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  M.anotar("interna");
  M.anotar("interna");
  M.anotar("externa");
  igual(M.estado(T0).internas, 2, "cuenta las internas");
  igual(M.estado(T0).externas, 1, "cuenta las externas");
  igual(M.anotar("otra").length, 0, "no acepta clases inventadas");

  const f = primero(M.tic(T0 + 25 * MIN), "faseTerminada");
  igual(f.internas, 2, "el evento de fin lleva las internas");
  igual(f.externas, 1, "y las externas");

  M.arrancar("enfoque", T0 + 30 * MIN);
  igual(M.estado(T0 + 30 * MIN).internas, 0,
    "cada pomodoro empieza con el contador a cero");

  nuevo();
  M.arrancar("corto", T0);
  igual(M.anotar("interna").length, 0,
    "en el descanso no se anotan interrupciones: no hay nada que interrumpir");
}

/* ============================================================
   12. Tarea asociada
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0, "t-abc");
  igual(M.estado(T0).tareaId, "t-abc", "recuerda en qué tarea estás");
  igual(primero(M.tic(T0 + 25 * MIN), "faseTerminada").tareaId, "t-abc",
    "y el pomodoro terminado se le puede apuntar a ella");

  M.elegirTarea("t-otra");
  igual(M.estado(T0).tareaId, "t-otra", "se puede cambiar de tarea");
}

/* ============================================================
   13. Guardar y restaurar
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  M.anotar("externa");
  const guardado = M.serializar();
  comprobar(!!guardado, "hay algo que guardar mientras corre");

  nuevo();
  const ev = M.restaurar(guardado, T0 + 10 * MIN);
  igual(ev.length, 0, "restaurar a mitad de fase no produce eventos");
  igual(M.estado(T0 + 10 * MIN).fase, "enfoque", "sigue en el mismo pomodoro");
  igual(M.estado(T0 + 10 * MIN).restanteMs, 15 * MIN, "con el tiempo que le quedaba");
  igual(M.estado(T0 + 10 * MIN).externas, 1, "y con las interrupciones anotadas");
}

{
  /* Cerrada la app, la fase terminó por el camino */
  nuevo();
  M.arrancar("enfoque", T0);
  const guardado = M.serializar();

  nuevo();
  const ev = M.restaurar(guardado, T0 + 40 * MIN);
  const f = primero(ev, "faseTerminada");
  comprobar(!!f, "al volver, avisa de que el pomodoro terminó");
  igual(f.en, T0 + 25 * MIN, "y dice a qué hora exacta terminó");
  comprobar(f.atrasoMs > M._TOLERANCIA_MS, "marcado como atrasado, para poder preguntar");
  igual(M.estado(T0 + 40 * MIN).fase, "espera", "queda esperando, sin inventar descansos");
}

{
  /* Demasiado vieja: se descarta sin contar nada */
  nuevo();
  M.arrancar("enfoque", T0);
  const guardado = M.serializar();

  nuevo();
  const ev = M.restaurar(guardado, T0 + 26 * 60 * MIN);
  igual(tipos(ev), "caducado", "una sesión de ayer no se cuenta");
  igual(M.estado(T0).fase, "inactivo", "y se vuelve a reposo");
}

{
  /* Pausada: se conserva tal cual, aunque pasen días */
  nuevo();
  M.arrancar("enfoque", T0);
  M.pausar(T0 + 5 * MIN);
  const guardado = M.serializar();

  nuevo();
  M.restaurar(guardado, T0 + 3 * 24 * 60 * MIN);
  igual(M.estado(T0 + 3 * 24 * 60 * MIN).pausado, true, "sigue en pausa");
  igual(M.estado(T0 + 3 * 24 * 60 * MIN).restanteMs, 20 * MIN,
    "y con exactamente el tiempo que le quedaba");
}

{
  nuevo();
  igual(M.restaurar(null, T0).length, 0, "restaurar de la nada no rompe");
  igual(M.estado(T0).fase, "inactivo", "y deja el motor en reposo");
  igual(M.restaurar({ fase: "pamplinas", finEn: "hola" }, T0).length, 0,
    "restaurar basura tampoco rompe");
}

/* ============================================================
   14. Configuración: se recorta a lo posible
   ============================================================ */
{
  nuevo({ enfoque: 9999, corto: -5, largo: 0, cadaCuantos: 99 });
  M.arrancar("enfoque", T0);
  igual(M.estado(T0).restanteMs, window.LIMITES.enfoque.max * MIN,
    "un enfoque absurdo se recorta al máximo");
  igual(M.estado(T0).cadaCuantos, window.LIMITES.cadaCuantos.max,
    "y la serie también");

  nuevo({ corto: -5 });
  M.arrancar("corto", T0);
  igual(M.estado(T0).restanteMs, window.LIMITES.corto.min * MIN,
    "un descanso negativo se recorta al mínimo, nunca a cero");

  nuevo({ enfoque: "veinticinco" });
  M.arrancar("enfoque", T0);
  igual(M.estado(T0).restanteMs, window.POR_DEFECTO.enfoque * MIN,
    "un valor que no es número cae al de fábrica");
}

/* ============================================================
   15. Cambiar duraciones a mitad de fase
   ============================================================ */
{
  nuevo();
  M.arrancar("enfoque", T0);
  M.configurar(Object.assign({}, BASE, { enfoque: 5 }));
  igual(M.estado(T0 + MIN).restanteMs, 24 * MIN,
    "bajar la duración NO da por terminado el pomodoro en curso");
  igual(M.estado(T0 + MIN).fase, "enfoque", "que sigue siendo el mismo");
}

/* ============================================================
   16. Nunca un bucle infinito
   ============================================================ */
{
  nuevo({ autoDescanso: true, autoEnfoque: true });
  M.arrancar("enfoque", T0);
  const ev = M.tic(T0 + 365 * 24 * 60 * MIN);   /* un año después */
  comprobar(ev.length <= 3, "un salto de reloj enorme no encadena un año de pomodoros");
  igual(M.estado(T0).fase, "espera", "y deja la app en un estado sano");
}

/* ============================================================
   Resultado
   ============================================================ */
console.log("\nPRUEBA DEL MOTOR");
console.log("  " + hechas + " comprobaciones");
if (errores.length) {
  errores.forEach(e => console.error("  " + e));
  console.error("\n  " + errores.length + " fallos\n");
  process.exit(1);
}
console.log("  todo correcto\n");
