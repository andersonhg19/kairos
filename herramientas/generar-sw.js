/* ============================================================
   Regenera la lista ARCHIVOS de sw.js recorriendo el proyecto.

   Existe porque una lista escrita a mano se desincroniza en
   cuanto añades un archivo, y el síntoma es el peor posible:
   la app funciona online y falla solo sin internet.

   Uso:  npm run sw
   ============================================================ */

const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");

/* Lo que se precarga: la app entera. No hay nada opcional. */
const SUELTOS = ["index.html", "manifest.webmanifest"];
const CARPETAS = ["assets/css", "assets/js", "assets/iconos"];

function listar(rel) {
  const dir = path.join(RAIZ, rel);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(f => !f.startsWith("."))
    .map(f => rel + "/" + f)
    .sort();
}

const archivos = ["./"].concat(SUELTOS, ...CARPETAS.map(listar));

const swPath = path.join(RAIZ, "sw.js");
const sw = fs.readFileSync(swPath, "utf8");
const lista = "var ARCHIVOS = [\n" +
  archivos.map(f => '  "' + f + '"').join(",\n") + "\n];";

const nuevo = sw.replace(/var ARCHIVOS = \[[\s\S]*?\];/, lista);
if (nuevo === sw) {
  console.error("No se encontro la lista ARCHIVOS en sw.js");
  process.exit(1);
}
fs.writeFileSync(swPath, nuevo);
console.log("sw.js actualizado con " + archivos.length + " entradas.");
