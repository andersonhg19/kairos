/* ============================================================
   VALIDACIÓN ESTÁTICA

   Sin dependencias y en menos de un segundo. Caza lo que no
   necesita navegador: sintaxis, archivos que faltan, la lista del
   service worker desincronizada, versiones que no coinciden,
   variables de CSS inventadas, temas incompletos.

   Uso:  node pruebas/validar-datos.js
   ============================================================ */

const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");
const errores = [];
let hechas = 0;

function comprobar(cond, msg) {
  hechas++;
  if (!cond) errores.push("FALLA: " + msg);
}

function leer(rel) { return fs.readFileSync(path.join(RAIZ, rel), "utf8"); }
function existe(rel) { return fs.existsSync(path.join(RAIZ, rel)); }

const html = leer("index.html");
const css = leer("assets/css/estilos.css");
const sw = leer("sw.js");
const appjs = leer("assets/js/app.js");

/* ============================================================
   1. Los scripts existen y se parsean
   ============================================================ */
const SCRIPTS = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
comprobar(SCRIPTS.length >= 5, "index.html debería cargar al menos 5 scripts");

const ventana = {};
SCRIPTS.forEach(f => {
  comprobar(existe(f), "el script " + f + " no existe en el disco");
  if (!existe(f)) return;
  try { new Function("window", "document", "navigator", leer(f)); }
  catch (e) { errores.push("FALLA: " + f + " no compila: " + e.message); hechas++; }
});

/* Los tres módulos sin DOM se pueden cargar de verdad y comprobar */
["assets/js/config.js"].forEach(f => new Function("window", leer(f))(ventana));
comprobar(!!ventana.POR_DEFECTO, "config.js no define POR_DEFECTO");
comprobar(!!ventana.LIMITES, "config.js no define LIMITES");
comprobar(!!ventana.GUIA, "config.js no define GUIA");

/* ============================================================
   2. Versiones: sw.js y config.js tienen que decir lo mismo
   ============================================================ */
const vSw = (sw.match(/VERSION = "kairos-v(\d+)"/) || [])[1];
const vApp = (leer("assets/js/config.js").match(/VERSION_APP = "(\d+)"/) || [])[1];
comprobar(!!vSw, "no se encontró VERSION en sw.js");
comprobar(!!vApp, "no se encontró VERSION_APP en config.js");
comprobar(vSw === vApp,
  "las versiones no coinciden: sw.js dice v" + vSw + " y config.js dice v" + vApp);

/* ============================================================
   3. La lista del service worker: ni falta ni sobra nada
      Es el fallo más traicionero: la app va bien online y falla
      solo sin internet, que es justo cuando nadie la mira.
   ============================================================ */
const listaSw = [...sw.matchAll(/^\s*"([^"]+)",?$/gm)].map(m => m[1]);
const CARPETAS = ["assets/css", "assets/js", "assets/iconos"];
const esperados = ["./", "index.html", "manifest.webmanifest"].concat(
  ...CARPETAS.map(c => fs.readdirSync(path.join(RAIZ, c))
                        .filter(f => !f.startsWith("."))
                        .map(f => c + "/" + f)));

esperados.forEach(f => comprobar(listaSw.includes(f),
  "sw.js no precarga " + f + " (corre `npm run sw`)"));
listaSw.forEach(f => {
  if (f === "./") return;
  comprobar(existe(f), "sw.js precarga " + f + ", que no existe (corre `npm run sw`)");
});

/* ============================================================
   4. Manifest e iconos
   ============================================================ */
let manifest = null;
try { manifest = JSON.parse(leer("manifest.webmanifest")); }
catch (e) { errores.push("FALLA: manifest.webmanifest no es JSON válido"); hechas++; }

if (manifest) {
  ["name", "short_name", "start_url", "display", "icons", "theme_color"].forEach(k =>
    comprobar(manifest[k] !== undefined, "al manifest le falta «" + k + "»"));
  comprobar(manifest.icons.length >= 3, "el manifest debería declarar al menos 3 iconos");
  comprobar(manifest.icons.some(i => i.purpose === "maskable"),
    "falta un icono «maskable» o Android recorta el logo");
  manifest.icons.forEach(i => comprobar(existe(i.src), "el icono " + i.src + " no existe"));
  comprobar(manifest.theme_color.toLowerCase() ===
            (html.match(/name="theme-color" content="([^"]+)"/) || [])[1].toLowerCase(),
    "el theme_color del manifest y el del <meta> no coinciden");
}

