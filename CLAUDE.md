# Kairós — guía para trabajar en este proyecto

PWA estática: un temporizador Pomodoro con tareas, interrupciones y registro.
Hermana de «Mi Entreno» y con sus mismas reglas de casa.

## Reglas que no se negocian

1. **Sin build, sin framework, sin dependencias en ejecución.**
   HTML, CSS y JS puro. `jsdom` y `playwright` solo existen para las pruebas.
   La app tiene que abrirse dentro de tres años sin instalar nada.

2. **Todo en español**: nombres de variables, funciones, comentarios y claves
   de datos incluidos.

3. **Ningún tamaño de texto en px.** Todo en `em` sobre `--base`, que es lo que
   escala el control A− / A+. Los px del sistema son `--toque`, radios y
   espaciados, que NO deben crecer con la letra.

4. **Contraste AAA (7:1) en los tres temas.** `npm run pwa` lo mide de verdad,
   elemento por elemento; no fiarse del ojo.

5. **Nada por debajo de 44 px de alto** en lo que se toca (`--toque` = 48).
   Se exime un control pequeño si su `<label>` envolvente ya llega.

6. **Nada depende solo del color.** Un estado siempre lleva además texto.

7. **Nunca poner `display` en una clase de un elemento que use `hidden`** sin la
   regla global `[hidden] { display: none !important; }`. En el proyecto hermano
   esto dejó un panel tapando la app entera, y jsdom no lo vio porque comprueba
   la propiedad, no el estilo calculado.

## Estructura

```
index.html · manifest.webmanifest · sw.js · servidor.js
assets/css/estilos.css
assets/js/  config.js  almacenamiento.js  avisos.js  motor.js  tareas.js  app.js
assets/iconos/
herramientas/  generar-iconos.js  generar-sw.js
pruebas/  ayuda.js  validar-datos.js  prueba-motor.js  prueba-humo.js
          prueba-visual.js  prueba-regresiones.js  prueba-pwa.js
```

El reparto es estricto y conviene mantenerlo:

| Archivo | Qué sabe | Qué NO sabe |
|---|---|---|
| `config.js` | Duraciones, límites, preajustes, sonidos, textos de la guía | Nada más: no tiene lógica |
| `almacenamiento.js` | `localStorage` | Qué significan los datos |
| `voz.js` | La síntesis de voz | Cuándo hay que hablar |
| `avisos.js` | Sonido, vibración, notificación, Wake Lock | Fases y tareas |
| `motor.js` | La máquina de estados del temporizador | El DOM, el reloj, el almacén |
| `tareas.js` | La lista y sus reglas | El DOM |
| `app.js` | El DOM y las rutas | Cómo se mide el tiempo |

**`app.js` es lo único que toca el DOM. `almacenamiento.js` es lo único que toca
`localStorage`.** Si algún día hay backend, solo cambia ese archivo.

## El motor: las tres decisiones que lo sostienen

1. **El tiempo se mide con marcas de reloj (`finEn`), nunca sumando intervalos.**
   `setInterval` siempre llega tarde, y el navegador lo limita a una vez por
   segundo en pestañas de fondo. Restando dos marcas no hay error que acumular:
   da igual si el tic llegó tarde o si el celular estuvo dormido media hora.

2. **`tic(ahora)` recibe la hora y devuelve eventos.** No lee el reloj ni hace
   efectos. Por eso `prueba-motor.js` puede probar 25 minutos —o un año— en un
   microsegundo, y probar de verdad lo que a mano es casi imposible: la pestaña
   congelada, el celular dormido, la app cerrada a mitad de pomodoro.

3. **Encadenar solo si el atraso es pequeño.** Si entre dos tics pasaron 40
   minutos, la página estuvo congelada; encadenar ahí inventaría descansos y
   pomodoros que nadie hizo. Por encima de `TOLERANCIA_MS` (2 min) se queda en
   espera y se avisa. Por encima de `CADUCIDAD_MS` (2 h) al restaurar, se
   descarta sin contar nada.

**Un pomodoro solo se cuenta cuando el motor emite `faseTerminada`**, y si eso
ocurrió con la app de fondo se avisa y se ofrece «No contarlo». La app no inventa
datos: es la única forma de que el registro sirva para algo.

## Los avisos: la lección que costó la v1

La primera versión pitaba **0,62 segundos**. El código funcionaba —el
`AudioContext` estaba vivo, las notas se programaban, una prueba que contara
llamadas habría pasado— y aun así Anderson no se enteraba de que el pomodoro
había terminado. **Comprobar que el sonido se emite no es comprobar que se oye.**

