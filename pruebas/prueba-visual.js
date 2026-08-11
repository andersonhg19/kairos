/* ============================================================
   PRUEBA VISUAL — Chromium de verdad

   Lo que jsdom NO ve, porque no calcula estilos: qué tapa qué,
   qué se sale de la pantalla, qué queda por debajo del tamaño
   mínimo para tocarlo con el dedo.

   La comprobación que más ha valido la pena es la de «¿me tapa
   algo?»: por cada botón se mira con `elementFromPoint` quién
   está de verdad en ese punto. Una barra fija abajo o una
   cabecera pegajosa pueden dejar un botón visible pero
   intocable, y eso no lo caza mirar tamaños.

   Deja capturas en pruebas/capturas/.

   Uso:  npm install && npx playwright install chromium
         node pruebas/prueba-visual.js
   ============================================================ */

const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { servir, marcador, RAIZ } = require("./ayuda");

const M = marcador("prueba visual");
const CAPTURAS = path.join(RAIZ, "pruebas", "capturas");

const PANTALLAS = [
  { nombre: "estrecha",    ancho: 320,  alto: 568 },
  { nombre: "telefono",    ancho: 390,  alto: 844 },
  { nombre: "escritorio",  ancho: 1280, alto: 800 }
];

const ESCENARIOS = [
  { clave: "temporizador", hash: "#/" },
  { clave: "corriendo",    hash: "#/", corriendo: true },
  { clave: "tareas",       hash: "#/tareas" },
  { clave: "registro",     hash: "#/registro" },
  { clave: "guia",         hash: "#/guia" },
  { clave: "ajustes",      hash: "#/", ajustes: true }
];

/* Datos de ejemplo: sin ellos las listas salen vacías y no se prueba nada.
   Textos largos a propósito, que es cuando se rompe la maquetación. */
function semilla(opciones) {
  const ahora = Date.now();
  const dia = new Date();
  const fecha = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
                     "-" + String(d.getDate()).padStart(2, "0");
  const registro = {};
  for (let i = 0; i < 7; i++) {
    const d = new Date(dia);
    d.setDate(d.getDate() - i);
    registro[fecha(d)] = { pomodoros: (i * 3) % 7, segundos: ((i * 3) % 7) * 1500,
                           internas: i % 4, externas: (i + 1) % 3 };
  }
  const datos = {
    prefs: Object.assign({
      enfoque: 25, corto: 5, largo: 15, cadaCuantos: 4, metaDiaria: 8,
      autoDescanso: true, autoEnfoque: false,
      sonido: true, vibrar: true, pantalla: false
    }, opciones.prefs || {}),
    tareas: [
      { id: "t1", texto: "Terminar el informe trimestral de resultados con los anexos",
        estimados: 8, hechos: 3, internas: 2, externas: 1, hecha: false, activa: true, creada: ahora },
      { id: "t2", texto: "Responder correos", estimados: 1, hechos: 0,
        internas: 0, externas: 0, hecha: false, activa: false, creada: ahora },
      { id: "t3", texto: "Revisar el presupuesto", estimados: 2, hechos: 2,
        internas: 0, externas: 0, hecha: true, activa: false, creada: ahora }
    ],
    registro: registro
  };
  if (opciones.corriendo) {
    datos.sesion = {
      fase: "enfoque", proxima: "enfoque",
      inicioEn: ahora - 5 * 60000, finEn: ahora + 20 * 60000,
      duracionMs: 25 * 60000, pausadoEn: 0, completados: 2,
      tareaId: "t1", internas: 2, externas: 1
    };
  }
  return datos;
}

async function preparar(pagina, escenario, tema, escala) {
  const datos = semilla(escenario);
  datos.prefs.tema = tema;
  datos.prefs.escala = escala;
  await pagina.addInitScript(([clave, valor]) => {
    localStorage.setItem(clave, valor);
  }, ["kairos-v1", JSON.stringify(datos)]);
}

/* ---------- las comprobaciones que corren dentro del navegador ---------- */

