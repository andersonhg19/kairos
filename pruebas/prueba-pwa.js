/* ============================================================
   PRUEBA DE PWA, CONTRASTE Y ACCESIBILIDAD

   Tres cosas que solo se pueden comprobar con un navegador de
   verdad:

   · Que funciona SIN INTERNET. No basta con que exista un
     service worker: se corta la red y se recarga.
   · El CONTRASTE, medido por barrido. No veinte selectores
     elegidos a mano: TODO elemento que pinte texto, en las
     cuatro pantallas y los tres temas. Se exige AAA (7:1, o
     4,5:1 si la letra es grande).
   · Que cada control tenga nombre para quien no ve la pantalla.

   Uso:  node pruebas/prueba-pwa.js
   ============================================================ */

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { servir, contraste, marcador, RAIZ } = require("./ayuda");

const M = marcador("prueba de pwa, contraste y accesibilidad");

const VISTAS = [
  { clave: "temporizador", hash: "#/" },
  { clave: "tareas", hash: "#/tareas" },
  { clave: "registro", hash: "#/registro" },
  { clave: "guia", hash: "#/guia" },
  { clave: "ajustes", hash: "#/", ajustes: true }
];
const TEMAS = ["oscuro", "claro", "maximo"];

/* Datos para que ninguna pantalla salga vacía */
function semilla(tema) {
  const f = new Date();
  const clave = f.getFullYear() + "-" + String(f.getMonth() + 1).padStart(2, "0") +
                "-" + String(f.getDate()).padStart(2, "0");
  return JSON.stringify({
    prefs: { enfoque: 25, corto: 5, largo: 15, cadaCuantos: 4, metaDiaria: 8,
             autoDescanso: true, autoEnfoque: false, sonido: true, vibrar: true,
             pantalla: false, tema: tema, escala: 1 },
    tareas: [
      { id: "t1", texto: "Terminar el informe", estimados: 6, hechos: 2,
        internas: 1, externas: 2, hecha: false, activa: true, creada: Date.now() },
      { id: "t2", texto: "Revisar el presupuesto", estimados: 2, hechos: 2,
        internas: 0, externas: 0, hecha: true, activa: false, creada: Date.now() }
    ],
    registro: { [clave]: { pomodoros: 5, segundos: 7500, internas: 3, externas: 2 } }
  });
}

/* ---------- barrido de contraste, dentro del navegador ---------- */
const RECOGER_COLORES = () => {
  function fondoReal(el) {
    let n = el;
    while (n && n !== document.documentElement) {
      const c = getComputedStyle(n).backgroundColor;
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const p = m[1].split(",").map(x => parseFloat(x));
        if (p.length < 4 || p[3] > 0.95) return c;
      }
      n = n.parentElement;
    }
    return getComputedStyle(document.body).backgroundColor;
  }

  const salida = [];
  document.querySelectorAll("body *").forEach(el => {
    if (el.closest("[hidden]")) return;
    if (el.classList.contains("solo-lectores")) return;
    const e = getComputedStyle(el);
    if (e.display === "none" || e.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;

    /* Solo los que pintan texto propio, no los contenedores */
    const propio = [...el.childNodes]
      .filter(n => n.nodeType === 3 && n.textContent.trim())
      .map(n => n.textContent.trim()).join(" ");
    if (!propio) return;

    salida.push({
      texto: propio.slice(0, 34),
      clase: el.className || el.tagName,
      color: e.color,
      fondo: fondoReal(el),
      tam: parseFloat(e.fontSize),
      peso: parseInt(e.fontWeight, 10) || 400
    });
  });
  return salida;
};

/* ---------- accesibilidad ---------- */
const AUDITORIA_A11Y = () => {
  const fallos = [];
  const doc = document;

  if (doc.documentElement.lang !== "es") fallos.push("el <html> no declara lang=«es»");
  const h1 = doc.querySelectorAll("h1");
  if (h1.length !== 1) fallos.push("debe haber exactamente un <h1>, hay " + h1.length);
  if (!doc.querySelector("main")) fallos.push("no hay <main>");
  if (!doc.querySelector("nav")) fallos.push("no hay <nav>");
  if (!doc.querySelector("header")) fallos.push("no hay <header>");

  doc.querySelectorAll("button, a[href]").forEach(el => {
    if (el.closest("[hidden]")) return;
    const nombre = (el.textContent || "").trim() || el.getAttribute("aria-label") || "";
    if (!nombre) fallos.push("un " + el.tagName.toLowerCase() + " sin nombre accesible: " +
      (el.className || el.id));
  });

  doc.querySelectorAll("input, select, textarea").forEach(el => {
    if (el.closest("[hidden]")) return;
    const tiene = el.getAttribute("aria-label") ||
      el.closest("label") ||
      (el.id && doc.querySelector('label[for="' + el.id + '"]'));
    if (!tiene) fallos.push("un campo sin etiqueta: " + (el.id || el.className));
  });

  /* El número del reloj cambia cada segundo: si fuera región viva, un
     lector de pantalla lo leería sin parar y la app sería inusable. */
  const reloj = doc.getElementById("relojNumero");
  if (reloj) {
    let n = reloj;
    while (n) {
      const v = n.getAttribute && n.getAttribute("aria-live");
      if (v && v !== "off") {
        fallos.push("el número del reloj está dentro de una región aria-live=«" + v + "»");
        break;
      }
      n = n.parentElement;
    }
  }

  /* Los estados marcados con aria-pressed tienen que llevar texto */
  doc.querySelectorAll("[aria-pressed]").forEach(el => {
    if (!(el.textContent || "").trim()) fallos.push("un control con aria-pressed no tiene texto");
  });

  return fallos;
};

