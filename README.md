# Kairós

**Temporizador Pomodoro.** Enfoque, descansos, tareas, interrupciones y registro.
Sin cuenta, sin publicidad, sin servidor y sin internet.

> Los griegos tenían dos palabras para el tiempo: **Kronos**, el que pasa —el del
> reloj—, y **Kairós**, el momento oportuno, el instante en que hay que actuar.
> Kairós era además un dios: joven, con alas en los pies y un mechón de pelo en la
> frente. Se le agarraba de frente o no se le agarraba.
> De eso va este método: no de medir el tiempo, sino de apropiárselo.

---

## Qué es la técnica Pomodoro, en corto

La inventó **Francesco Cirillo** a finales de los ochenta, siendo estudiante, con un
temporizador de cocina con forma de tomate. *Pomodoro* es tomate en italiano.

1. Eliges **una** cosa que hacer.
2. Pones **25 minutos** y trabajas solo en eso.
3. Cuando suena, marcas el pomodoro y **descansas 5 minutos**.
4. Cada **4 pomodoros**, descansas **15–30 minutos**.

Las reglas que hacen que funcione y que casi todo el mundo se salta:

| Regla | Qué significa |
|---|---|
| **Es indivisible** | No existe medio pomodoro. O son 25 minutos enteros o no cuenta. |
| **Si lo abandonas, no cuenta** | Si algo urgente te obliga a cortar, se **anula** y se empieza otro entero más tarde. |
| **Si terminas antes, no paras** | Los minutos que sobran se usan en repasar o pulir. El pomodoro suena cuando suena. |
| **El descanso es obligatorio** | No es un premio. Es la parte que hace que el siguiente rinda. |
| **Las interrupciones se anotan** | Las tuyas y las de fuera, en el momento, sin salir del pomodoro. |
| **Se estima en pomodoros** | Más de 5–7 → parte la tarea. Menos de 1 → júntala con otras. |

El bloque real de planificación son **30 minutos** (25 + 5). Un día de trabajo da
entre **8 y 14** pomodoros, no dieciséis.

Todo esto está también dentro de la app, en la pestaña **Guía**.

---

## Qué hace la app

- **Temporizador** de tres fases con anillo, cuenta atrás y el tiempo restante en el
  título de la pestaña, para verlo sin cambiar de ventana.
- **Te avisa de verdad.** Es lo más importante de la app: el método solo funciona
  si te olvidas del reloj, y eso exige confiar en el aviso.
  - **El aviso se encola en el reloj del audio en cuanto arranca la fase.** El
    navegador limita los temporizadores de una pestaña oculta a uno por minuto
    pasados 5 minutos; un aviso que dependa de JavaScript no llega. Éste sí.
  - **Cuenta atrás de 3 segundos y un toque de campana**: 4,7 s en total. El aviso
    lo da la cuenta atrás; lo del final solo cierra. Se calla tocando la pantalla.
  - Cinco sonidos, volumen, repeticiones y un modo **insistente** para quien lo
    necesite. La **Sirena** (2000–4000 Hz, la banda que atraviesa el ruido) está
    ahí para entornos ruidosos, pero **no** viene puesta: como sonido de cada día
    es insoportable.
  - **La pestaña también avisa**: el título pasa a «⏰ ¡TERMINÓ EL POMODORO!» y el
    icono se pone rojo, así que se ve desde otra pestaña sin oír nada.
  - **Notificación del sistema** que se queda en pantalla hasta que la cierras.
  - **Voz**: «Pomodoro terminado. Van 3 hoy. Descanso corto de 5 minutos.»
  - **Cuenta atrás** al estilo de los temporizadores de intervalos: un pitido por
    segundo en los últimos segundos (0 a 10, por defecto 5), y el último más agudo
    para que se note que ya viene.
  - **Vibración** y **notificación** del sistema si estás en otra pestaña.
  - **Tic-tac** opcional durante el pomodoro. Cirillo lo describía como «un sonido
    tranquilizador: está sonando, estoy trabajando, y todo va bien».
  - Botón **«Probar el aviso»**, para no descubrir a la mala que no se oía.
- **Tareas** con estimación en pomodoros, corregible sobre la marcha. La tarea
  activa recibe el pomodoro cuando suena. Avisa si una tarea se pasa de larga.
- **Interrupciones**: «Yo mismo» y «Alguien». Y lo que se te cruzó por la cabeza
  **se apunta como tarea sin salir del pomodoro**, que es el protocolo de Cirillo.
