/* ============================================================
   VOZ

   El aviso que no se puede perder. Un pitido, por largo que sea,
   compite con la música, con la conversación de al lado y con la
   propia concentración. Una frase corta en español, no.

   Es la red de seguridad del sistema de avisos: si el sonido no
   llegó, la voz dice qué pasó y qué toca ahora.

   Reglas:
   · Frases CORTAS. Se escuchan de espaldas a la pantalla.
   · Se cancela lo anterior antes de hablar: dos avisos encimados
     no se entienden y encima se alargan.
   · Si el navegador no trae síntesis de voz, no pasa nada: quedan
     el sonido, la vibración y la notificación.
   ============================================================ */

window.Voz = (function () {
  "use strict";

  var vozElegida = null;
  var buscada = false;

  function disponible() {
    return typeof window.speechSynthesis !== "undefined" &&
           typeof window.SpeechSynthesisUtterance !== "undefined";
  }

  /* La lista de voces llega tarde en algunos navegadores (Chrome la
     carga de forma asíncrona), así que se busca al vuelo y se recuerda. */
  function buscarVoz() {
    if (buscada && vozElegida) return vozElegida;
    try {
      var voces = window.speechSynthesis.getVoices() || [];
      if (!voces.length) return null;      /* todavía no están: se reintenta luego */
      buscada = true;
      /* Preferencia: español de América, luego cualquier español. */
      vozElegida =
        voces.filter(function (v) { return /^es[-_](CO|MX|US|AR|CL|PE)/i.test(v.lang); })[0] ||
        voces.filter(function (v) { return /^es/i.test(v.lang); })[0] ||
        null;
      return vozElegida;
    } catch (e) { return null; }
  }

  function decir(texto) {
    if (!texto || !disponible()) return false;
    if (!Guardado.prefs().voz) return false;
    try {
      window.speechSynthesis.cancel();
      var frase = new window.SpeechSynthesisUtterance(String(texto));
      var v = buscarVoz();
      if (v) { frase.voice = v; frase.lang = v.lang; }
      else frase.lang = "es-ES";
      frase.rate = 1;
      frase.pitch = 1;
      frase.volume = Math.max(0, Math.min(1, Guardado.prefs().volumen / 100));
      window.speechSynthesis.speak(frase);
      return true;
    } catch (e) { return false; }
  }

  function callar() {
    if (!disponible()) return;
    try { window.speechSynthesis.cancel(); } catch (e) {}
  }

  /* Se pide la lista de voces en cuanto se pueda, para que la primera
     frase ya salga en español y no con la voz por defecto del sistema. */
  if (disponible()) {
    buscarVoz();
    try {
      window.speechSynthesis.addEventListener("voiceschanged", function () {
        buscada = false;
        buscarVoz();
      });
    } catch (e) {}
  }

  return { decir: decir, callar: callar, disponible: disponible };
})();