const AUDITORIA = () => {
  const fallos = [];
  const doc = document;

  /* 1. Nada se sale a lo ancho */
  if (doc.documentElement.scrollWidth > window.innerWidth + 1) {
    fallos.push("la página se sale a lo ancho: " +
      doc.documentElement.scrollWidth + " px en una ventana de " + window.innerWidth);
  }

  /* 2. Ningún elemento sobresale del cuerpo */
  doc.querySelectorAll("#contenido *, .barra-superior *, .panel-ajustes *").forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    if (r.right > window.innerWidth + 1) {
      fallos.push("«" + (el.className || el.tagName) + "» se sale por la derecha (" +
        Math.round(r.right) + " > " + window.innerWidth + ")");
    }
    if (r.left < -1) {
      fallos.push("«" + (el.className || el.tagName) + "» se sale por la izquierda");
    }
  });

  /* 3. Área tocable: nada por debajo de 44 px de alto.
        Se exime un control pequeño si su <label> envolvente ya llega. */
  doc.querySelectorAll("button, a[href], input, select").forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    if (el.closest("[hidden]")) return;
    /* El input de archivo vive recortado a propósito: al usuario le
       responde el botón «Cargar una copia», que sí mide lo que debe.
       Se deja en el árbol —y no con `display:none`— porque hay
       navegadores que no abren el explorador desde un input oculto. */
    if (el.classList.contains("solo-lectores")) return;
    if (r.height >= 44) return;
    const etiqueta = el.closest("label");
    if (etiqueta && etiqueta.getBoundingClientRect().height >= 44) return;
    fallos.push("«" + (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30) +
      "» mide " + Math.round(r.height) + " px de alto: no llega a 44");
  });

  /* 4. Nada tapa a un botón. Barras fijas, paneles pegajosos y sombras
        pueden dejarlo visible y a la vez intocable.

        Hay que DESPLAZAR hasta el botón antes de mirar: preguntar por un
        punto que está fuera de la ventana devuelve lo que haya en el
        borde —la barra de pestañas— y eso sería un fallo inventado.
        Con el panel de ajustes abierto solo se miran sus propios botones:
        el panel tapa el contenido a propósito. */
  const panelAbierto = !doc.getElementById("panelAjustes").hidden;
  const zona = panelAbierto
    ? ".panel-ajustes button"
    : "#contenido button, #contenido a[href], .barra-inferior a";

  doc.querySelectorAll(zona).forEach(el => {
    if (el.getBoundingClientRect().height === 0) return;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) {
      fallos.push("«" + (el.textContent || "").trim().slice(0, 30) +
        "» no se puede traer a la pantalla ni desplazándose");
      return;
    }
    const encima = doc.elementFromPoint(x, y);
    if (!encima) return;
    if (encima === el || el.contains(encima) || encima.contains(el)) return;
    fallos.push("«" + (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30) +
      "» está tapado por «" + (encima.className || encima.tagName) + "»");
  });
  window.scrollTo(0, 0);

  /* 5. Nada informa solo por color: todo estado tiene texto o aria */
  doc.querySelectorAll(".pestana[aria-current='page']").forEach(el => {
    if (!el.textContent.trim()) fallos.push("la pestaña activa no tiene texto");
  });

  /* 6. Imágenes rotas */
  doc.querySelectorAll("img").forEach(img => {
    if (!img.complete || img.naturalWidth === 0) fallos.push("imagen rota: " + img.src);
  });

  return fallos;
};

/* ============================================================ */