[...html.matchAll(/(?:href|src)="(assets\/[^"]+)"/g)].forEach(m =>
  comprobar(existe(m[1]), "index.html apunta a " + m[1] + ", que no existe"));

/* ============================================================
   5. Identificadores: únicos, y ninguno buscado en balde
   ============================================================ */
const idsHtml = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
const repetidos = idsHtml.filter((x, i) => idsHtml.indexOf(x) !== i);
comprobar(repetidos.length === 0, "ids repetidos en index.html: " + repetidos.join(", "));

/* Los que app.js pinta él mismo son válidos aunque no estén en el HTML */
const idsPintados = [...appjs.matchAll(/id="([a-zA-Z][\w-]*)"/g)].map(m => m[1])
  .concat([...appjs.matchAll(/id="v-' \+ k/g)].map(() => "dinamico"));
const idsDinamicos = ["v-enfoque", "v-corto", "v-largo", "v-cadaCuantos", "v-metaDiaria"];

[...appjs.matchAll(/getElementById\("([^"]+)"\)/g)].map(m => m[1]).forEach(id => {
  comprobar(idsHtml.includes(id) || idsPintados.includes(id) || idsDinamicos.includes(id),
    "app.js busca #" + id + " y nadie lo crea");
});

/* ============================================================
   6. Trampas de CSS que ya costaron caro en el proyecto hermano
   ============================================================ */
comprobar(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important/.test(css),
  "falta la regla global [hidden] { display: none !important; }: sin ella " +
  "cualquier clase con `display` deja visible un panel que debería estar oculto");

/* Los comentarios explican estas mismas trampas y contienen las
   palabras que se buscan: hay que quitarlos antes de mirar. */
const cssLimpio = css.replace(/\/\*[\s\S]*?\*\//g, "");

const reglaAppearance = cssLimpio.match(/([^{}]*)\{[^{}]*appearance:\s*none/);
comprobar(!!reglaAppearance, "no se encontró ninguna regla con appearance: none");
comprobar(reglaAppearance &&
  /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\)/.test(reglaAppearance[1]),
  "`appearance: none` tiene que excluir casillas y radios, o quedan invisibles");

const fuentesEnPx = [...cssLimpio.matchAll(/font-size:\s*[^;]*\d+px/g)];
comprobar(fuentesEnPx.length === 0,
  "hay " + fuentesEnPx.length + " font-size en px: el control A−/A+ no los escala");

comprobar(/@media \(prefers-reduced-motion: reduce\)/.test(css),
  "falta el bloque de prefers-reduced-motion");
comprobar(/@media \(forced-colors: active\)/.test(css),
  "falta el bloque de forced-colors");

/* ============================================================
   7. Variables de CSS: definidas todas las que se usan
   ============================================================ */
const definidas = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
[...appjs.matchAll(/(--[\w-]+)\s*:/g)].forEach(m => definidas.add(m[1]));
const usadas = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]));
usadas.forEach(v => comprobar(definidas.has(v),
  "el CSS usa " + v + " y no lo define nadie"));

/* ============================================================
   8. Los tres temas definen exactamente los mismos colores
      Un token que falta en un tema no se ve: hereda el del tema
      anterior y el contraste se cae en silencio.
   ============================================================ */
