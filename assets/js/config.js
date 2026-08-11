/* ============================================================
   KAIRÓS — Configuración, límites, preajustes y textos.

   Aquí no hay lógica: son los datos que el resto de la app lee.
   Un solo sitio que tocar para cambiar duraciones o redacción.

   VERSION_APP tiene que coincidir con VERSION de sw.js. Si no,
   los dispositivos que ya la tienen instalada se quedan con la
   copia vieja. Lo comprueba `validar-datos.js` y el workflow.
   ============================================================ */

window.VERSION_APP = "1";

window.APP = {
  nombre: "Kairós",
  lema: "El momento oportuno",
  /* Kairós es el dios griego del instante justo. Los griegos separaban
     KRONOS (el tiempo que pasa, el del reloj) de KAIRÓS (el momento en
     que hay que actuar). Pomodoro va justo de eso: no de medir el
     tiempo, sino de decidir qué se hace con él. */
  clave: "kairos-v1"
};

/* Duraciones en MINUTOS. El resto de la app trabaja en milisegundos:
   la conversión ocurre en motor.js y en ningún otro sitio. */
window.POR_DEFECTO = {
  enfoque: 25,
  corto: 5,
  largo: 15,
  cadaCuantos: 4,      /* descanso largo cada N pomodoros */
  metaDiaria: 8,

  autoDescanso: true,  /* el método considera el descanso obligatorio */
  autoEnfoque: false,  /* el pomodoro siguiente se decide a conciencia */

  sonido: true,
  vibrar: true,
  pantalla: false,     /* Wake Lock: útil en el celular, molesto en el PC */

  tema: "oscuro",
  escala: 1
};

window.LIMITES = {
  enfoque:     { min: 5, max: 120, paso: 5, etiqueta: "Pomodoro",             unidad: " min" },
  corto:       { min: 1, max: 30,  paso: 1, etiqueta: "Descanso corto",       unidad: " min" },
  largo:       { min: 5, max: 60,  paso: 5, etiqueta: "Descanso largo",       unidad: " min" },
  cadaCuantos: { min: 2, max: 8,   paso: 1, etiqueta: "Largo cada",           unidad: " pomodoros" },
  metaDiaria:  { min: 1, max: 24,  paso: 1, etiqueta: "Meta del día",         unidad: " pomodoros" }
};

/* El clásico es el de Cirillo. Los otros existen porque 25 minutos no le
   sirven a todo el mundo ni a toda tarea, y forzarlos es la forma más
   rápida de abandonar el método. */
window.PRESETS = [
  { clave: "clasico", nombre: "Clásico",  detalle: "25 / 5 · largo 15 cada 4",
    cfg: { enfoque: 25, corto: 5,  largo: 15, cadaCuantos: 4 } },
  { clave: "corto",   nombre: "Arranque", detalle: "15 / 3 · largo 10 cada 4",
    cfg: { enfoque: 15, corto: 3,  largo: 10, cadaCuantos: 4 } },
  { clave: "hondo",   nombre: "Bloque hondo", detalle: "50 / 10 · largo 20 cada 3",
    cfg: { enfoque: 50, corto: 10, largo: 20, cadaCuantos: 3 } },
  { clave: "estudio", nombre: "Estudio",  detalle: "30 / 5 · largo 20 cada 4",
    cfg: { enfoque: 30, corto: 5,  largo: 20, cadaCuantos: 4 } }
];

/* Cada fase lleva su NOMBRE ESCRITO, no solo un color. */
window.FASES = {
  enfoque:  { nombre: "Enfoque",        corto: "ENFOQUE",  aviso: "Empieza el pomodoro",     fin: "Pomodoro terminado" },
  corto:    { nombre: "Descanso corto", corto: "DESCANSO", aviso: "Descanso corto",          fin: "Descanso terminado" },
  largo:    { nombre: "Descanso largo", corto: "LARGO",    aviso: "Descanso largo",          fin: "Descanso terminado" },
  espera:   { nombre: "En espera",      corto: "ESPERA",   aviso: "",                        fin: "" },
  inactivo: { nombre: "Listo",          corto: "LISTO",    aviso: "",                        fin: "" }
};

/* ============================================================
   LA GUÍA
   El método completo, no solo el temporizador. Se pinta en #/guia
   y también lo usan las pruebas para comprobar que no queda vacía.
   ============================================================ */
