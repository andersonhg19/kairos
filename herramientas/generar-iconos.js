/* ============================================================
   Genera los iconos de la app: PNG dibujados por código.

   Por qué por código y no un archivo de diseño: el icono es un
   anillo, un punto y una aguja. Guardarlo como binario obliga a
   abrir un editor para cambiarle un color; así se cambia una
   constante y se vuelve a correr. Y no hay dependencias: Node
   trae zlib, que es lo único que un PNG necesita de verdad.

   Uso:  npm run iconos
   ============================================================ */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SALIDA = path.resolve(__dirname, "..", "assets", "iconos");

/* Los mismos colores del tema oscuro (assets/css/estilos.css) */
const FONDO   = [0x0A, 0x0E, 0x14];
const PISTA   = [0x26, 0x33, 0x3F];
const ACENTO  = [0x5C, 0xD5, 0xF5];

/* ---------------- PNG mínimo (RGB de 8 bits, sin transparencia) --------- */

const TABLA_CRC = (function () {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = TABLA_CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function trozo(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length, 0);
  const cuerpo = Buffer.concat([Buffer.from(tipo, "ascii"), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(cuerpo), 0);
  return Buffer.concat([largo, cuerpo, crc]);
}

function png(ancho, alto, pixeles) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(ancho, 0);
  ihdr.writeUInt32BE(alto, 4);
  ihdr[8] = 8;    /* bits por canal */
  ihdr[9] = 2;    /* color: RGB */
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  /* Cada fila lleva delante su byte de filtro; usamos 0 (sin filtro):
     el icono es plano y comprime igual de bien. */
  const crudo = Buffer.alloc(alto * (1 + ancho * 3));
  for (let y = 0; y < alto; y++) {
    const fila = y * (1 + ancho * 3);
    crudo[fila] = 0;
    for (let x = 0; x < ancho; x++) {
      const p = (y * ancho + x) * 3;
      crudo[fila + 1 + x * 3]     = pixeles[p];
      crudo[fila + 1 + x * 3 + 1] = pixeles[p + 1];
      crudo[fila + 1 + x * 3 + 2] = pixeles[p + 2];
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    trozo("IHDR", ihdr),
    trozo("IDAT", zlib.deflateSync(crudo, { level: 9 })),
    trozo("IEND", Buffer.alloc(0))
  ]);
}

/* ---------------- el dibujo ---------------- */

/* Un reloj: anillo, la porción ya gastada en color y una aguja arriba.
   `escala` deja sitio para la zona segura de los iconos «maskable». */
function dibujar(n, escala) {
  const px = Buffer.alloc(n * n * 3);
  const c = (n - 1) / 2;
  const R = (n / 2) * escala;              /* radio exterior del anillo */
  const grosor = R * 0.24;
  const rInterno = R - grosor;
  const rPunto = R * 0.16;
  const anchoAguja = R * 0.09;
  const MUESTRAS = 3;                      /* 3×3 por píxel: bordes suaves */

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let acumulado = [0, 0, 0];
      for (let sy = 0; sy < MUESTRAS; sy++) {
        for (let sx = 0; sx < MUESTRAS; sx++) {
          const px1 = x + (sx + 0.5) / MUESTRAS - 0.5 - c;
          const py1 = y + (sy + 0.5) / MUESTRAS - 0.5 - c;
          const color = colorEn(px1, py1);
          acumulado[0] += color[0]; acumulado[1] += color[1]; acumulado[2] += color[2];
        }
      }
      const total = MUESTRAS * MUESTRAS;
      const i = (y * n + x) * 3;
      px[i]     = Math.round(acumulado[0] / total);
      px[i + 1] = Math.round(acumulado[1] / total);
      px[i + 2] = Math.round(acumulado[2] / total);
    }
  }
  return px;

  function colorEn(dx, dy) {
    const d = Math.hypot(dx, dy);
    if (d <= rPunto) return ACENTO;
    /* La aguja: un rectángulo hacia arriba desde el centro */
    if (Math.abs(dx) <= anchoAguja && dy <= 0 && dy >= -(rInterno - 1)) return ACENTO;
    if (d <= R && d >= rInterno) {
      /* Ángulo desde arriba, en sentido horario, de 0 a 1 */
      let a = Math.atan2(dx, -dy);
      if (a < 0) a += Math.PI * 2;
      return (a / (Math.PI * 2)) <= 0.75 ? ACENTO : PISTA;
    }
    return FONDO;
  }
}

/* ---------------- salida ---------------- */

if (!fs.existsSync(SALIDA)) fs.mkdirSync(SALIDA, { recursive: true });

const PIEZAS = [
  { archivo: "icono-180.png", n: 180, escala: 0.80 },
  { archivo: "icono-192.png", n: 192, escala: 0.80 },
  { archivo: "icono-512.png", n: 512, escala: 0.80 },
  /* Maskable: Android recorta hasta un 20 % por lado, así que todo lo
     que importa tiene que caber en el 60 % central. */
  { archivo: "icono-512-maskable.png", n: 512, escala: 0.58 }
];

PIEZAS.forEach(p => {
  const buf = png(p.n, p.n, dibujar(p.n, p.escala));
  fs.writeFileSync(path.join(SALIDA, p.archivo), buf);
  console.log(p.archivo + "  " + p.n + "x" + p.n + "  " + Math.round(buf.length / 1024) + " KB");
});
