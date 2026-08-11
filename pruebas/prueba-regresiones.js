/* ============================================================
   PRUEBAS DE REGRESIÓN

   Un caso por cada error que ya se coló alguna vez —en esta app
   o en su hermana «Mi Entreno»—, para que no vuelva.

   No son pruebas «por si acaso»: cada bloque de aquí abajo
   corresponde a algo que estuvo roto de verdad y que costó
   encontrar. Si uno falla, no lo borres: ya pasó una vez.

   Uso:  node pruebas/prueba-regresiones.js
   ============================================================ */

const { chromium } = require("playwright");
const { servir, marcador } = require("./ayuda");

const M = marcador("pruebas de regresión");

/* Reloj gobernable desde la prueba: la app pregunta la hora con
   `Date.now()`, así que basta con desplazarla.

   El desplazamiento vive en sessionStorage y no en una variable, porque
   una de las pruebas RECARGA la página: si el salto se perdiera ahí, el
   reloj daría un brinco hacia atrás y la prueba mediría otra cosa.
   Todo entre try/catch porque otra prueba bloquea el almacenamiento a
   propósito, y el reloj no puede caerse por eso. */
const RELOJ = () => {
  const real = Date.now;
  const leer = () => { try { return Number(sessionStorage.getItem("__salto") || 0); } catch (e) { return 0; } };
  Object.defineProperty(window, "__salto", {
    get: leer,
    set: v => { try { sessionStorage.setItem("__salto", String(v)); } catch (e) {} }
  });
  Date.now = () => real() + leer();
};

const NOTIFICACIONES = () => {
  window.__notificaciones = 0;
  window.Notification = function () { window.__notificaciones++; };
  window.Notification.permission = "default";
  window.Notification.requestPermission = () => Promise.resolve("default");
};