(async () => {
  if (!fs.existsSync(CAPTURAS)) fs.mkdirSync(CAPTURAS, { recursive: true });

  const sitio = await servir();
  const navegador = await chromium.launch();
  let combinaciones = 0;

  /* Matriz: la pantalla estrecha con los tres temas (es donde se rompe
     todo), las demás con el tema por defecto, y una pasada entera con la
     letra al 180 %. */
  const casos = [];
  ESCENARIOS.forEach(e => {
    ["oscuro", "claro", "maximo"].forEach(t => casos.push({ e, t, p: PANTALLAS[0], escala: 1 }));
    casos.push({ e, t: "oscuro", p: PANTALLAS[1], escala: 1 });
    casos.push({ e, t: "oscuro", p: PANTALLAS[2], escala: 1 });
    casos.push({ e, t: "oscuro", p: PANTALLAS[0], escala: 1.8 });
  });

  for (const caso of casos) {
    const contexto = await navegador.newContext({
      viewport: { width: caso.p.ancho, height: caso.p.alto },
      deviceScaleFactor: 1
    });
    const pagina = await contexto.newPage();
    const errores = [];
    pagina.on("pageerror", err => errores.push(err.message));
    pagina.on("console", m => { if (m.type() === "error") errores.push(m.text()); });

    await preparar(pagina, caso.e, caso.t, caso.escala);
    await pagina.goto(sitio.url + caso.e.hash, { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section", { timeout: 5000 });
    if (caso.e.ajustes) {
      await pagina.click("#btnAjustes");
      await pagina.waitForSelector(".fila-ajuste");
    }
    await pagina.waitForTimeout(60);

    const etiqueta = caso.e.clave + " · " + caso.t + " · " + caso.p.nombre +
                     (caso.escala !== 1 ? " · letra " + Math.round(caso.escala * 100) + "%" : "");

    const fallos = await pagina.evaluate(AUDITORIA);
    M.comprobar(fallos.length === 0, etiqueta + " → " + fallos.join(" | "));
    M.comprobar(errores.length === 0, etiqueta + " → errores en consola: " + errores.join(" | "));
    combinaciones++;

    /* Capturas de una pasada representativa */
    if (caso.p === PANTALLAS[1] || (caso.p === PANTALLAS[0] && caso.escala === 1.8)) {
      await pagina.screenshot({
        path: path.join(CAPTURAS, caso.e.clave + "-" + caso.t + "-" + caso.p.nombre +
                                  (caso.escala !== 1 ? "-180" : "") + ".png"),
        fullPage: true
      });
    }

    await contexto.close();
  }

  /* ============================================================
     El reloj: que se vea, que baje y que el anillo se mueva
     ============================================================ */
  {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    await preparar(pagina, { corriendo: true }, "oscuro", 1);
    await pagina.goto(sitio.url, { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#relojNumero");

    const antes = await pagina.textContent("#relojNumero");
    const anilloAntes = await pagina.getAttribute("#anillo", "stroke-dashoffset");
    M.comprobar(/^\d+:\d\d$/.test(antes.trim()), "el reloj muestra minutos:segundos, no «" + antes + "»");

    await pagina.waitForTimeout(1400);
    const despues = await pagina.textContent("#relojNumero");
    const anilloDespues = await pagina.getAttribute("#anillo", "stroke-dashoffset");
    M.comprobar(antes !== despues, "el reloj no avanza: se quedó en " + antes);
    M.comprobar(anilloAntes !== anilloDespues, "el anillo no se mueve");
    M.comprobar((await pagina.title()).startsWith(despues.trim().slice(0, 2)),
      "el título de la pestaña no lleva la cuenta atrás");

    /* El número tiene que caber dentro del anillo, no salirse */
    const cabe = await pagina.evaluate(() => {
      const r = document.querySelector(".reloj").getBoundingClientRect();
      const n = document.getElementById("relojNumero").getBoundingClientRect();
      return n.left >= r.left - 1 && n.right <= r.right + 1 && n.width > 0;
    });
    M.comprobar(cabe, "el número se sale del anillo");

    await contexto.close();
  }

  /* ============================================================
     El foco se ve, y se puede recorrer la app con el tabulador
     ============================================================ */
  {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    await preparar(pagina, {}, "oscuro", 1);
    await pagina.goto(sitio.url, { waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#contenido section");

    const recorrido = [];
    for (let i = 0; i < 14; i++) {
      await pagina.keyboard.press("Tab");
      const info = await pagina.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return null;
        /* Los destinos de foco programático (tabindex="-1", como el <main>
           al que salta el enlace «Saltar al contenido») no son paradas del
           tabulador y no llevan anillo. */
        if (a.getAttribute("tabindex") === "-1") return null;
        const e = getComputedStyle(a);
        return {
          etiqueta: (a.textContent || a.getAttribute("aria-label") || a.tagName).trim().slice(0, 24),
          contorno: e.outlineStyle !== "none" && parseFloat(e.outlineWidth) > 0
        };
      });
      if (info) recorrido.push(info);
    }
    M.comprobar(recorrido.length >= 6,
      "solo se alcanzaron " + recorrido.length + " elementos con el tabulador");
    recorrido.forEach(i => M.comprobar(i.contorno,
      "«" + i.etiqueta + "» no marca el foco de forma visible"));

    await contexto.close();
  }

  await navegador.close();
  await sitio.cerrar();

  M.informar(combinaciones + " combinaciones de pantalla, tema y tamaño de letra");
})();
