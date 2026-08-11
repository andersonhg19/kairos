/* ============================================================
   KAIRÓS — Configuración, límites, preajustes y textos.

   Aquí no hay lógica: son los datos que el resto de la app lee.
   Un solo sitio que tocar para cambiar duraciones o redacción.

   VERSION_APP tiene que coincidir con VERSION de sw.js. Si no,
   los dispositivos que ya la tienen instalada se quedan con la
   copia vieja. Lo comprueba `validar-datos.js` y el workflow.
   ============================================================ */

window.VERSION_APP = "5";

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

  /* --- avisos ---
     Un pitido de medio segundo no lo oye nadie que esté concentrado, que
     es justamente el estado en el que la app te deja. Por eso el aviso se
     REPITE y además habla: si te pierdes el sonido, la voz te dice qué
     pasó. Tocar la pantalla lo calla. */
  sonido: true,
  /* El trabajo de avisar lo hace la CUENTA ATRÁS: tres pitidos claros que
     te preparan. Lo que suena al final solo tiene que cerrar, no alarmar.
     Una campana corta basta; la sirena repetida convertía la app en un
     despertador y era peor que no avisar. */
  sonidoClave: "campana",
  volumen: 85,         /* porcentaje */
  repeticiones: 1,     /* veces que suena el toque final */
  insistente: false,   /* sonar hasta que la calles (tope: 2 minutos) */
  cuentaAtrasSeg: 3,   /* pitidos, uno por segundo, antes del final. 0 = apagada */
  tictac: false,       /* tic-tac durante el enfoque (ver nota abajo) */
  voz: true,
  vibrar: true,
  pantalla: false,     /* Wake Lock: útil en el celular, molesto en el PC */

  tema: "oscuro",
  escala: 1
};

window.LIMITES = {
  enfoque:      { min: 5, max: 120, paso: 5,  etiqueta: "Pomodoro",       unidad: " min" },
  corto:        { min: 1, max: 30,  paso: 1,  etiqueta: "Descanso corto", unidad: " min" },
  largo:        { min: 5, max: 60,  paso: 5,  etiqueta: "Descanso largo", unidad: " min" },
  cadaCuantos:  { min: 2, max: 8,   paso: 1,  etiqueta: "Largo cada",     unidad: " pomodoros" },
  metaDiaria:   { min: 1, max: 24,  paso: 1,  etiqueta: "Meta del día",   unidad: " pomodoros" },
  volumen:      { min: 0, max: 100, paso: 10, etiqueta: "Volumen",        unidad: " %" },
  repeticiones: { min: 1, max: 10,  paso: 1,  etiqueta: "Repetir el aviso", unidad: " veces" },
  /* Los temporizadores de intervalos avisan en los últimos 3 segundos; a
     5 se oye venir con margen. En 0 se apaga. */
  cuentaAtrasSeg: { min: 0, max: 10, paso: 1, etiqueta: "Cuenta atrás",   unidad: " s" }
};

/* Los controles del grupo de avisos, en este orden. */
window.CONTROLES_SONIDO = ["volumen", "repeticiones", "cuentaAtrasSeg"];

/* Los controles de duración que se pintan en Ajustes, en este orden.
   `volumen` y `repeticiones` viven en el grupo de avisos, no aquí. */
window.CONTROLES_TIEMPO = ["enfoque", "corto", "largo", "cadaCuantos", "metaDiaria"];

/* ============================================================
   SONIDOS

   Sintetizados, sin archivos: un mp3 son 30 KB que hay que cachear,
   servir y mantener; un oscilador son diez líneas y nunca falta.

   Cada sonido es una lista de golpes:
     f    frecuencia en Hz
     t    cuándo empieza, en segundos desde el inicio del toque
     d    cuánto dura
     g    volumen relativo (1 = el del ajuste)
     onda forma de onda
   ============================================================ */