window.GUIA = [
  {
    titulo: "Qué es, en una frase",
    parrafos: [
      "Trabajas 25 minutos seguidos en UNA sola cosa, descansas 5, y cada cuatro rondas descansas 15 o 20. Cada bloque de 25 minutos se llama un pomodoro.",
      "Lo inventó Francesco Cirillo a finales de los 80, siendo estudiante, con un temporizador de cocina con forma de tomate. «Pomodoro» es tomate en italiano. De ahí el nombre, y de ahí que en esta app cuentes tomates."
    ]
  },
  {
    titulo: "Los cinco pasos",
    lista: [
      "PLANIFICA: al empezar el día, elige de tu lista lo que vas a hacer hoy y calcula cuántos pomodoros te va a costar cada cosa.",
      "SIGUE: pon el temporizador en 25 minutos y trabaja en eso y solo en eso.",
      "ANOTA: cuando suene, marca el pomodoro. Apunta también las veces que te interrumpieron.",
      "PROCESA: al final del día mira lo que salió: cuántos pomodoros, en qué, cuántas interrupciones.",
      "VISUALIZA: con esos datos ajusta tus cálculos de mañana. En una semana ya sabes cuántos pomodoros rinde tu día de verdad."
    ]
  },
  {
    titulo: "Las reglas que hacen que funcione",
    lista: [
      "EL POMODORO ES INDIVISIBLE. No existe medio pomodoro. O son 25 minutos enteros o no cuenta.",
      "SI LO ABANDONAS, NO CUENTA. Si algo urgente te obliga a cortar, el pomodoro se anula y se empieza de nuevo más tarde. En esta app ese botón se llama «Anular».",
      "SI TERMINAS ANTES, NO PARAS. Usa los minutos que sobran para repasar, pulir o aprender algo del mismo tema. El pomodoro suena cuando suena.",
      "EL DESCANSO ES OBLIGATORIO. No es un premio: es la parte que hace que el siguiente pomodoro rinda. Levántate, mira lejos, bebe agua. No revises el correo.",
      "UNA COSA POR POMODORO. Si la tarea te lleva más de 5 o 7 pomodoros, pártela. Si te lleva menos de uno, júntala con otras pequeñas."
    ]
  },
  {
    titulo: "Interrupciones: el corazón del método",
    parrafos: [
      "La parte que casi todas las apps se saltan y la que de verdad cambia el resultado. Cirillo distingue dos clases y las dos se ANOTAN en el momento, sin salir del pomodoro.",
      "INTERNA: la que te haces tú. Te acordaste de algo, te dio por mirar el celular, te entró la duda. Apúntala en una lista de «para luego» y sigue. En Kairós es el botón «Interna»."
    ],
    lista: [
      "EXTERNA: alguien te busca. El protocolo es: INFORMA de que estás ocupado, NEGOCIA cuándo lo atiendes, AGÉNDALO, y DEVUELVE la llamada cuando termines. En Kairós es el botón «Externa».",
      "Anotar no es burocracia: al final de la semana ves que te interrumpes tú mismo cuatro veces más de lo que te interrumpen los demás. Eso es lo que se puede arreglar."
    ]
  },
  {
    titulo: "El truco del bloque de 30",
    parrafos: [
      "25 de trabajo + 5 de descanso = 30 minutos exactos. Ese es el ladrillo con el que se planifica: un día de trabajo real da entre 8 y 14 pomodoros, no 16.",
      "Calcula en pomodoros, no en horas. «Esto son 3 pomodoros» se comprueba al final del día; «esto son dos horitas» no se comprueba nunca."
    ]
  },
  {
    titulo: "Errores típicos",
    lista: [
      "Usarlo solo como cronómetro y no anotar nada. Sin registro no hay método, hay un reloj.",
      "Saltarse los descansos porque «estaba en racha». Ahí es justo donde se rompe.",
      "Estimar de más para no quedar mal contigo mismo. Los datos de la semana pasada mandan.",
      "Cambiar los 25 minutos el primer día. Prueba el clásico una semana antes de tocarlo."
    ]
  }
];

/* Consejos que rotan en la pantalla de descanso. Cortos a propósito:
   se leen de reojo, levantándose de la silla. */
window.CONSEJOS_DESCANSO = [
  "Levántate. El descanso no se hace sentado.",
  "Mira algo lejano 20 segundos. Los ojos también trabajaron.",
  "Bebe agua.",
  "Estira el cuello y la espalda.",
  "No abras el correo: eso arranca otro pomodoro sin que te des cuenta.",
  "Respira hondo cinco veces, sin contar nada más.",
  "Camina hasta la ventana y vuelve."
];