De ahí salieron cuatro decisiones:

1. **La alarma se repite** (1–10 veces, ajustable) y dura segundos, no décimas.
   `prueba-avisos.js` mide la duración con el reloj del audio y falla por debajo
   de 4 segundos.
2. **Cuatro canales a la vez**: sonido, voz, vibración y notificación. Si el
   navegador bloquea uno, quedan tres. La voz es la red: dice qué pasó y qué toca.
3. **Se calla al tocar la pantalla**, con un escucha global en captura. Sin eso,
   una alarma de ocho repeticiones sería un castigo.
4. **Hay un botón «Probar»** y elegir un sonido lo hace sonar. Nadie debería
   descubrir que no se oía después de perder un pomodoro.

El **tic-tac** se programa contra el reloj del `AudioContext` con medio segundo de
adelanto, no con `setInterval`: en una pestaña de fondo un `setInterval` se
ralentiza a uno por segundo y el tic-tac cojearía.

**La lección grande, en la v3: el navegador congela la pestaña.**
Chrome limita los temporizadores de una pestaña oculta a uno por segundo, y **a
uno por minuto pasados 5 minutos**. Durante un pomodoro entero en segundo plano
el latido casi no corre: la cuenta atrás no llegaba a sonar y la alarma salía
hasta un minuto tarde. Por eso **el aviso entero se programa por adelantado en el
reloj del `AudioContext`** en cuanto arranca la fase (`Avisos.programarFinal`).
Ese reloj es el del hardware de audio y no lo toca la limitación de JavaScript.

Para enterarse de que sonó sin depender tampoco de un temporizador, se encola un
`ConstantSourceNode` mudo que termina en ese mismo instante: su `onended` es un
evento de audio, no un `setTimeout`. Y hay que **reprogramar** cada vez que el
final se mueve (pausa, +5 min, saltar) o cambian los ajustes de sonido: lo
encolado lleva dentro la hora vieja. De eso se encarga `reprogramarAviso()`,
llamado desde `guardarPrefs()` y desde `procesar()`.

**La carrera que salió de ahí (v5).** Programar por adelantado creó dos dueños
para la misma nota: el latido de JavaScript y el evento del reloj de audio.
Según quién llegara primero pasaba una de dos cosas, y las dos se vieron:
`silenciar()` no encontraba la alarma —tocar la pantalla no hacía nada y había
que **pausar** para callarla—, o al encolar el aviso del descanso se cortaba la
alarma que acababa de empezar. La regla ahora no depende de quién gane:

- **Lo que ya empezó no se cancela nunca**, solo se silencia.
- **Silenciar mira si la nota ya empezó, no en qué lista vive.**
- Pasado el final de la fase, el aviso se trata **entero** (sus repeticiones
  incluidas): ni se corta al reprogramar, ni se queda a medias al callarlo.

**Y la lección de producto, que costó dos versiones:** el trabajo de avisar lo
hace la **cuenta atrás**; lo que suena al final solo tiene que *cerrar*. La v4
encadenaba una sirena tres veces —7 segundos— y Anderson la describió como
«bastante fastidiosa… se le va la olla». Pasarse tiene el mismo efecto que
quedarse corto: un aviso que molesta se acaba apagando. De fábrica: 3 pitidos y
una campana, **4,7 s en total**. `prueba-avisos.js` falla si baja de 1,2 s o si
pasa de 3 s el toque final.

**La misma lección, otra vez, en la v2.** La cuenta atrás «funcionaba»: sonaban
sus tres avisos, y la prueba que los contaba pasaba. Pero duraban **100 ms con
amplitud 0,19**, senoidal: un chasquido. Anderson oyó «un pitido en el último
segundo». Contar avisos no es medirlos. Ahora `prueba-avisos.js` comprueba
también la **duración de cada uno** (mínimo 150 ms) y que el último cambie de tono.

Para que suene fuerte de verdad, todo pasa por un **compresor**
(`DynamicsCompressorNode`) antes del altavoz. Una senoidal de un oscilador ya
sale al máximo —solo se puede atenuar—, así que sin compresor hay que bajar
todas las notas para que la campana de cuatro voces no sature, y el aviso acaba
flojo. Con él se puede programar cada nota a 0,9 sin distorsionar. Las señales
cortas usan **onda triangular**: tiene armónicos y se oye mucho más que una
senoidal del mismo pico en el altavoz de un portátil.