(async () => {
  const sitio = await servir();
  const navegador = await chromium.launch();

  async function abrir(opciones) {
    opciones = opciones || {};
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on("pageerror", e => errores.push(e.message));
    pagina.on("console", m => { if (m.type() === "error") errores.push(m.text()); });
    await pagina.addInitScript(RELOJ);
    await pagina.addInitScript(NOTIFICACIONES);
    if (opciones.sinAlmacen) {
      await pagina.addInitScript(() => {
        const romper = () => { throw new Error("almacenamiento bloqueado"); };
        Object.defineProperty(Storage.prototype, "setItem", { value: romper });
        Object.defineProperty(Storage.prototype, "getItem", { value: romper });
      });
    }
    await pagina.goto(sitio.url + (opciones.hash || ""), { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section", { timeout: 5000 });
    return { contexto, pagina, errores };
  }

  const avanzar = (pagina, minutos) =>
    pagina.evaluate(m => { window.__salto += m * 60000; window.App.latir(); }, minutos);

  const estado = pagina => pagina.evaluate(() => window.Motor.estado(Date.now()));
  const hoy = pagina => pagina.evaluate(() => window.Guardado.dia());

  /* ============================================================
     1. `hidden` tiene que ganarle a cualquier `display` de clase
        Ya pasó en «Mi Entreno»: el temporizador quedó visible
        tapando la app entera, y jsdom no lo vio porque comprueba
        la propiedad, no el estilo calculado.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    const ocultos = await pagina.evaluate(() =>
      [...document.querySelectorAll("[hidden]")].map(el => ({
        id: el.id || el.className,
        display: getComputedStyle(el).display
      })));
    M.comprobar(ocultos.length >= 2, "debería haber varios elementos con hidden al arrancar");
    ocultos.forEach(o => M.igual(o.display, "none",
      "«" + o.id + "» lleva hidden y el CSS lo sigue pintando"));

    /* Y con una clase que declara display encima */
    const sigueOculto = await pagina.evaluate(() => {
      const p = document.getElementById("panelAjustes");
      p.hidden = true;
      return getComputedStyle(p).display;
    });
    M.igual(sigueOculto, "none", "la clase .panel-ajustes pisa al atributo hidden");
    await contexto.close();
  }

  /* ============================================================
     2. Las casillas se tienen que ver
        `appearance: none` en todos los controles las deja sin
        cuadro ni marca. Por eso el selector las excluye.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ hash: "#/tareas" });
    await pagina.fill("#tareaTexto", "Una tarea para la casilla");
    await pagina.click(".alta-tarea button[type=submit]");
    const caja = await pagina.evaluate(() => {
      const c = document.querySelector('.tarea input[type="checkbox"]');
      const e = getComputedStyle(c);
      const r = c.getBoundingClientRect();
      return { apariencia: e.appearance || e.webkitAppearance, ancho: r.width, alto: r.height };
    });
    M.comprobar(caja.apariencia !== "none",
      "la casilla tiene appearance:none y queda invisible (apariencia: " + caja.apariencia + ")");
    M.comprobar(caja.ancho >= 12 && caja.alto >= 12,
      "la casilla mide " + Math.round(caja.ancho) + "×" + Math.round(caja.alto) + " px");
    await contexto.close();
  }

  /* ============================================================
     3. Nunca `disabled` en un botón
        Deshabilitar un botón que tiene el foco lo mueve, y ese
        cambio de foco cancela cualquier desplazamiento suave en
        curso. Se usa aria-disabled, que informa sin tocar el foco.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    for (const h of ["#/", "#/tareas", "#/registro", "#/guia"]) {
      await pagina.evaluate(x => { location.hash = x; }, h);
      await pagina.waitForTimeout(50);
      const n = await pagina.evaluate(() => document.querySelectorAll("button[disabled]").length);
      M.igual(n, 0, "en " + h + " hay botones con el atributo disabled");
    }
    await contexto.close();
  }

  /* ============================================================
     4. Ids únicos en el DOM vivo, no solo en el HTML de partida
        Las vistas se pintan con innerHTML: es fácil repetir un id
        entre dos plantillas y que getElementById devuelva el otro.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    for (const h of ["#/", "#/tareas", "#/registro", "#/guia"]) {
      await pagina.evaluate(x => { location.hash = x; }, h);
      await pagina.waitForTimeout(50);
      await pagina.click("#btnAjustes");
      await pagina.waitForTimeout(50);
      const repetidos = await pagina.evaluate(() => {
        const ids = [...document.querySelectorAll("[id]")].map(e => e.id);
        return ids.filter((x, i) => ids.indexOf(x) !== i);
      });
      M.igual(repetidos.join(","), "", "ids repetidos en " + h + " con los ajustes abiertos");
      await pagina.click("#btnAjustes");
    }
    await contexto.close();
  }

  /* ============================================================
     5. Recargar a mitad de pomodoro no lo pierde
        Sin esto, cerrar la pestaña sin querer cuesta 25 minutos.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 7);
    const antes = await estado(pagina);
    M.igual(antes.fase, "enfoque", "el pomodoro está corriendo antes de recargar");

    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section");
    const despues = await estado(pagina);
    M.igual(despues.fase, "enfoque", "tras recargar sigue el mismo pomodoro");
    /* El reloj se reinicia con la recarga (el salto vive en la página), así
       que lo que se comprueba es que el motor lo situó por marca de tiempo. */
    M.comprobar(Math.abs(despues.restanteMs - 18 * 60000) < 60000,
      "tras recargar quedan ~18 min, no " + Math.round(despues.restanteMs / 60000) + " min");
    await contexto.close();
  }

  /* ============================================================
     6. Un pomodoro anulado no cuenta, ni ahora ni luego
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 20);
    await pagina.click('[data-accion="anular"]');
    M.igual((await hoy(pagina)).pomodoros, 0, "el pomodoro anulado no se registra");
    await avanzar(pagina, 30);
    M.igual((await hoy(pagina)).pomodoros, 0, "y no reaparece media hora después");
    M.igual((await estado(pagina)).fase, "inactivo", "la app queda en reposo");
    await contexto.close();
  }

  /* ============================================================
     7. Saltar el descanso salta el descanso
        Estuvo al revés: con el encadenado apagado, el descanso
        queda EN ESPERA, y «Saltar» lo arrancaba en vez de saltarlo.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.evaluate(() => {
      const p = window.Guardado.prefs();
      p.autoDescanso = false;
      window.Guardado.guardarPrefs(p);
      location.reload();
    });
    await pagina.waitForSelector("#contenido section");
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 26);
    M.igual((await estado(pagina)).proxima, "corto", "queda el descanso en espera");
    await pagina.click('[data-accion="saltar"]');
    const e = await estado(pagina);
    M.igual(e.fase, "espera", "saltar no arranca nada por su cuenta");
    M.igual(e.proxima, "enfoque", "y lo siguiente es el pomodoro, no el descanso saltado");
    await contexto.close();
  }

  /* ============================================================
     8. El descanso no cuenta como pomodoro
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 26);
    M.igual((await hoy(pagina)).pomodoros, 1, "el pomodoro cuenta");
    await avanzar(pagina, 6);
    M.igual((await hoy(pagina)).pomodoros, 1, "el descanso NO suma otro");
    await contexto.close();
  }

  /* ============================================================
     9. El título de la pestaña dice la verdad
        Es el único sitio donde se ve la cuenta con la app de fondo.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    M.igual(await pagina.title(), "Kairós", "en reposo el título es solo el nombre");
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 1);
    M.comprobar(/^\d+:\d\d/.test(await pagina.title()),
      "corriendo, el título empieza por la cuenta atrás: «" + (await pagina.title()) + "»");
    await pagina.click('[data-accion="anular"]');
    await pagina.waitForTimeout(320);
    M.igual(await pagina.title(), "Kairós", "al anular el título vuelve a su sitio");
    await contexto.close();
  }

  /* ============================================================
     10. El espacio dentro de un campo es un espacio
         Secuestrar la barra espaciadora es cómodo hasta que
         escribes «dos palabras» y se te arranca un pomodoro.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ hash: "#/tareas" });
    await pagina.click("#tareaTexto");
    await pagina.keyboard.type("dos palabras");
    M.igual(await pagina.inputValue("#tareaTexto"), "dos palabras",
      "el espacio se escribe en el campo");
    M.igual((await estado(pagina)).fase, "inactivo",
      "y no arranca el temporizador");
    await contexto.close();
  }

  /* ============================================================
     11. Abrir en cualquier ruta funciona; una inventada, también
     ============================================================ */
  {
    for (const h of ["", "#/", "#/tareas", "#/registro", "#/guia", "#/pamplinas"]) {
      const { contexto, pagina, errores } = await abrir({ hash: h });
      const texto = await pagina.textContent("#contenido");
      M.comprobar(texto.trim().length > 40, "abrir en «" + h + "» deja la app en blanco");
      M.igual(errores.length, 0, "abrir en «" + h + "» da errores: " + errores.join(" | "));
      if (h === "#/pamplinas") {
        M.igual(await pagina.evaluate(() => location.hash), "#/",
          "una ruta inventada tiene que llevar al temporizador");
      }
      await contexto.close();
    }
  }

  /* ============================================================
     12. Sin poder guardar (modo privado) la app sigue funcionando
     ============================================================ */
  {
    const { contexto, pagina, errores } = await abrir({ sinAlmacen: true });
    const texto = await pagina.textContent("#contenido");
    M.comprobar(/Listo para empezar/.test(texto),
      "con el almacenamiento bloqueado la app no arranca");
    await pagina.click('[data-accion="empezar"]');
    M.igual((await estado(pagina)).fase, "enfoque",
      "y el temporizador tiene que funcionar igual, aunque no se guarde nada");
    M.igual(errores.length, 0, "sin almacén se cuelan errores: " + errores.join(" | "));
    await contexto.close();
  }

  /* ============================================================
     13. No se notifica sin permiso ni estando delante
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 26);
    M.igual(await pagina.evaluate(() => window.__notificaciones), 0,
      "se creó una notificación sin permiso concedido");
    await contexto.close();
  }

  /* ============================================================
     14. El anillo nunca da más de una vuelta
         `+5 min` alarga la fase; si no se alargara también la
         duración, la fracción pasaría de 1 y el anillo se
         invertiría.
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    for (let i = 0; i < 8; i++) await pagina.click('[data-accion="mas"]');
    const e = await estado(pagina);
    M.comprobar(e.fraccion >= 0 && e.fraccion <= 1,
      "la fracción del anillo se salió de [0,1]: " + e.fraccion);
    const desfase = await pagina.getAttribute("#anillo", "stroke-dashoffset");
    M.comprobar(parseFloat(desfase) >= 0 && parseFloat(desfase) <= 282.8,
      "el desfase del anillo es imposible: " + desfase);
    await contexto.close();
  }

  /* ============================================================
     15. Cambiar de tema no toca el pomodoro en curso
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 5);
    await pagina.click("#btnAjustes");
    await pagina.click('[data-tema="claro"]');
    await pagina.click("#btnAjustes");
    const e = await estado(pagina);
    M.igual(e.fase, "enfoque", "cambiar de tema paró el pomodoro");
    M.comprobar(Math.abs(e.restanteMs - 20 * 60000) < 2000,
      "cambiar de tema movió el reloj: quedan " + Math.round(e.restanteMs / 60000) + " min");
    await contexto.close();
  }

  /* ============================================================
     16. Cambiar las duraciones no corta el pomodoro en marcha
     ============================================================ */
  {
    const { contexto, pagina } = await abrir();
    await pagina.click('[data-accion="empezar"]');
    await avanzar(pagina, 20);
    await pagina.click("#btnAjustes");
    await pagina.click('[data-campo="enfoque"][data-delta="-1"]');   /* 25 → 20 */
    await pagina.click('[data-campo="enfoque"][data-delta="-1"]');   /* 20 → 15 */
    const e = await estado(pagina);
    M.igual(e.fase, "enfoque", "bajar la duración dio por terminado el pomodoro en curso");
    M.comprobar(e.restanteMs > 0, "y lo dejó sin tiempo restante");
    M.igual((await hoy(pagina)).pomodoros, 0, "peor: lo contó como hecho");
    await contexto.close();
  }

  /* ============================================================
     17. Un texto de tarea absurdo no rompe la maquetación
     ============================================================ */
  {
    const { contexto, pagina } = await abrir({ hash: "#/tareas" });
    await pagina.fill("#tareaTexto", "Supercalifragilisticoespialidoso".repeat(4));
    await pagina.click(".alta-tarea button[type=submit]");
    const desborde = await pagina.evaluate(() =>
      document.documentElement.scrollWidth - window.innerWidth);
    M.comprobar(desborde <= 1,
      "una palabra larguísima empuja la página " + desborde + " px a lo ancho");
    await contexto.close();
  }

  await navegador.close();
  await sitio.cerrar();
  M.informar("17 regresiones vigiladas");
})();
