/* ============================================================
   KAIRÓS — pantallas, rutas y pegamento

   Lo único que toca el DOM. La lógica vive en motor.js (el
   temporizador), tareas.js (la lista) y almacenamiento.js (los
   datos); aquí solo se pinta y se conectan botones.

   El latido va a 250 ms, pero NO es quien mide el tiempo: solo
   pregunta la hora y repinta. Quien decide qué fase toca es el
   motor, comparando marcas de reloj. Ver la cabecera de motor.js.

   Se repinta la pantalla entera solo cuando cambia algo de fondo
   (la fase, la pausa, la tarea); entre tanto se tocan tres nodos:
   el número, el anillo y el título de la pestaña. Repintar todo
   cuatro veces por segundo se lleva el foco del teclado por
   delante y hace parpadear al lector de pantalla.
   ============================================================ */

(function () {
  "use strict";

  var VUELTA = 282.7;                 /* 2·π·45, el perímetro del anillo */
  var LATIDO = 250;

  var contenido, anuncio, banderin, banderinTexto, banderinAcciones, panel, btnAjustes;
  var prefs = null;
  var vista = "temporizador";
  var pendiente = null;               /* pomodoro contado que aún se puede deshacer */
  var latido = null;
  var ultimoSegundo = -1;             /* para no repetir el aviso de cuenta atrás */
  var diasRegistro = 7;               /* cuántos días muestra el gráfico */
  var avisoProgramadoPara = 0;        /* fin de fase para el que ya hay aviso encolado */
  var tituloAlerta = "";              /* título de alarma en la pestaña, si lo hay */
  var parpadeo = null;

  /* ============================================================
     UTILIDADES
     ============================================================ */

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function mmss(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  function hhmm(ms) {
    var d = new Date(ms);
    return String(d.getHours()).padStart(2, "0") + ":" +
           String(d.getMinutes()).padStart(2, "0");
  }

  /* Duración larga en palabras: «1 h 25 min». Para el registro, donde
     «5100 s» no le dice nada a nadie. */
  function enPalabras(segundos) {
    var m = Math.round(segundos / 60);
    if (m < 60) return m + " min";
    return Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min";
  }

  /* A qué hora terminarías si hicieras `n` pomodoros más, contando los
     descansos que van en medio —incluido el largo cuando toque— y lo que
     le quede a la fase de ahora.

     Es el dato que convierte «me faltan 6 pomodoros» en una decisión:
     seis pomodoros son tres horas y media, no «un rato». */
  function horaFinDe(n) {
    if (!n || n <= 0) return null;
    var est = Motor.estado(Date.now());
    var ms = 0;
    var serie = est.completados;
    var faltan = n;

    function descanso() {
      if (serie >= prefs.cadaCuantos) { serie = 0; return prefs.largo * 60000; }
      return prefs.corto * 60000;
    }

    if (est.fase === "enfoque") {
      ms += est.restanteMs;
      faltan--; serie++;
      if (faltan > 0) ms += descanso();
    } else if (est.fase === "corto" || est.fase === "largo") {
      ms += est.restanteMs;
      if (est.fase === "largo") serie = 0;
    } else if (est.fase === "espera" && est.proxima !== "enfoque") {
      ms += (est.proxima === "largo" ? prefs.largo : prefs.corto) * 60000;
      if (est.proxima === "largo") serie = 0;
    }

    while (faltan > 0) {
      ms += prefs.enfoque * 60000;
      faltan--; serie++;
      if (faltan > 0) ms += descanso();
    }
    return Date.now() + ms;
  }

  /* Puntos de progreso. Nunca solo puntos: siempre van con su cifra al
     lado, porque un color o una forma no informan por sí solos. */
  function puntos(hechos, total) {
    var h = "";
    var tope = Math.min(total, 24);
    for (var i = 0; i < tope; i++) {
      h += '<span class="punto" data-lleno="' + (i < hechos ? "si" : "no") + '" aria-hidden="true"></span>';
    }
    if (hechos > tope) h += '<span class="punto-mas" aria-hidden="true">+' + (hechos - tope) + '</span>';
    return '<span class="puntos">' + h + "</span>";
  }

  function nombreFase(f) {
    return (window.FASES[f] || window.FASES.inactivo).nombre;
  }

  function decir(texto) {
    if (anuncio) anuncio.textContent = texto;
  }

  /* ============================================================
     BANDERÍN — lo que pasó mientras no mirabas
     ============================================================ */

  function mostrarBanderin(texto, acciones) {
    banderinTexto.textContent = texto;
    banderinAcciones.innerHTML = (acciones || []).map(function (a) {
      return '<button class="btn-ajuste" data-accion="' + a.accion + '">' + esc(a.texto) + "</button>";
    }).join("");
    banderin.hidden = false;
  }

  function ocultarBanderin() {
    banderin.hidden = true;
    banderinTexto.textContent = "";
    banderinAcciones.innerHTML = "";
  }

  /* ============================================================
     EVENTOS DEL MOTOR
     ============================================================ */

  function procesar(eventos, ahora) {
    /* Al encadenar, la fase nueva arranca en el mismo instante en que
       terminó la anterior. El pitido de arranque se montaría encima de la
       alarma y solo conseguiría enturbiarla: si acaba de sonar la alarma,
       ese arranque sobra. */
    var acabaDeSonar = eventos.some(function (ev) { return ev.tipo === "faseTerminada"; });

    eventos.forEach(function (ev) {
      if (ev.tipo === "faseTerminada") alTerminarFase(ev);
      else if (ev.tipo === "faseIniciada" && ev.automatica) {
        if (!acabaDeSonar) Avisos.senal("arranque");
        decir("Empieza " + nombreFase(ev.fase).toLowerCase());
      } else if (ev.tipo === "caducado") {
        mostrarBanderin(
          "Había un " + nombreFase(ev.fase).toLowerCase() + " corriendo desde hace horas " +
          "(terminaba a las " + hhmm(ev.en) + "). No se contó.",
          [{ accion: "cerrar", texto: "Entendido" }]);
      }
    });

    var est = Motor.estado(ahora);
    if (est.enMarcha) Avisos.pedirBloqueo(); else Avisos.soltarBloqueo();
    ajustarTicTac();
    sincronizarAviso();
    Guardado.guardarSesion(Motor.serializar());

    /* Al cambiar de fase la pantalla cambia entera. Si te habías
       desplazado, el nombre de la fase nueva se queda arriba, fuera de
       la vista, justo cuando es lo único que importa. */
    var cambio = eventos.some(function (ev) {
      return ev.tipo === "faseTerminada" || ev.tipo === "faseIniciada";
    });
    if (cambio && vista === "temporizador" && window.scrollTo) window.scrollTo(0, 0);
  }

  function alTerminarFase(ev) {
    var segundos = Math.round(ev.duracionMs / 1000);

    if (ev.fase === "enfoque") {
      Guardado.anotarPomodoro(segundos, ev.en);
      Guardado.anotarInterrupciones(ev.internas, ev.externas, ev.en);
      Tareas.apuntarPomodoro(ev.tareaId, ev.internas, ev.externas);
      pendiente = { segundos: segundos, en: ev.en, tareaId: ev.tareaId };
      var hechos = Guardado.dia().pomodoros;
      alertarPestana("⏰ ¡TERMINÓ EL POMODORO!");
      Avisos.anunciar("finEnfoque",
        "Pomodoro terminado",
        "Tómate el " + nombreFase(ev.proxima).toLowerCase() + ".",
        /* La frase dice el número: enterarte de que van cinco es parte
           del método, y así el aviso sirve aunque no mires la pantalla. */
        "Pomodoro terminado. " + (hechos === 1 ? "Va uno hoy." : "Van " + hechos + " hoy.") +
        " " + nombreFase(ev.proxima) + " de " +
        (ev.proxima === "largo" ? prefs.largo : prefs.corto) + " minutos.");
      decir("Pomodoro terminado. " + nombreFase(ev.proxima) + ".");
    } else {
      alertarPestana("⏰ ¡SE ACABÓ EL DESCANSO!");
      Avisos.anunciar("finDescanso",
        "Descanso terminado", "A por el siguiente pomodoro.",
        "Se acabó el descanso. A por el siguiente pomodoro.");
      decir("Descanso terminado.");
    }

    /* Que el aviso haya llegado tarde no es un detalle: si la fase acabó
       hace veinte minutos, la persona necesita saberlo antes de fiarse
       de la cuenta del día. */
    if (ev.atrasoMs > Motor._TOLERANCIA_MS) {
      var texto = nombreFase(ev.fase) + " terminó a las " + hhmm(ev.en) +
                  ", mientras la app estaba en segundo plano.";
      var acciones = [{ accion: "cerrar", texto: "Entendido" }];
      if (ev.fase === "enfoque") {
        texto += " Se contó como pomodoro hecho.";
        acciones.unshift({ accion: "descontar", texto: "No contarlo" });
      }
      mostrarBanderin(texto, acciones);
    }
  }

  function descontarPendiente() {
    if (!pendiente) return;
    Guardado.quitarPomodoro(pendiente.segundos, pendiente.en);
    Tareas.quitarPomodoro(pendiente.tareaId);
    pendiente = null;
    ocultarBanderin();
    pintar();
  }

  /* ============================================================
     LATIDO
     ============================================================ */

  function latir() {
    var ahora = Date.now();
    var eventos = Motor.tic(ahora);
    if (eventos.length) {
      procesar(eventos, ahora);
      pintar();
      return;
    }
    cuentaAtras(ahora);
    if (vista === "temporizador") refrescarReloj(ahora);
    refrescarTitulo(ahora);
  }

  /* Un pitido por segundo en los últimos segundos de la fase, como los
     temporizadores de intervalos. Sirve para tres cosas: te deja cerrar
     la frase que estabas escribiendo, te avisa sin mirar la pantalla, y
     te confirma que el sonido funciona antes de que termine nada.

     El último pitido cambia de tono. Sin eso son N pitidos iguales y no
     se sabe cuál era el último. */
  function cuentaAtras(ahora) {
    var est = Motor.estado(ahora);
    if (!est.enMarcha) { ultimoSegundo = -1; return; }
    var quedan = Math.ceil(est.restanteMs / 1000);
    if (quedan === ultimoSegundo) return;
    ultimoSegundo = quedan;
    if (quedan < 1 || quedan > prefs.cuentaAtrasSeg) return;
    Avisos.senal(quedan === 1 ? "cuentaAtrasFinal" : "cuentaAtras");
  }

  function refrescarTitulo(ahora) {
    /* Con la pestaña en alarma manda la alarma: el título es lo único de
       la app que se ve desde otra pestaña, y ahí no interesa la cuenta. */
    if (tituloAlerta) return;
    var est = Motor.estado(ahora);
    var base = window.APP.nombre;
    var t = base;
    if (est.fase === "enfoque" || est.fase === "corto" || est.fase === "largo") {
      t = mmss(est.restanteMs) + (est.pausado ? " ⏸ " : " · ") +
          window.FASES[est.fase].corto.toLowerCase() + " · " + base;
    } else if (est.fase === "espera") {
      t = "Toca " + nombreFase(est.proxima).toLowerCase() + " · " + base;
    }
    if (document.title !== t) document.title = t;
  }

  function refrescarReloj(ahora) {
    var est = Motor.estado(ahora);
    var numero = document.getElementById("relojNumero");
    if (!numero) return;
    var texto = (est.fase === "espera" || est.fase === "inactivo")
      ? mmss(duracionPrevista(est) * 60000)
      : mmss(est.restanteMs);
    if (numero.textContent !== texto) {
      numero.textContent = texto;
      numero.setAttribute("aria-label", texto.replace(":", " minutos ") + " segundos");
    }
    var anillo = document.getElementById("anillo");
    if (anillo) {
      anillo.setAttribute("stroke-dashoffset", (VUELTA * est.fraccion).toFixed(1));
    }
  }

  /* Cuánto durará lo próximo, para que el reloj en reposo no marque 0:00 */
  function duracionPrevista(est) {
    var fase = est.fase === "espera" ? est.proxima : "enfoque";
    return prefs[fase === "enfoque" ? "enfoque" : fase];
  }

  /* ============================================================
     VISTA: TEMPORIZADOR
     ============================================================ */

  function pintarTemporizador(est) {
    var faseVisual = est.fase === "espera" ? est.proxima : est.fase;
    var tarea = Tareas.activa();
    var hoy = Guardado.dia();

    var h = '<section class="pantalla" data-fase="' + faseVisual + '">';

    h += '<p class="fase-nombre">' +
           (est.fase === "inactivo" ? "Listo para empezar"
            : est.fase === "espera" ? "Toca " + nombreFase(est.proxima).toLowerCase()
            : nombreFase(est.fase)) +
         "</p>";

    h += '<div class="reloj">' +
           '<svg class="anillo-svg" viewBox="0 0 100 100" aria-hidden="true" focusable="false">' +
             '<circle class="anillo-fondo" cx="50" cy="50" r="45"></circle>' +
             '<circle class="anillo-progreso" id="anillo" cx="50" cy="50" r="45"' +
               ' stroke-dasharray="' + VUELTA + '" stroke-dashoffset="0"></circle>' +
           "</svg>" +
           '<p class="reloj-numero" id="relojNumero">0:00</p>' +
         "</div>";

    if (est.pausado) h += '<p class="reloj-estado">⏸ En pausa</p>';

    /* Dónde vas en la serie. Con el número escrito, no solo los puntos. */
    var hechosSerie = Math.min(est.completados, est.cadaCuantos);
    h += '<p class="serie">' + puntos(hechosSerie, est.cadaCuantos) +
         '<span class="serie-texto">' + hechosSerie + " de " + est.cadaCuantos +
         " hasta el descanso largo</span></p>";

    /* En el descanso, lo útil no es la tarea sino levantarse de la silla.
       El consejo se elige por el número de pomodoro, no al azar: así no
       cambia cada vez que se repinta la pantalla. */
    if (est.fase === "corto" || est.fase === "largo") {
      var consejos = window.CONSEJOS_DESCANSO;
      h += '<div class="tarjeta">' +
             '<p class="etiqueta">Aprovecha el descanso</p>' +
             "<p>" + esc(consejos[hoy.pomodoros % consejos.length]) + "</p>" +
           "</div>" +
           '<div class="acciones">' + botonesDe(est) + "</div></section>";
      return h;
    }

    /* Tarea activa */
    h += '<div class="tarjeta tarea-activa">';
    if (tarea) {
      h += '<p class="etiqueta">En qué estás</p>' +
           '<p class="tarea-activa-texto">' + esc(tarea.texto) + "</p>" +
           '<p class="tarea-activa-cuenta">' + puntos(tarea.hechos, tarea.estimados) +
           '<span class="serie-texto">' + tarea.hechos + " de " + tarea.estimados +
           " pomodoros estimados</span></p>";
    } else {
      h += '<p class="etiqueta">En qué estás</p>' +
           '<p class="tarea-activa-texto tenue">Sin tarea elegida</p>' +
           '<p class="nota-ajuste">El método pide una sola cosa por pomodoro. ' +
           'Elige una en Tareas y el pomodoro se le apunta a ella.</p>';
    }
    h += '<a class="btn-ajuste" href="#/tareas">' +
         (tarea ? "Cambiar de tarea" : "Elegir tarea") + "</a></div>";

    /* Acciones */
    h += '<div class="acciones">' + botonesDe(est) + "</div>";

    /* El aviso que de verdad te alcanza si estás en otra pestaña. Se pide
       aquí y no al cargar la app porque el permiso solo se puede pedir
       desde un gesto, y porque pedirlo nada más entrar es la forma más
       rápida de que te digan que no. */
    if (Avisos.permisoNotificaciones() === "default") {
      h += '<div class="tarjeta aviso-permiso">' +
             '<p class="etiqueta">¿No te enteras de cuándo termina?</p>' +
             "<p>Las notificaciones son el único aviso que se dibuja <strong>encima " +
             "de lo que estés mirando</strong> —un vídeo, otra pestaña, otro programa— " +
             "y se queda ahí hasta que lo cierras.</p>" +
             '<button class="btn-grande btn-principal" data-accion="notificaciones">' +
             "Activar notificaciones</button>" +
           "</div>";
    }

    /* Interrupciones: solo tienen sentido dentro de un pomodoro */
    if (est.fase === "enfoque") {
      h += '<div class="tarjeta interrupciones">' +
             '<p class="etiqueta">¿Te interrumpieron? Anótalo y sigue</p>' +
             '<div class="fila-doble">' +
               '<button class="btn-ajuste" data-accion="interna">✋ Yo mismo · ' + est.internas + "</button>" +
               '<button class="btn-ajuste" data-accion="externa">☎ Alguien · ' + est.externas + "</button>" +
             "</div>" +
             /* El paso que le falta a casi todas las apps: lo que se te
                cruzó por la cabeza se APUNTA como tarea para luego. Es
                literalmente el protocolo de Cirillo, y es lo que permite
                soltarlo sin volver a pensarlo. */
             '<form class="apunte" id="apunte">' +
               '<label class="campo">' +
                 '<span class="solo-lectores">Apuntar lo que se te cruzó</span>' +
                 '<input type="text" id="apunteTexto" maxlength="' + Tareas.MAX_TEXTO + '"' +
                 ' placeholder="¿Qué se te cruzó? Apúntalo para luego" autocomplete="off">' +
               "</label>" +
               '<button class="btn-ajuste" type="submit">Apuntar</button>' +
             "</form>" +
             '<p class="nota-ajuste">Anotar no rompe el pomodoro. Salir de él, sí. ' +
             "Lo que apuntes se guarda como tarea nueva.</p>" +
           "</div>";
    }

    /* Meta del día, con la hora a la que la alcanzarías */
    var faltanMeta = Math.max(0, prefs.metaDiaria - hoy.pomodoros);
    var finMeta = horaFinDe(faltanMeta);
    h += '<div class="tarjeta meta-dia">' +
           '<p class="etiqueta">Hoy</p>' +
           '<p class="meta-cuenta">' + puntos(hoy.pomodoros, prefs.metaDiaria) +
           '<span class="serie-texto">' + hoy.pomodoros + " de " + prefs.metaDiaria +
           " pomodoros · " + enPalabras(hoy.segundos) + "</span></p>" +
           (finMeta
             ? '<p class="nota-ajuste">Te faltan ' + faltanMeta +
               ": si sigues sin parar, llegas a la meta a las <strong>" +
               hhmm(finMeta) + "</strong>.</p>"
             : '<p class="nota-ajuste">Meta del día cumplida.</p>') +
         "</div>";

    h += "</section>";
    return h;
  }

  function botonesDe(est) {
    if (est.fase === "inactivo") {
      return '<button class="btn-grande btn-principal" data-accion="empezar">▶ Empezar pomodoro</button>';
    }
    if (est.fase === "espera") {
      var b = '<button class="btn-grande btn-principal" data-accion="empezar">▶ Empezar ' +
              nombreFase(est.proxima).toLowerCase() + "</button>";
      if (est.proxima !== "enfoque") {
        b += '<button class="btn-grande btn-secundario" data-accion="saltar">Saltar el descanso</button>';
      }
      return b;
    }
    var h = '<div class="fila-doble">' +
              '<button class="btn-grande btn-principal" data-accion="pausa">' +
                (est.pausado ? "▶ Reanudar" : "⏸ Pausar") + "</button>" +
              '<button class="btn-grande btn-secundario" data-accion="mas">＋5 min</button>' +
            "</div>";
    if (est.fase === "enfoque") {
      h += '<button class="btn-grande btn-peligro" data-accion="anular">Anular el pomodoro</button>' +
           '<p class="nota-ajuste">Anular es la regla del método: un pomodoro que se ' +
           'interrumpe no cuenta y se empieza otro entero más tarde.</p>';
    } else {
      h += '<button class="btn-grande btn-secundario" data-accion="saltar">Saltar el descanso</button>';
    }
    return h;
  }

  /* ============================================================
     VISTA: TAREAS
     ============================================================ */

  function pintarTareas() {
    var lista = Tareas.listar();
    var r = Tareas.resumen();
    var pendientes = lista.filter(function (t) { return !t.hecha; });
    var hechas = lista.filter(function (t) { return t.hecha; });

    var h = '<section class="pantalla-lista">' +
      '<h2 class="titulo-seccion">Tareas de hoy</h2>' +
      '<form class="alta-tarea" id="altaTarea">' +
        '<label class="campo">' +
          '<span class="etiqueta">Qué vas a hacer</span>' +
          '<input type="text" id="tareaTexto" maxlength="' + Tareas.MAX_TEXTO + '" required ' +
                 'placeholder="Terminar el informe de agosto" autocomplete="off">' +
        "</label>" +
        '<label class="campo campo-corto">' +
          '<span class="etiqueta">Pomodoros</span>' +
          '<input type="number" id="tareaEstimados" min="1" max="20" value="1" inputmode="numeric">' +
        "</label>" +
        '<button class="btn-grande btn-principal" type="submit">Añadir</button>' +
      "</form>";

    if (pendientes.length) {
      var fin = horaFinDe(r.restantes);
      h += '<p class="resumen-lista">' + r.pendientes + " pendientes · faltan " +
           r.restantes + " pomodoros" +
           (fin ? ". Si los haces seguidos, terminas a las <strong>" +
                  hhmm(fin) + "</strong>" : "") + "</p>";
    }

    h += '<ul class="lista-tareas">';
    if (!lista.length) {
      h += '<li class="vacio">Todavía no hay tareas. Escribe la primera arriba: ' +
           'planificar el día es el primer paso del método, no un extra.</li>';
    }
    pendientes.concat(hechas).forEach(function (t) {
      h += filaTarea(t);
    });
    h += "</ul>";

    if (hechas.length) {
      h += '<button class="btn-ajuste" data-accion="limpiar">Quitar las ' + hechas.length +
           " hechas</button>";
    }
    h += "</section>";
    return h;
  }

  function filaTarea(t) {
    var aviso = "";
    if (!t.hecha && t.estimados > Tareas.AVISO_LARGA) {
      aviso = '<p class="aviso-tarea">Son más de ' + Tareas.AVISO_LARGA +
              " pomodoros: el método pide partirla en trozos más pequeños.</p>";
    }
    return '<li class="tarea" data-id="' + t.id + '"' +
             (t.activa && !t.hecha ? ' data-activa="si"' : "") +
             (t.hecha ? ' data-hecha="si"' : "") + ">" +
      '<div class="tarea-fila">' +
        '<label class="casilla-tarea">' +
          '<input type="checkbox" data-accion="hecha"' + (t.hecha ? " checked" : "") +
          ' aria-label="Marcar «' + esc(t.texto) + '» como hecha">' +
          '<span class="tarea-texto">' + esc(t.texto) + "</span>" +
        "</label>" +
        '<button class="btn-icono" data-accion="borrar" aria-label="Borrar «' + esc(t.texto) + '»">✕</button>' +
      "</div>" +
      '<p class="tarea-cuenta">' + puntos(t.hechos, t.estimados) +
        '<span class="serie-texto">' + t.hechos + " de " + t.estimados + " pomodoros" +
        (t.internas + t.externas ? " · " + (t.internas + t.externas) + " interrupciones" : "") +
      "</span>" +
      /* La estimación se corrige aquí mismo: el método vive de ajustarla
         cuando ves que te quedaste corto, no de borrar y volver a crear. */
      (t.hecha ? "" :
        '<span class="estimar">' +
          '<button class="btn-icono" data-accion="menosEst"' +
            ' aria-label="Estimar un pomodoro menos para «' + esc(t.texto) + '»">−</button>' +
          '<button class="btn-icono" data-accion="masEst"' +
            ' aria-label="Estimar un pomodoro más para «' + esc(t.texto) + '»">+</button>' +
        "</span>") +
      "</p>" +
      aviso +
      (t.hecha ? "" :
        '<div class="tarea-acciones">' +
          '<button class="btn-ajuste" data-accion="activar"' +
            (t.activa ? ' aria-pressed="true"' : ' aria-pressed="false"') + ">" +
            (t.activa ? "✓ Es la de ahora" : "Trabajar en esta") + "</button>" +
          '<button class="btn-icono" data-accion="subir" aria-label="Subir">▲</button>' +
          '<button class="btn-icono" data-accion="bajar" aria-label="Bajar">▼</button>' +
        "</div>") +
    "</li>";
  }

  /* ============================================================
     VISTA: REGISTRO
     ============================================================ */

  function pintarRegistro() {
    var hoy = Guardado.dia();
    var dias = Guardado.ultimosDias(diasRegistro);
    var racha = Guardado.racha();
    var total = Guardado.totales();
    var tope = Math.max(prefs.metaDiaria, 1);
    dias.forEach(function (d) { if (d.pomodoros > tope) tope = d.pomodoros; });

    var semana = dias.reduce(function (a, d) { return a + d.pomodoros; }, 0);
    var segSemana = dias.reduce(function (a, d) { return a + d.segundos; }, 0);

    var h = '<section class="pantalla-lista">' +
      '<h2 class="titulo-seccion">Registro</h2>' +

      '<div class="tarjeta">' +
        '<p class="etiqueta">Hoy</p>' +
        '<p class="cifra-grande">' + hoy.pomodoros +
          '<span class="cifra-unidad"> pomodoros</span></p>' +
        '<p class="meta-cuenta">' + puntos(hoy.pomodoros, prefs.metaDiaria) +
        '<span class="serie-texto">meta: ' + prefs.metaDiaria + "</span></p>" +
        '<p class="dato">Tiempo enfocado: <strong>' + enPalabras(hoy.segundos) + "</strong></p>" +
        '<p class="dato">Interrupciones: <strong>' + hoy.internas + "</strong> tuyas · " +
          "<strong>" + hoy.externas + "</strong> de fuera</p>" +
      "</div>" +

      '<div class="tarjeta">' +
        '<div class="cabecera-tarjeta">' +
          '<p class="etiqueta">Últimos ' + diasRegistro + " días</p>" +
          '<div class="fila-botones fila-rango">' +
            '<button class="btn-ajuste" data-accion="dias7" aria-pressed="' +
              (diasRegistro === 7 ? "true" : "false") + '">7</button>' +
            '<button class="btn-ajuste" data-accion="dias30" aria-pressed="' +
              (diasRegistro === 30 ? "true" : "false") + '">30</button>' +
          "</div>" +
        "</div>" +
        '<div class="barras">';

    dias.forEach(function (d) {
      var alto = Math.round((d.pomodoros / tope) * 100);
      /* Una letra: siete etiquetas de tres letras no caben en 320 px con
         la letra al 180 %. La fecha completa va en el aria-label.
         Con 30 días se rotula solo el día del mes cada cinco, o no se lee. */
      var nombre = diasRegistro <= 7
        ? ["D", "L", "M", "X", "J", "V", "S"][diaSemana(d.fecha)]
        : (Number(d.fecha.slice(8)) % 5 === 0 ? d.fecha.slice(8) : "");
      h += '<div class="barra-col">' +
             '<span class="barra-cifra">' + (diasRegistro <= 7 ? d.pomodoros : "") + "</span>" +
             '<div class="barra" style="--alto:' + alto + '%" ' +
                  'role="img" aria-label="' + d.fecha + ": " + d.pomodoros + ' pomodoros"></div>' +
             '<span class="barra-dia">' + nombre + "</span>" +
           "</div>";
    });

    h += "</div>" +
        '<p class="dato">' + semana + " pomodoros en estos " + diasRegistro + " días · " +
          enPalabras(segSemana) + " enfocados</p>" +
      "</div>" +

      '<div class="tarjeta">' +
        '<p class="etiqueta">Constancia</p>' +
        '<p class="cifra-grande">' + racha + '<span class="cifra-unidad"> días seguidos</span></p>' +
        '<p class="nota-ajuste">Cuenta los días con al menos un pomodoro. Hoy sin ninguno ' +
        "todavía no rompe la racha; el día no ha terminado.</p>" +
      "</div>" +

      '<div class="tarjeta">' +
        '<p class="etiqueta">Desde el principio</p>' +
        '<p class="dato">Este mes: <strong>' + total.mes + "</strong> pomodoros · " +
          enPalabras(total.segundosMes) + "</p>" +
        '<p class="dato">En total: <strong>' + total.pomodoros + "</strong> pomodoros en " +
          total.dias + " días · " + enPalabras(total.segundos) + " enfocados</p>" +
        '<p class="dato">Interrupciones: <strong>' + total.internas + "</strong> tuyas · " +
          "<strong>" + total.externas + "</strong> de fuera" +
          (total.internas + total.externas > 0
            ? " (" + Math.round(total.internas * 100 / (total.internas + total.externas)) +
              " % te las haces tú)"
            : "") + "</p>" +
      "</div>" +

      '<p class="nota-ajuste">Todo esto vive solo en este dispositivo. ' +
      "Desde Ajustes puedes descargar una copia, cargarla en otro y sacar el " +
      "registro en CSV para abrirlo en una hoja de cálculo.</p>" +
    "</section>";
    return h;
  }

  function diaSemana(fecha) {
    var p = fecha.split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12).getDay();
  }

  /* ============================================================
     VISTA: GUÍA
     ============================================================ */

  function pintarGuia() {
    var h = '<section class="pantalla-lista">' +
      '<h2 class="titulo-seccion">Cómo funciona</h2>' +
      '<p class="subtitulo">' + esc(window.APP.nombre) + " — " + esc(window.APP.lema) +
      ". La técnica completa, en cinco minutos de lectura.</p>";

    window.GUIA.forEach(function (s) {
      h += '<div class="tarjeta">' +
             "<h3>" + esc(s.titulo) + "</h3>";
      (s.parrafos || []).forEach(function (p) { h += "<p>" + esc(p) + "</p>"; });
      if (s.lista) {
        h += "<ul class=\"lista-guia\">";
        s.lista.forEach(function (li) { h += "<li>" + esc(li) + "</li>"; });
        h += "</ul>";
      }
      h += "</div>";
    });

    h += '<div class="tarjeta">' +
           "<h3>Atajos</h3>" +
           "<p>La barra espaciadora empieza y pausa el temporizador. " +
           "La tecla Escape cierra los ajustes.</p>" +
         "</div>";
    h += "</section>";
    return h;
  }

  /* ============================================================
     PINTADO Y RUTAS
     ============================================================ */

  /* Repinta la vista entera. Se llama solo cuando cambia algo de fondo,
     nunca desde el latido: entre pintados, `refrescarReloj` toca el número
     y el anillo, que es todo lo que se mueve cuatro veces por segundo. */
  function pintar() {
    var ahora = Date.now();
    var est = Motor.estado(ahora);
    var h = "";
    if (vista === "tareas") h = pintarTareas();
    else if (vista === "registro") h = pintarRegistro();
    else if (vista === "guia") h = pintarGuia();
    else h = pintarTemporizador(est);

    contenido.innerHTML = h;
    document.querySelectorAll(".pestana").forEach(function (a) {
      a.setAttribute("aria-current", a.dataset.vista === vista ? "page" : "false");
    });
    if (vista === "temporizador") refrescarReloj(ahora);
    refrescarTitulo(ahora);
  }

  function enrutar() {
    var hash = location.hash || "#/";
    var mapa = { "#/": "temporizador", "#/tareas": "tareas",
                 "#/registro": "registro", "#/guia": "guia" };
    var nueva = mapa[hash];
    if (!nueva) {                      /* ruta inventada: al temporizador */
      location.replace("#/");
      return;
    }
    vista = nueva;
    pintar();
    contenido.focus();
  }

  /* ============================================================
     ACCIONES
     ============================================================ */

  function accionTemporizador(accion) {
    var ahora = Date.now();
    Avisos.desbloquear();
    var eventos = [];
    var tarea = Tareas.activa();

    if (accion === "empezar") {
      ocultarBanderin();
      eventos = Motor.arrancarSiguiente(ahora, tarea ? tarea.id : null);
      Avisos.senal("arranque");
    } else if (accion === "pausa") {
      eventos = Motor.alternarPausa(ahora);
    } else if (accion === "mas") {
      eventos = Motor.sumar(5, ahora);
    } else if (accion === "anular") {
      eventos = Motor.anular();
      decir("Pomodoro anulado. No cuenta.");
    } else if (accion === "saltar") {
      eventos = Motor.saltar(ahora);
    } else if (accion === "interna" || accion === "externa") {
      eventos = Motor.anotar(accion);
      Avisos.senal("arranque");   /* confirmación de que quedó anotado */
    } else if (accion === "notificaciones") {
      Avisos.pedirPermiso().then(function () {
        Avisos.notificar("Kairós te avisará así",
          "Cuando termine el pomodoro verás este aviso, estés donde estés.");
        pintar();
      });
      return;
    }

    if (!eventos.length) return;
    procesar(eventos, ahora);
    pintar();
  }

  function accionTarea(li, accion, elemento) {
    var id = li.dataset.id;
    if (accion === "hecha") Tareas.marcarHecha(id, elemento.checked);
    else if (accion === "borrar") Tareas.borrar(id);
    else if (accion === "activar") Tareas.activar(id);
    else if (accion === "subir") Tareas.mover(id, -1);
    else if (accion === "bajar") Tareas.mover(id, 1);
    else if (accion === "masEst") Tareas.cambiarEstimacion(id, 1);
    else if (accion === "menosEst") Tareas.cambiarEstimacion(id, -1);
    else return;
    /* Si el pomodoro en curso se quedó sin tarea (la borraron o la
       cerraron), se le engancha la que esté activa ahora. */
    var a = Tareas.activa();
    Motor.elegirTarea(a ? a.id : null);
    Guardado.guardarSesion(Motor.serializar());
    pintar();
  }

  function conectarContenido() {
    contenido.addEventListener("click", function (ev) {
      var boton = ev.target.closest("[data-accion]");
      if (!boton) return;
      /* Las casillas se atienden en «change» y solo ahí: si además
         entraran por aquí, un mismo toque las procesaría dos veces. */
      if (boton.tagName === "INPUT") return;
      var accion = boton.dataset.accion;
      var li = boton.closest(".tarea");
      if (li) { accionTarea(li, accion, boton); return; }
      if (accion === "limpiar") { Tareas.limpiarHechas(); pintar(); return; }
      if (accion === "dias7" || accion === "dias30") {
        diasRegistro = accion === "dias7" ? 7 : 30;
        pintar();
        return;
      }
      accionTemporizador(accion);
    });

    /* Las casillas no disparan «click» con el teclado en todos los
       navegadores; el evento fiable para ellas es «change». */
    contenido.addEventListener("change", function (ev) {
      var caja = ev.target.closest('input[data-accion="hecha"]');
      if (!caja) return;
      var li = caja.closest(".tarea");
      if (li) accionTarea(li, "hecha", caja);
    });

    /* Apuntar lo que se te cruzó: crea la tarea Y cuenta la interrupción
       interna, porque acordarte de algo a mitad del pomodoro ES una
       interrupción interna. Contarla aparte sería contarla dos veces. */
    contenido.addEventListener("submit", function (ev) {
      if (ev.target.id !== "apunte") return;
      ev.preventDefault();
      var campo = document.getElementById("apunteTexto");
      var texto = campo.value.trim();
      if (!texto) return;
      Tareas.crear(texto, 1);
      var eventos = Motor.anotar("interna");
      if (eventos.length) procesar(eventos, Date.now());
      decir("Apuntado para luego.");
      pintar();
      var nuevo = document.getElementById("apunteTexto");
      if (nuevo) nuevo.focus();
    });

    contenido.addEventListener("submit", function (ev) {
      if (ev.target.id !== "altaTarea") return;
      ev.preventDefault();
      var texto = document.getElementById("tareaTexto");
      var est = document.getElementById("tareaEstimados");
      if (!texto.value.trim()) return;
      Tareas.crear(texto.value, est.value);
      texto.value = "";
      est.value = "1";
      var a = Tareas.activa();
      Motor.elegirTarea(a ? a.id : null);
      pintar();
      var nuevo = document.getElementById("tareaTexto");
      if (nuevo) nuevo.focus();
    });
  }

  /* ============================================================
     AJUSTES
     ============================================================ */

  function filaAjuste(k) {
    var L = window.LIMITES[k];
    return '<div class="fila-ajuste">' +
             '<span class="etiqueta-ajuste">' + L.etiqueta + "</span>" +
             '<div class="control-ajuste">' +
               '<button class="btn-mas-menos" data-campo="' + k + '" data-delta="-1"' +
                 ' aria-label="Bajar ' + L.etiqueta + '">−</button>' +
               '<output class="valor-ajuste" id="v-' + k + '" aria-live="polite">' +
                 prefs[k] + L.unidad + "</output>" +
               '<button class="btn-mas-menos" data-campo="' + k + '" data-delta="1"' +
                 ' aria-label="Subir ' + L.etiqueta + '">+</button>' +
             "</div>" +
           "</div>";
  }

  function pintarAjustes() {
    document.getElementById("ajustesDuraciones").innerHTML =
      window.CONTROLES_TIEMPO.map(filaAjuste).join("");
    document.getElementById("ajustesSonido").innerHTML =
      window.CONTROLES_SONIDO.map(filaAjuste).join("");

    document.getElementById("presets").innerHTML = window.PRESETS.map(function (p) {
      var igual = Object.keys(p.cfg).every(function (k) { return prefs[k] === p.cfg[k]; });
      return '<button class="btn-ajuste preset" data-preset="' + p.clave + '"' +
             ' aria-pressed="' + (igual ? "true" : "false") + '">' +
             "<strong>" + esc(p.nombre) + "</strong><br>" +
             '<span class="preset-detalle">' + esc(p.detalle) + "</span></button>";
    }).join("");

    document.getElementById("sonidos").innerHTML = window.SONIDOS.map(function (s) {
      return '<button class="btn-ajuste preset" data-sonido="' + s.clave + '"' +
             ' aria-pressed="' + (prefs.sonidoClave === s.clave ? "true" : "false") + '">' +
             "<strong>" + esc(s.nombre) + "</strong><br>" +
             '<span class="preset-detalle">' + esc(s.detalle) + "</span></button>";
    }).join("");

    document.getElementById("chkAutoDescanso").checked = prefs.autoDescanso;
    document.getElementById("chkAutoEnfoque").checked = prefs.autoEnfoque;
    document.getElementById("chkSonido").checked = prefs.sonido;
    document.getElementById("chkVoz").checked = prefs.voz;
    document.getElementById("chkInsistente").checked = prefs.insistente;
    document.getElementById("chkTicTac").checked = prefs.tictac;
    document.getElementById("chkVibrar").checked = prefs.vibrar;
    document.getElementById("chkPantalla").checked = prefs.pantalla;
    document.getElementById("valorLetra").textContent = Math.round(prefs.escala * 100) + "%";
    document.querySelectorAll("[data-tema]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.tema === prefs.tema ? "true" : "false");
    });
    refrescarNotaCiclo();
    refrescarEstadoNotificaciones();
    refrescarResumenDatos();
  }

  function refrescarNotaCiclo() {
    var n = document.getElementById("notaCiclo");
    var serie = prefs.cadaCuantos * (prefs.enfoque + prefs.corto) - prefs.corto + prefs.largo;
    n.textContent = "Una serie completa (" + prefs.cadaCuantos + " pomodoros y sus descansos) " +
                    "dura " + enPalabras(serie * 60) + ".";
  }

  function refrescarEstadoNotificaciones() {
    var p = Avisos.permisoNotificaciones();
    var n = document.getElementById("estadoNotificaciones");
    var b = document.getElementById("btnNotificaciones");
    var textos = {
      "granted": "Activadas: te avisará aunque estés en otra pestaña.",
      "denied": "Bloqueadas por el navegador. Hay que darles permiso desde el candado de la barra de direcciones.",
      "default": "Sin activar. Sin ellas, el aviso solo suena.",
      "no-soportado": "Este navegador no tiene notificaciones. El aviso será sonido y vibración."
    };
    n.textContent = textos[p] || textos["default"];
    b.hidden = (p === "granted" || p === "no-soportado");
  }

  function refrescarResumenDatos() {
    var r = Guardado.resumen();
    document.getElementById("resumenDatos").textContent =
      r.tareas + " tareas · " + r.dias + " días con registro · " +
      r.pomodoros + " pomodoros en total · " + Math.round(r.bytes / 1024 * 10) / 10 + " KB" +
      (r.disponible ? "" : " · ATENCIÓN: este navegador no deja guardar (¿modo privado?)");
  }

  function guardarPrefs() {
    Guardado.guardarPrefs(prefs);
    Motor.configurar(prefs);
    aplicarVista();
    /* El aviso ya está encolado en el reloj del audio con los ajustes
       viejos: cambiar el sonido, el volumen o la cuenta atrás obliga a
       rehacerlo, o no se notaría hasta el pomodoro siguiente. */
    reprogramarAviso();
  }

  function aplicarVista() {
    document.documentElement.setAttribute("data-tema", prefs.tema);
    document.documentElement.style.setProperty("--escala", prefs.escala);
  }

  function conectarAjustes() {
    btnAjustes.addEventListener("click", function () {
      var abierto = panel.hidden;
      panel.hidden = !abierto;
      btnAjustes.setAttribute("aria-expanded", abierto ? "true" : "false");
      if (abierto) pintarAjustes();
    });

    panel.addEventListener("click", function (ev) {
      var b = ev.target.closest("button");
      if (!b) return;

      if (b.dataset.campo) {
        var k = b.dataset.campo, L = window.LIMITES[k];
        prefs[k] = Math.max(L.min, Math.min(L.max, prefs[k] + L.paso * Number(b.dataset.delta)));
        document.getElementById("v-" + k).textContent = prefs[k] + L.unidad;
        guardarPrefs();
        refrescarNotaCiclo();
        marcarPresetActivo();
        pintar();
        return;
      }

      if (b.dataset.preset) {
        var p = window.PRESETS.filter(function (x) { return x.clave === b.dataset.preset; })[0];
        Object.keys(p.cfg).forEach(function (k) { prefs[k] = p.cfg[k]; });
        guardarPrefs();
        pintarAjustes();
        pintar();
        return;
      }

      if (b.dataset.sonido) {
        prefs.sonidoClave = b.dataset.sonido;
        guardarPrefs();
        pintarAjustes();
        /* Elegir un sonido lo hace sonar una vez: si no, hay que abrir el
           menú, elegir, probar y volver para comparar con el siguiente. */
        Avisos.desbloquear();
        Avisos.alarma(1);
        return;
      }

      if (b.id === "btnProbar") {
        Avisos.desbloquear();
        var dura = Avisos.probar();
        Avisos.vibrar("finEnfoque");
        document.getElementById("notaProbar").textContent =
          prefs.cuentaAtrasSeg > 0
            ? "Sonando: " + prefs.cuentaAtrasSeg + " s de cuenta atrás y después la alarma, " +
              Math.round(dura) + " s en total. Toca la pantalla para callarla."
            : "Sonando la alarma, " + Math.round(dura) + " s. Toca la pantalla para callarla.";
        /* La voz se deja para el final, o pisa la cuenta atrás */
        setTimeout(function () {
          Voz.decir("Así te voy a avisar cuando termine el pomodoro.");
        }, Math.max(0, prefs.cuentaAtrasSeg * 1000));
        return;
      }

      if (b.id === "btnImportar") { document.getElementById("archivoCopia").click(); return; }
      if (b.id === "btnExportarCsv") { descargar(Guardado.exportarCsv(), "csv", "text/csv"); return; }

      if (b.dataset.tema) { prefs.tema = b.dataset.tema; guardarPrefs(); pintarAjustes(); return; }

      if (b.id === "btnLetraMenos" || b.id === "btnLetraMas") {
        var paso = b.id === "btnLetraMas" ? 0.1 : -0.1;
        prefs.escala = Math.round(Math.max(0.9, Math.min(1.8, prefs.escala + paso)) * 10) / 10;
        guardarPrefs();
        document.getElementById("valorLetra").textContent = Math.round(prefs.escala * 100) + "%";
        return;
      }

      if (b.id === "btnNotificaciones") {
        Avisos.desbloquear();
        Avisos.pedirPermiso().then(refrescarEstadoNotificaciones);
        return;
      }

      if (b.id === "btnExportar") { descargar(Guardado.exportar(), "json", "application/json"); return; }

      if (b.id === "btnBorrarDatos") { borrarTodo(); return; }
    });

    panel.addEventListener("change", function (ev) {
      var c = ev.target;
      if (c.id === "archivoCopia") { cargarCopia(c); return; }
      if (c.type !== "checkbox") return;
      var mapa = {
        chkAutoDescanso: "autoDescanso", chkAutoEnfoque: "autoEnfoque",
        chkSonido: "sonido", chkVoz: "voz", chkInsistente: "insistente",
        chkTicTac: "tictac", chkVibrar: "vibrar", chkPantalla: "pantalla"
      };
      var k = mapa[c.id];
      if (!k) return;
      prefs[k] = c.checked;
      guardarPrefs();

      if (k === "sonido" && c.checked) { Avisos.desbloquear(); Avisos.alarma(1); }
      if (k === "voz" && c.checked) { Voz.decir("Te avisaré por voz."); }
      if (k === "tictac") ajustarTicTac();
      if (k === "pantalla") {
        if (c.checked && Motor.estado(Date.now()).enMarcha) Avisos.pedirBloqueo();
        else if (!c.checked) Avisos.soltarBloqueo();
      }
    });
  }

  /* ============================================================
     EL AVISO, PROGRAMADO POR ADELANTADO

     La razón está entera en la cabecera de avisos.js. En corto: el
     navegador limita los temporizadores de una pestaña oculta a uno por
     minuto, así que NO se puede confiar en el latido para disparar el
     aviso. Se deja encolado en el reloj del audio en cuanto arranca la
     fase, y se vuelve a programar cada vez que el final cambia de sitio
     (pausa, +5 min, saltar, cambiar la duración...).
     ============================================================ */
  function sincronizarAviso() {
    var est = Motor.estado(Date.now());
    if (!est.enMarcha) {
      if (avisoProgramadoPara) { Avisos.cancelarProgramado(); avisoProgramadoPara = 0; }
      return;
    }
    if (est.finEn === avisoProgramadoPara) return;
    /* Si el navegador todavía no deja sonar —al recargar la página nadie
       ha tocado nada— se deja en cero para volver a intentarlo en cuanto
       haya un gesto. Darlo por programado sin estarlo es peor que nada. */
    avisoProgramadoPara = Avisos.programarFinal(est.restanteMs / 1000, latir)
      ? est.finEn : 0;
  }

  function reprogramarAviso() {
    avisoProgramadoPara = 0;
    sincronizarAviso();
  }

  /* ============================================================
     AVISO POR LA PESTAÑA

     Cuando estás mirando otra cosa, el título y el icono de la pestaña
     son lo único de la app que sigue a la vista. Cuestan nada y avisan
     donde el sonido puede perderse.
     ============================================================ */
  var iconoNormal = null;

  function ponerFavicon(alerta) {
    var enlace = document.querySelector('link[rel="icon"]');
    if (!enlace) return;
    if (iconoNormal === null) iconoNormal = enlace.getAttribute("href");
    if (!alerta) { enlace.setAttribute("href", iconoNormal); return; }
    try {
      var c = document.createElement("canvas");
      c.width = 64; c.height = 64;
      var g = c.getContext("2d");
      if (!g) return;
      g.fillStyle = "#FF3B30";
      g.beginPath(); g.arc(32, 32, 30, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#FFFFFF";
      g.fillRect(27, 12, 10, 28);
      g.fillRect(27, 46, 10, 10);
      enlace.setAttribute("href", c.toDataURL("image/png"));
    } catch (err) { /* sin canvas se queda el icono normal */ }
  }

  function alertarPestana(texto) {
    tituloAlerta = texto;
    ponerFavicon(true);
    document.title = texto;
    clearInterval(parpadeo);
    /* Mientras suena la alarma la pestaña es «audible» y el navegador la
       exime de la limitación, así que aquí el parpadeo sí corre. Cuando
       deja de sonar se queda el título fijo, que es lo que de verdad se
       ve desde otra pestaña. */
    var alterno = false;
    parpadeo = setInterval(function () {
      alterno = !alterno;
      document.title = alterno ? window.APP.nombre : texto;
    }, 800);
  }

  function calmarPestana() {
    if (!tituloAlerta) return;
    tituloAlerta = "";
    clearInterval(parpadeo);
    parpadeo = null;
    ponerFavicon(false);
    refrescarTitulo(Date.now());
  }

  /* El tic-tac solo suena dentro del pomodoro: en el descanso estorba,
     y en reposo no tiene sentido. */
  function ajustarTicTac() {
    var est = Motor.estado(Date.now());
    if (prefs.tictac && est.fase === "enfoque" && est.enMarcha) Avisos.arrancarTicTac();
    else Avisos.pararTicTac();
  }

  function cargarCopia(input) {
    var archivo = input.files && input.files[0];
    var mensaje = document.getElementById("mensajeCopia");
    input.value = "";                       /* permite reelegir el mismo archivo */
    if (!archivo) return;
    if (typeof window.confirm === "function" &&
        !window.confirm("Cargar la copia REEMPLAZA las tareas, el registro y los ajustes " +
                        "de este dispositivo. ¿Seguir?")) {
      mensaje.textContent = "No se cargó nada.";
      return;
    }
    var lector = new FileReader();
    lector.onload = function () {
      var r = Guardado.importar(String(lector.result));
      mensaje.textContent = r.mensaje;
      if (!r.ok) return;
      prefs = Guardado.prefs();
      Motor._reiniciar();
      Motor.configurar(prefs);
      aplicarVista();
      pintarAjustes();
      pintar();
    };
    lector.onerror = function () { mensaje.textContent = "No se pudo leer el archivo."; };
    lector.readAsText(archivo);
  }

  function marcarPresetActivo() {
    document.querySelectorAll("[data-preset]").forEach(function (b) {
      var p = window.PRESETS.filter(function (x) { return x.clave === b.dataset.preset; })[0];
      var igual = Object.keys(p.cfg).every(function (k) { return prefs[k] === p.cfg[k]; });
      b.setAttribute("aria-pressed", igual ? "true" : "false");
    });
  }

  function descargar(contenido, extension, tipo) {
    try {
      var blob = new Blob([contenido], { type: tipo + ";charset=utf-8" });
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "kairos-" + Guardado.hoy() + "." + extension;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    } catch (err) { /* sin Blob: no se puede descargar, no se rompe nada */ }
  }

  function borrarTodo() {
    /* `confirm` bloquea el hilo pero es la única confirmación que no
       necesita maquetación propia, y esto es irreversible. */
    if (typeof window.confirm === "function" &&
        !window.confirm("Se borran las tareas, el registro y los ajustes de este dispositivo. " +
                        "Esto no se puede deshacer. ¿Seguir?")) return;
    Guardado.borrarTodo();
    prefs = Guardado.prefs();
    Motor._reiniciar();
    Motor.configurar(prefs);
    pendiente = null;
    ocultarBanderin();
    aplicarVista();
    pintarAjustes();
    pintar();
  }

  /* ============================================================
     ARRANQUE
     ============================================================ */

  function conectarTeclado() {
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !panel.hidden) {
        panel.hidden = true;
        btnAjustes.setAttribute("aria-expanded", "false");
        btnAjustes.focus();
        return;
      }
      if (ev.key !== " " && ev.key !== "Spacebar") return;
      /* Espacio sobre un control ya hace lo suyo (pulsar el botón, escribir
         un espacio). Solo se secuestra cuando no hay nada enfocado. */
      if (ev.target.closest("button, a, input, textarea, select, [contenteditable]")) return;
      if (vista !== "temporizador") return;
      ev.preventDefault();
      var est = Motor.estado(Date.now());
      accionTemporizador(est.fase === "inactivo" || est.fase === "espera" ? "empezar" : "pausa");
    });
  }

  function conectarBanderin() {
    banderin.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-accion]");
      if (!b) return;
      if (b.dataset.accion === "descontar") descontarPendiente();
      else ocultarBanderin();
    });
  }

  function registrarServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (location.protocol === "file:") return;
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      reg.addEventListener("updatefound", function () {
        var nuevo = reg.installing;
        if (!nuevo) return;
        nuevo.addEventListener("statechange", function () {
          if (nuevo.state === "installed" && navigator.serviceWorker.controller) {
            document.getElementById("avisoNueva").hidden = false;
          }
        });
      });
    }).catch(function () { /* sin service worker la app sigue, solo sin offline */ });

    /* La recarga solo tiene sentido cuando un service worker SUSTITUYE a
       otro: entonces hay archivos nuevos que la página vieja no tiene.
       En la primera visita no había ninguno, y recargar ahí es un
       parpadeo gratuito —y, si estabas a mitad de pomodoro, un susto. */
    var habiaControlador = !!navigator.serviceWorker.controller;
    var recargado = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!habiaControlador || recargado) return;
      recargado = true;
      location.reload();
    });

    document.getElementById("btnActualizar").addEventListener("click", function () {
      navigator.serviceWorker.getRegistration().then(function (reg) {
        if (reg && reg.waiting) reg.waiting.postMessage("saltar");
        else location.reload();
      });
    });
  }

  function iniciar() {
    contenido = document.getElementById("contenido");
    anuncio = document.getElementById("anuncio");
    banderin = document.getElementById("banderin");
    banderinTexto = document.getElementById("banderinTexto");
    banderinAcciones = document.getElementById("banderinAcciones");
    panel = document.getElementById("panelAjustes");
    btnAjustes = document.getElementById("btnAjustes");

    prefs = Guardado.prefs();
    aplicarVista();
    Motor.configurar(prefs);

    /* Reanudar lo que hubiera en marcha. Si la fase terminó estando la app
       cerrada, `restaurar` devuelve los eventos y se tratan igual que en
       vivo: un solo camino, una sola forma de equivocarse. */
    var eventos = Motor.restaurar(Guardado.sesion(), Date.now());
    if (eventos.length) procesar(eventos, Date.now());
    else Guardado.guardarSesion(Motor.serializar());
    sincronizarAviso();

    document.getElementById("versionApp").textContent =
      window.APP.nombre + " versión " + window.VERSION_APP;

    conectarContenido();
    conectarAjustes();
    conectarBanderin();
    conectarTeclado();

    window.addEventListener("hashchange", enrutar);
    /* Al volver a la pestaña puede haber pasado media hora: un latido
       inmediato pone el reloj al día sin esperar al siguiente intervalo.
       Y volver ES darse por enterado, así que se calla la alarma y se
       deja de gritar en el título. */
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      Avisos.silenciar();
      calmarPestana();
      latir();
    });

    /* Cualquier toque calma la pestaña; el primero, además, desbloquea el
       audio y deja encolado el aviso que no se pudo programar al cargar. */
    function primerToque() {
      Avisos.desbloquear();
      reprogramarAviso();
      document.removeEventListener("pointerdown", primerToque, true);
      document.removeEventListener("keydown", primerToque, true);
    }
    document.addEventListener("pointerdown", primerToque, true);
    document.addEventListener("keydown", primerToque, true);
    ["pointerdown", "keydown"].forEach(function (ev) {
      document.addEventListener(ev, calmarPestana, true);
    });

    /* Acceso directo del sistema («Empezar un pomodoro» al mantener
       pulsado el icono de la app). Se limpia la dirección después para
       que recargar no vuelva a arrancar uno sin querer. */
    if (/[?&]accion=empezar\b/.test(location.search)) {
      var t = Tareas.activa();
      var eventos = Motor.arrancarSiguiente(Date.now(), t ? t.id : null);
      if (eventos.length) procesar(eventos, Date.now());
      try { history.replaceState(null, "", location.pathname + (location.hash || "#/")); }
      catch (err) {}
    }

    if (!location.hash) location.replace("#/");
    enrutar();

    clearInterval(latido);
    latido = setInterval(latir, LATIDO);

    registrarServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }

  /* Expuesto solo para las pruebas de humo */
  window.App = { pintar: pintar, latir: latir, _iniciar: iniciar };
})();