## Reglas del método que están en el código

No son adornos; son la diferencia entre un cronómetro y el método:

- **Anular** (no «saltar») un pomodoro: no cuenta y no rompe la serie anterior.
- **Saltar** solo existe para descansos, y funciona tanto con el descanso
  corriendo como esperando. Lo segundo importa: con el encadenado apagado el
  descanso SIEMPRE está esperando, que es justo cuando alguien se lo salta.
- **Las interrupciones se anotan sin salir del pomodoro**, separadas en internas
  y externas, y van al registro del día y a la tarea.
- **El descanso encadena solo; el pomodoro siguiente no.** El método considera el
  descanso obligatorio y el arranque, una decisión consciente.
- **Aviso si una tarea pasa de 5 pomodoros**: el método pide partirla.

## Trampas conocidas

1. `[hidden]` lo pisa cualquier `display` de clase → regla global con `!important`.
2. `appearance: none` en todos los controles deja **las casillas invisibles**, sin
   cuadro ni marca. El selector las excluye explícitamente y
   `prueba-regresiones.js` lo comprueba.
3. **Los `em` se multiplican.** `.cifra-unidad` con `.875em` dentro de una
   `.cifra-grande` de `2.2em` salía casi tan grande como la cifra.
4. **Nunca `disabled` en un botón**: al deshabilitarlo el navegador mueve el foco
   y ese cambio cancela cualquier desplazamiento suave en curso. Se usa
   `aria-disabled`.
5. **El número del reloj no puede vivir en una región `aria-live`.** Cambia cada
   segundo: un lector de pantalla lo leería sin parar. Los cambios de fase se
   anuncian aparte, en `#anuncio`.
6. **No recargar en el primer `controllerchange`.** El service worker reclama la
   página en la primera visita; recargar ahí es un parpadeo gratuito y, a mitad de
   pomodoro, un susto. Solo se recarga cuando un worker SUSTITUYE a otro.
7. **Siete columnas no caben en 320 px con la letra al 180 %.** El gráfico del
   registro se desplaza (`overflow-x`) y los días son de una letra, con la fecha
   completa en el `aria-label`.
8. **El sonido necesita un gesto previo.** El `AudioContext` se crea en el primer
   toque (`Avisos.desbloquear`, que llama el botón «Empezar»). No se pelea con la
   política del navegador: se trabaja con ella.
9. **El permiso de notificaciones se pide desde un botón**, nunca al cargar.
   Pedirlo de golpe al entrar es la forma más rápida de que te digan que no.
10. **`window.speechSynthesis` es de solo lectura.** Asignarle un espía encima no
    falla: no hace nada. La prueba se queda mirando un objeto que nunca se llena
    mientras habla el sintetizador de verdad. Hay que usar `Object.defineProperty`.
11. **Los `em` de un mismo nombre se multiplican al anidarse** (ver punto 3), y por
    eso `.preset` se reutiliza para preajustes y sonidos pero las pruebas cuentan
    por `[data-preset]` y `[data-sonido]`, no por la clase.
12. **El `input[type=file]` va recortado con `.solo-lectores`, no con `display:none`**:
    hay navegadores que no abren el explorador desde un input realmente oculto. La
    prueba visual lo exime del mínimo de 44 px porque quien se toca es el botón.

## Al cambiar cualquier archivo

1. Si añades o quitas archivos: `npm run sw`.
2. Sube `VERSION` en `sw.js` **y** `VERSION_APP` en `assets/js/config.js`, con el
   mismo número. Lo comprueban `validar-datos.js` y el workflow antes de publicar.
3. `npm test` para lo rápido; **`npm run qa` siempre que toques CSS o
   maquetación**: jsdom no calcula estilos y un fallo puramente visual pasa sus
   pruebas sin despeinarse.

## Cómo se prueba, y por qué así

Dos ideas que valen más que la lista de casos:

- **Que barra, no que liste.** Una prueba con veinte selectores elegidos a mano
  solo comprueba lo que a alguien se le ocurrió listar. `prueba-pwa.js` mide
  *todo* el texto de *todas* las pantallas en *los tres* temas: 630 pares de
  color. `prueba-visual.js` recorre *todos* los botones preguntando quién está de
  verdad en ese punto de la pantalla.
- **Desplazar antes de mirar.** Preguntar con `elementFromPoint` por un punto que
  está fuera de la ventana devuelve lo que haya en el borde —la barra de
  pestañas— e inventa fallos. Hay que traer el elemento a la vista primero.