window.SONIDOS = [
  {
    clave: "campana", nombre: "Campana", detalle: "Grave y con cola larga",
    dur: 1.8,
    golpes: [
      { f: 880,  t: 0,   d: 1.6, g: 1,    onda: "sine" },
      { f: 1760, t: 0,   d: 1.0, g: 0.34, onda: "sine" },
      { f: 2376, t: 0,   d: 0.6, g: 0.16, onda: "sine" },
      { f: 587,  t: 0.5, d: 1.2, g: 0.45, onda: "sine" }
    ]
  },
  {
    clave: "timbre", nombre: "Timbre", detalle: "Como un despertador",
    dur: 1.5,
    /* Alternancia rápida de dos tonos: es lo que hace que un despertador
       suene a despertador y no a nota musical. */
    golpes: (function () {
      var g = [];
      for (var i = 0; i < 14; i++) {
        g.push({ f: i % 2 ? 1046 : 830, t: i * 0.085, d: 0.09, g: 0.9, onda: "triangle" });
      }
      return g;
    })()
  },
  {
    clave: "marimba", nombre: "Marimba", detalle: "Suave, tres notas",
    dur: 1.3,
    golpes: [
      { f: 659,  t: 0,    d: 0.5, g: 1,   onda: "triangle" },
      { f: 880,  t: 0.16, d: 0.5, g: 1,   onda: "triangle" },
      { f: 1319, t: 0.32, d: 0.9, g: 0.9, onda: "triangle" }
    ]
  },
  {
    clave: "pitido", nombre: "Pitido", detalle: "Corto y seco",
    dur: 0.9,
    golpes: [
      { f: 1000, t: 0,    d: 0.13, g: 1, onda: "square" },
      { f: 1000, t: 0.22, d: 0.13, g: 1, onda: "square" },
      { f: 1000, t: 0.44, d: 0.22, g: 1, onda: "square" }
    ]
  },
  {
    /* Va la última y no es la de fábrica. Está en la banda que atraviesa el
       ruido (el oído es más sensible entre 2000 y 4000 Hz) y barre de
       frecuencia, que es lo que la vuelve urgente. Eso mismo la hace
       molesta: como sonido normal del día es insoportable, y ponerla por
       defecto fue un error. Se queda para quien trabaje con ruido de
       verdad, en onda triangular y con la mitad de barridos que tenía. */
    clave: "sirena", nombre: "Sirena", detalle: "Solo si hay mucho ruido · insistente",
    dur: 1.2,
    golpes: [
      { f: 1600, f2: 2600, t: 0,    d: 0.45, g: 0.85, onda: "triangle" },
      { f: 2600, f2: 1600, t: 0.55, d: 0.5,  g: 0.85, onda: "triangle" }
    ]
  }
];

/* Avisos cortos que no elige nadie: son señales, no alarmas.

   La cuenta atrás es la que más ha cambiado. Era un tic de 80 ms a 1320 Hz
   y sonaba a chasquido, no a cuenta atrás: Anderson solo oía «un pitido en
   el último segundo». Ahora son pitidos de 180 ms con onda triangular
   —tiene armónicos, así que se oye mucho más que una senoidal del mismo
   pico, sobre todo en el altavoz de un portátil— y el último cambia de
   tono, para que se note que ya viene. */
window.SENALES = {
  arranque:    [{ f: 880,  t: 0, d: 0.18, g: 0.7, onda: "sine" }],
  finDescanso: [{ f: 880,  t: 0, d: 0.22, g: 0.9, onda: "sine" },
                { f: 587,  t: 0.2, d: 0.3, g: 0.9, onda: "sine" }],
  /* Subidos a la banda de 1600–2400 Hz: es donde el oído es más sensible
     y donde el pitido se separa de una voz o de una canción de fondo.
     A 880 Hz competía con el vídeo y perdía. */
  cuentaAtras:      [{ f: 1600, t: 0, d: 0.18, g: 1, onda: "triangle" }],
  cuentaAtrasFinal: [{ f: 2400, t: 0, d: 0.32, g: 1, onda: "triangle" }],
  tic:         [{ f: 1200, t: 0, d: 0.012, g: 0.07, onda: "square" }],
  tac:         [{ f: 900,  t: 0, d: 0.012, g: 0.05, onda: "square" }]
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
    titulo: "El sonido no es un adorno",
    parrafos: [
      "El objetivo del método es que te olvides del reloj. Eso solo funciona si confías en que algo te va a avisar, así que el aviso tiene que oírse de verdad: en Kairós suena varias veces y además te lo dice por voz. Tocar la pantalla lo calla.",
      "También puedes activar el TIC-TAC durante el pomodoro. Suena raro al principio, pero es parte del invento: el temporizador de cocina de Cirillo hacía tic-tac, y él mismo cuenta que «el tic-tac se vuelve un sonido tranquilizador: está sonando, estoy trabajando, y todo va bien». Al rato dejas de oírlo."
    ],
    lista: [
      "Si trabajas con vídeos, música o auriculares, usa el sonido SIRENA: está en la banda de 2000 a 4000 Hz, que es donde el oído es más sensible y donde un aviso se separa de las voces. Una campana grave compite con el vídeo y pierde.",
      "ACTIVA LAS NOTIFICACIONES. Es el único aviso que se dibuja encima de lo que estés mirando, y se queda ahí hasta que lo cierras.",
      "Si te vas de la silla, activa «insistir hasta que la calle»: sonará hasta dos minutos o hasta que toques la pantalla.",
      "Prueba el aviso desde Ajustes antes de fiarte de él. El navegador no deja sonar a una página con la que nadie ha interactuado todavía.",
      "Lo que NO se puede: bajarle el volumen a un vídeo de otra pestaña. Ningún navegador lo permite, y es a propósito."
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
