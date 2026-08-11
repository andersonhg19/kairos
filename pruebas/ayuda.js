/* ============================================================
   Piezas compartidas por las pruebas con navegador.

   Un servidor callado (el de desarrollo imprime direcciones y
   aquí solo estorba), el cálculo de contraste de la WCAG y el
   marcador de resultados que usan las tres pruebas.
   ============================================================ */

const http = require("http");
const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png"
};

/* El service worker solo existe sobre http(s), así que no vale con
   abrir el archivo: hace falta servirlo de verdad. */
function servir() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      let ruta = decodeURIComponent(req.url.split("?")[0]);
      if (ruta === "/") ruta = "/index.html";
      const destino = path.join(RAIZ, ruta);
      if (!destino.startsWith(RAIZ) || !fs.existsSync(destino) ||
          !fs.statSync(destino).isFile()) {
        res.writeHead(404).end("no");
        return;
      }
      res.writeHead(200, {
        "Content-Type": TIPOS[path.extname(destino).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-cache",
        "Service-Worker-Allowed": "/"
      });
      res.end(fs.readFileSync(destino));
    });
    s.listen(0, "127.0.0.1", () => {
      resolve({
        url: "http://127.0.0.1:" + s.address().port + "/",
        cerrar: () => new Promise(r => s.close(r))
      });
    });
  });
}

/* ---------------- contraste WCAG ---------------- */

function aCanales(color) {
  const m = String(color).match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(",").map(x => parseFloat(x.trim()));
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}

function luminancia(c) {
  const f = v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

function contraste(color1, color2) {
  const a = aCanales(color1), b = aCanales(color2);
  if (!a || !b) return null;
  const l1 = luminancia(a), l2 = luminancia(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/* ---------------- marcador ---------------- */

function marcador(nombre) {
  const errores = [];
  let hechas = 0;
  return {
    comprobar(cond, msg) { hechas++; if (!cond) errores.push("FALLA: " + msg); },
    igual(a, b, msg) {
      hechas++;
      if (a !== b) errores.push("FALLA: " + msg + "  (esperado " + b + ", llegó " + a + ")");
    },
    anotar(msg) { errores.push("FALLA: " + msg); },
    informar(extra) {
      console.log("\n" + nombre.toUpperCase());
      console.log("  " + (extra ? extra + " · " : "") + hechas + " comprobaciones");
      if (errores.length) {
        errores.slice(0, 60).forEach(e => console.error("  " + e));
        if (errores.length > 60) console.error("  ...y " + (errores.length - 60) + " más");
        console.error("\n  " + errores.length + " fallos\n");
        process.exitCode = 1;
        return false;
      }
      console.log("  todo correcto\n");
      return true;
    }
  };
}

module.exports = { servir, contraste, marcador, RAIZ };