- **Hora estimada de fin**: «faltan 6 pomodoros, terminas a las 17:40». Convierte
  una lista de tareas en una decisión.
- **Registro**: hoy, gráfico de 7 o 30 días, totales del mes y de siempre,
  interrupciones (con el porcentaje que te haces tú) y racha de días seguidos.
- **Ajustes**: cuatro preajustes, duraciones a medida, encadenado automático,
  todo el sistema de avisos, tres temas y tamaño de letra.
- **Funciona sin internet** y se instala como aplicación en el celular, con accesos
  directos para empezar un pomodoro desde el icono.
- **Nada sale del dispositivo.** Todo vive en el almacén del navegador. Puedes
  **descargar una copia**, **cargarla** en otro dispositivo, sacar el registro en
  **CSV** o borrarlo todo.

### Atajos

| Tecla | Qué hace |
|---|---|
| `Espacio` | Empieza o pausa el temporizador |
| `Esc` | Cierra los ajustes |

---

## Cómo se usa en el celular

Abre la dirección de la app en Chrome o Safari y elige «Añadir a la pantalla de
inicio». A partir de ahí se abre como una app y funciona sin señal.

---

## Cómo se trabaja en el proyecto

```bash
npm install                     # una sola vez
npx playwright install chromium # una sola vez, para las pruebas con navegador

npm run servir      # levanta la app en local y da la IP para abrirla en el celular
npm test            # rápido: validación + motor + humo (sin navegador)
npm run qa          # completo: además abre Chromium de verdad
```

| Prueba | Qué cubre |
|---|---|
| `validar-datos.js` | Sin dependencias. Sintaxis, archivos que faltan, la lista del service worker desincronizada, versiones que no coinciden, variables de CSS inventadas, temas incompletos, datos de configuración fuera de rango. |
| `prueba-motor.js` | El temporizador entero, con el reloj inyectado: pausas, series, encadenado, pestaña congelada, app cerrada a mitad de pomodoro, configuraciones absurdas. Sin navegador y en un parpadeo. |
| `prueba-humo.js` | jsdom. Recorre la app como una persona: crea tareas, arranca, pausa, anota interrupciones, termina un pomodoro completo, mira el registro, carga una copia y cambia los ajustes. |
| `prueba-avisos.js` | Chromium real, espiando el Web Audio. **Mide el sonido**: cuánto dura la alarma, cuántas veces suena, que el volumen a cero calla, que tocar la pantalla la corta, que el tic-tac va a un tic por segundo y solo dentro del pomodoro, y que la voz dice lo que tiene que decir. |
| `prueba-visual.js` | Chromium real. Lo que jsdom no ve: qué tapa qué, qué se sale de la pantalla, áreas tocables, el foco, el anillo. 36 combinaciones de pantalla, tema y tamaño de letra. Deja capturas en `pruebas/capturas/`. |
| `prueba-regresiones.js` | Un caso por cada error que ya se coló una vez. |
| `prueba-pwa.js` | Manifest e iconos, **modo sin conexión de verdad**, contraste **por barrido** (todo texto, 5 pantallas × 3 temas, AAA) y accesibilidad. |

Al cambiar cualquier archivo hay que subir `VERSION` en `sw.js` **y** `VERSION_APP`
en `assets/js/config.js`, con el mismo número. Si no, los dispositivos que ya la
tienen instalada se quedan con la copia vieja. Lo comprueban las pruebas y otra vez
el workflow antes de publicar.

Los detalles de por qué las cosas están como están viven en [CLAUDE.md](CLAUDE.md).

---

## Fuentes

- Francesco Cirillo — [*The Pomodoro Technique*, guía oficial](https://www.pomodorotechnique.com/)
- Todoist — [The Pomodoro Technique: why it works & how to do it](https://www.todoist.com/productivity-methods/pomodoro-technique)
- Cirillo — [*The Pomodoro Technique* (PDF)](https://www.northbaycounselling.com/wp-content/uploads/2022/05/Cirillo-Pomodoro-Technique.pdf)
- MDN — [Autoplay guide for media and Web Audio APIs](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)
- MDN — [Using the Notifications API](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API/Using_the_Notifications_API)
- SitePoint — [Creating accurate timers in JavaScript](https://www.sitepoint.com/creating-accurate-timers-in-javascript/)