function tokensDe(selector) {
  const i = css.indexOf(selector + " {");
  if (i < 0) return null;
  const bloque = css.slice(i, css.indexOf("}", i));
  return new Set([...bloque.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
}
const oscuro = tokensDe(':root, [data-tema="oscuro"]');
const claro = tokensDe('[data-tema="claro"]');
const maximo = tokensDe('[data-tema="maximo"]');
comprobar(oscuro && claro && maximo, "no se encontraron los tres bloques de tema");
if (oscuro && claro && maximo) {
  [["claro", claro], ["máximo", maximo]].forEach(([nombre, set]) => {
    oscuro.forEach(t => comprobar(set.has(t),
      "el tema " + nombre + " no define " + t + " (heredaría el del oscuro)"));
    set.forEach(t => comprobar(oscuro.has(t),
      "el tema " + nombre + " define " + t + ", que el oscuro no tiene"));
  });
}

/* ============================================================
   9. Los datos de config.js son coherentes
   ============================================================ */
Object.keys(ventana.LIMITES).forEach(k => {
  const L = ventana.LIMITES[k];
  const v = ventana.POR_DEFECTO[k];
  comprobar(typeof v === "number", "POR_DEFECTO." + k + " debería ser un número");
  comprobar(v >= L.min && v <= L.max,
    "POR_DEFECTO." + k + " (" + v + ") está fuera de su rango " + L.min + "–" + L.max);
  comprobar(L.min < L.max, "LIMITES." + k + " tiene el rango al revés");
  comprobar(!!L.etiqueta && !!L.unidad, "LIMITES." + k + " sin etiqueta o sin unidad");
});

Object.keys(ventana.POR_DEFECTO).forEach(k => {
  comprobar(["number", "boolean", "string"].includes(typeof ventana.POR_DEFECTO[k]),
    "POR_DEFECTO." + k + " tiene un tipo raro");
});

ventana.PRESETS.forEach(p => {
  comprobar(!!p.clave && !!p.nombre && !!p.detalle, "un preset está incompleto");
  Object.keys(p.cfg).forEach(k => {
    const L = ventana.LIMITES[k];
    comprobar(!!L, "el preset «" + p.nombre + "» toca " + k + ", que no tiene límites");
    if (L) comprobar(p.cfg[k] >= L.min && p.cfg[k] <= L.max,
      "el preset «" + p.nombre + "» pone " + k + "=" + p.cfg[k] + ", fuera de rango");
  });
});
const claves = ventana.PRESETS.map(p => p.clave);
comprobar(new Set(claves).size === claves.length, "hay dos presets con la misma clave");
comprobar(ventana.PRESETS.some(p => p.cfg.enfoque === 25 && p.cfg.corto === 5),
  "debe existir el preset clásico 25/5: es el del método");

["enfoque", "corto", "largo", "espera", "inactivo"].forEach(f => {
  comprobar(!!ventana.FASES[f] && !!ventana.FASES[f].nombre,
    "falta el nombre escrito de la fase «" + f + "»");
});

comprobar(ventana.GUIA.length >= 5, "la guía debería tener al menos 5 secciones");
ventana.GUIA.forEach(s => {
  comprobar(!!s.titulo, "una sección de la guía no tiene título");
  comprobar((s.parrafos && s.parrafos.length) || (s.lista && s.lista.length),
    "la sección «" + s.titulo + "» está vacía");
});
const guiaEntera = JSON.stringify(ventana.GUIA).toLowerCase();
["interrup", "descanso", "indivisible", "cirillo", "estim"].forEach(palabra =>
  comprobar(guiaEntera.includes(palabra),
    "la guía no menciona «" + palabra + "», que es parte del método"));

comprobar(ventana.CONSEJOS_DESCANSO.length >= 3, "faltan consejos de descanso");

/* ============================================================
   10. package.json apunta a archivos que existen
   ============================================================ */
const pkg = JSON.parse(leer("package.json"));
Object.entries(pkg.scripts).forEach(([nombre, cmd]) => {
  [...cmd.matchAll(/node ([\w/.-]+\.js)/g)].forEach(m =>
    comprobar(existe(m[1]), "el script «" + nombre + "» llama a " + m[1] + ", que no existe"));
});

/* ============================================================
   Resultado
   ============================================================ */
console.log("\nVALIDACIÓN ESTÁTICA");
console.log("  " + hechas + " comprobaciones");
if (errores.length) {
  errores.forEach(e => console.error("  " + e));
  console.error("\n  " + errores.length + " fallos\n");
  process.exit(1);
}
console.log("  todo correcto\n");