(async () => {
  const sitio = await servir();
  const navegador = await chromium.launch();
  let medidas = 0;

  /* ============================================================
     1. Manifest e iconos
     ============================================================ */
  {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto(sitio.url, { waitUntil: "domcontentloaded" });

    const manifest = await pagina.evaluate(async () => {
      const enlace = document.querySelector('link[rel="manifest"]');
      const r = await fetch(enlace.href);
      return { estado: r.status, cuerpo: await r.json() };
    });
    M.igual(manifest.estado, 200, "el manifest no se sirve");
    M.comprobar(manifest.cuerpo.display === "standalone",
      "el manifest debería declarar display standalone");
    M.comprobar(manifest.cuerpo.start_url === "./", "start_url debería ser relativo");

    for (const icono of manifest.cuerpo.icons) {
      const medida = await pagina.evaluate(src => new Promise(res => {
        const i = new Image();
        i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
        i.onerror = () => res(null);
        i.src = src;
      }), icono.src);
      M.comprobar(!!medida, "el icono " + icono.src + " no carga");
      if (medida) {
        M.igual(medida.w + "x" + medida.h, icono.sizes,
          "el icono " + icono.src + " no mide lo que dice el manifest");
      }
    }
    await contexto.close();
  }

  /* ============================================================
     2. Sin internet: la prueba de verdad
     ============================================================ */
  {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto(sitio.url, { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section");

    const controlada = await pagina.evaluate(() =>
      navigator.serviceWorker.ready
        .then(() => new Promise(res => {
          if (navigator.serviceWorker.controller) return res(true);
          navigator.serviceWorker.addEventListener("controllerchange", () => res(true));
          setTimeout(() => res(!!navigator.serviceWorker.controller), 4000);
        })));
    M.comprobar(controlada, "el service worker no llegó a tomar el control de la página");

    /* Datos guardados antes de cortar la red, para comprobar de paso
       que sobreviven a la recarga sin conexión. */
    await pagina.click('[data-accion="empezar"]');
    await pagina.waitForTimeout(200);

    await contexto.setOffline(true);
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section", { timeout: 5000 });
    const texto = await pagina.textContent("#contenido");
    M.comprobar(texto.trim().length > 40, "sin internet la app se queda en blanco");

    const estado = await pagina.evaluate(() => window.Motor.estado(Date.now()));
    M.igual(estado.fase, "enfoque", "sin internet se pierde el pomodoro que estaba corriendo");

    const recursos = await pagina.evaluate(() =>
      Promise.all(["assets/css/estilos.css", "assets/js/app.js", "manifest.webmanifest",
                   "assets/iconos/icono-192.png"]
        .map(u => fetch(u).then(r => r.status).catch(() => 0))));
    recursos.forEach((s, i) => M.igual(s, 200, "sin internet falta un archivo (" + i + ")"));

    await contexto.setOffline(false);
    await contexto.close();
  }

  /* ============================================================
     3. Persistencia entre recargas
     ============================================================ */
  {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    await pagina.goto(sitio.url + "#/tareas", { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#altaTarea");
    await pagina.fill("#tareaTexto", "Una tarea que tiene que sobrevivir");
    await pagina.click(".alta-tarea button[type=submit]");
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForSelector(".tarea");
    M.comprobar((await pagina.textContent("#contenido")).includes("que tiene que sobrevivir"),
      "la tarea no sobrevivió a recargar la página");
    await contexto.close();
  }

  /* ============================================================
     4. Contraste por barrido y accesibilidad, 5 vistas × 3 temas
     ============================================================ */
  for (const tema of TEMAS) {
    for (const vista of VISTAS) {
      const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
      const pagina = await contexto.newPage();
      await pagina.addInitScript(([k, v]) => localStorage.setItem(k, v),
        ["kairos-v1", semilla(tema)]);
      await pagina.goto(sitio.url + vista.hash, { waitUntil: "domcontentloaded" });
      await pagina.waitForSelector("#contenido section");
      if (vista.ajustes) {
        await pagina.click("#btnAjustes");
        await pagina.waitForSelector(".fila-ajuste");
      }
      await pagina.waitForTimeout(50);

      const donde = vista.clave + " · " + tema;

      const colores = await pagina.evaluate(RECOGER_COLORES);
      M.comprobar(colores.length > 5, donde + ": apenas se encontró texto que medir");
      colores.forEach(c => {
        const r = contraste(c.color, c.fondo);
        if (r === null) return;
        const grande = c.tam >= 24 || (c.tam >= 18.66 && c.peso >= 700);
        const minimo = grande ? 4.5 : 7;
        medidas++;
        if (r < minimo) {
          M.anotar(donde + ": «" + c.texto + "» (" + c.clase + ") da " +
            r.toFixed(2) + ":1 y necesita " + minimo + ":1  [" + c.color + " sobre " + c.fondo + "]");
        }
      });

      /* El anillo no es texto, pero informa: la WCAG le pide 3:1 */
      const anillo = await pagina.evaluate(() => {
        const a = document.getElementById("anillo");
        if (!a) return null;
        return { trazo: getComputedStyle(a).stroke,
                 fondo: getComputedStyle(document.body).backgroundColor };
      });
      if (anillo) {
        const r = contraste(anillo.trazo, anillo.fondo);
        M.comprobar(r >= 3, donde + ": el anillo da " + (r || 0).toFixed(2) + ":1 y necesita 3:1");
      }

      const fallos = await pagina.evaluate(AUDITORIA_A11Y);
      M.comprobar(fallos.length === 0, donde + " → " + fallos.join(" | "));

      await contexto.close();
    }
  }

  await navegador.close();
  await sitio.cerrar();
  M.informar(medidas + " pares de color medidos");
})();
