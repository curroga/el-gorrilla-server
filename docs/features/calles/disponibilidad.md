---
title: Calles — niveles de disponibilidad
owner: curroga
sources:
  - services/disponibilidad.js
  - tests/disponibilidad.test.mjs
  - models/Eventos.model.js
  - routes/calle.routes.js
  - tests/publico.test.mjs
verified: pendiente (rama feat/fase-1-avisos)
status: current
---

# Niveles de disponibilidad

El servidor calcula al leer cuánto sitio suele haber en una calle a partir de sus [eventos](../aparcamiento/data.md) (avisos de vecinos, [ADR 0004](../../adr/0004-avisos-como-eventos.md)). El cálculo está en `services/disponibilidad.js`: son funciones puras, sin acceso a la base de datos, y reciben los eventos ya leídos de **una** calle.

Origen: propuesta de producto §3 ([`docs/producto/propuesta.md` del cliente](https://github.com/curroga/el-gorrilla-client/blob/master/docs/producto/propuesta.md)).

## Uso

```js
const { calcularDisponibilidad, CONFIG } = require("./services/disponibilidad")

const { disponibilidad, historico } = calcularDisponibilidad(eventos, new Date())
```

- `eventos`: objetos `{tipo, valor, usuario, fecha}` de la calle, en cualquier orden. `fecha` puede ser `Date`, texto ISO o milisegundos (tests `fecha formats (advisory R3-001)`). Se ignoran los eventos con fecha inválida o **futura** (posterior a `ahora`). `usuario` (ObjectId o texto, se compara como texto) es opcional y activa los [límites por usuario](#límites-por-usuario-s14).
- `ahora`: `Date` o milisegundos.
- `config` (opcional): sustituye solo las constantes que se pasen; el resto sale de `CONFIG`.
- `inicioVentanaEventos(ahora, config?)`: `ahora − semanasHistorico` semanas. Los eventos con `fecha` anterior o igual no influyen en el cálculo, así que quien lee de la base de datos puede limitarse a `fecha > inicioVentanaEventos(ahora)`.

## Endpoint público (`GET /api/calle/publico`, S7)

Sin login. Devuelve `[{_id, name, positionMarker, disponibilidad, historico}]` para cada calle y nada más (tests de `tests/publico.test.mjs` comprueban el conjunto exacto de claves con y sin token, y con un token falso). Por petición (`routes/calle.routes.js`):

1. Una consulta de calles con `lean()` y proyección `{name, positionMarker}` (sin coches ni virtuales).
2. **Una sola** consulta de eventos para todas las calles: `{calle: {$in: ids de las calles}, fecha: {$gt: inicioVentanaEventos(ahora), $lte: ahora}}`, con `lean()` y proyección `{calle, tipo, valor, usuario, fecha}`, servida por el índice `{calle: 1, fecha: -1}` (advisory R4-001). Los eventos de calles borradas no se leen (advisory A2).
3. `calcularDisponibilidad` por calle con sus eventos. El `usuario` solo se usa para deduplicar; nunca sale en la respuesta.

## Niveles

Se mira primero la señal más fiable y reciente. Prioridad: **1 > 1b > 2 > 3**.

| Nivel | Señal | Lo que muestra la app |
|---|---|---|
| `1` | `hueco_libre` sin consumir de los últimos 15 min | "Hueco avisado hace N min" |
| `1b` | `huecos_vistos` de los últimos 15 min (el más reciente) | "Un vecino vio 1-2 huecos hace N min" (`pocos`) / "…varios huecos…" (`varios`) / "Hace N min no había sitio" (`ninguno`) |
| `2` | Base histórica con al menos 3 llegadas | "Normalmente hay sitio a esta hora" / "A veces hay sitio" / "Suele estar difícil" |
| `3` | Nada de lo anterior | "Sin datos todavía · ¿nos ayudas?" |

## Reglas

- **Ventana de los últimos 15 min:** un aviso está dentro si tiene **menos** de 15 min (`ahora − fecha < 15 min`). Hace 14:59 está dentro; hace 15:00 o 15:01 ya no.
- **Minutos (`minutos`):** minutos enteros desde el evento, redondeando hacia abajo (14:59 → `14`). Nunca negativos, porque los eventos futuros se ignoran.
- **Hueco consumido:** se recorren los eventos en orden de fecha; cada `aparcado` consume el `hueco_libre` pendiente **más antiguo**. El nivel 1 muestra el `hueco_libre` pendiente más reciente que siga dentro de la ventana.
  - Un `aparcado` solo consume huecos **anteriores**: si un `aparcado` y un `hueco_libre` tienen la misma fecha, el hueco no se consume.
  - Un `hueco_libre` deja de estar pendiente cuando sale de la ventana: un `aparcado` no gasta un aviso que ya tenía 15 min o más en ese momento, y pasa a consumir el siguiente aviso vigente.
- **Base histórica:** solo eventos de las últimas 8 semanas (`fecha > ahora − 8 × 7 días`) cuya franja local coincide con la de `ahora`: mismo **tipo de día** (laborable lunes–viernes / fin de semana sábado–domingo) y misma **hora** local (de `HH:00:00` a `HH:59:59`) en `Europe/Madrid`.
  - `con_sitio` = `aparcado` + `habia_sitio`; `llegadas` = `con_sitio` + `no_habia_sitio`. `hueco_libre` y `huecos_vistos` no son llegadas.
  - `base = (con_sitio + 2) / (llegadas + 4)`.
  - `base > 0.65` → `normalmente`; `base < 0.35` → `dificil`; en otro caso (también exactamente `0.65` y `0.35`) → `a_veces`.
  - Con menos de 3 llegadas, `historico` es `null`.
- **Hora de Madrid:** el día y la hora locales se obtienen con `Intl.DateTimeFormat` y `timeZone: "Europe/Madrid"`, así que el cambio de hora (último domingo de marzo y de octubre) se respeta: las 10:30 de un domingo de verano (08:30 UTC) se comparan con las 10:30 del domingo anterior en invierno (09:30 UTC). Un domingo a las 23:30 UTC es lunes 00:30 en Madrid y cuenta como laborable.
- `historico` se devuelve también cuando el nivel es `1` o `1b`, para que la ficha de la calle lo muestre.

## Límites por usuario (S14)

Una sola cuenta no debe controlar la señal de una calle (advisories R1-001 y R1-002). Antes de calcular, por calle:

- **Niveles 1 y 1b:** de cada `usuario` solo cuenta su **último** `hueco_libre` y su **último** `huecos_vistos`; los anteriores se descartan antes de recorrer los consumos. Ejemplo: Ana avisa dos huecos (09:50 y 09:55) y Luis aparca a las 09:57 → el aparcado de Luis consume el de las 09:55 (el único de Ana que cuenta) y la calle pasa a nivel 3. Con dos usuarias distintas quedaría un hueco.
  - Aparcar y liberar en bucle deja como mucho un hueco de ese usuario.
  - Los `aparcado` no se deduplican: siempre pueden consumir un hueco.
- **Base histórica:** cada `usuario` cuenta como mucho **una llegada por calle y por día y hora locales** (`Europe/Madrid`, p. ej. lunes 14/12 de 10:00 a 10:59); si envía varias, cuenta la **última**. El mismo usuario en días distintos cuenta una vez por día.
- Los eventos **sin `usuario`** (p. ej. una cámara futura, `fuente: "camara"`) no se deduplican.
- Además, `POST /api/calle/:calleId/eventos` responde `429` "Ya has avisado hace poco en esta calle" si el mismo usuario repite el mismo `tipo` en la misma calle en menos de 10 min, y no guarda nada ([flujos](../aparcamiento/flows.md#avisos-de-vecinos-post-apicallecalleideventos)).
- **Riesgo residual:** varias cuentas coordinadas siguen pudiendo mover la señal de una calle (cada una cuenta una vez). Ver [modelo de amenazas](../../security/threat-model.md).

Tests: `one usuario cannot control a calle (S14)` en `tests/disponibilidad.test.mjs` y `one usuario repeating events cannot steer the calle` en `tests/publico.test.mjs`.

## Constantes (hipótesis)

Todas están en el objeto `CONFIG` de `services/disponibilidad.js`. Son **hipótesis iniciales** de la propuesta y se ajustarán con los datos reales del piloto.

| Constante | Valor | Significado |
|---|---|---|
| `zonaHoraria` | `"Europe/Madrid"` | Zona de los días y horas de la base histórica |
| `ventanaAvisosMin` | `15` | Minutos que se muestra un `hueco_libre` o un `huecos_vistos` |
| `semanasHistorico` | `8` | Semanas hacia atrás de la base histórica |
| `llegadasMinimas` | `3` | Llegadas mínimas para mostrar la base histórica |
| `umbralNormalmente` | `0.65` | Por encima: "Normalmente hay sitio" |
| `umbralDificil` | `0.35` | Por debajo: "Suele estar difícil" |
| `priorConSitio` | `2` | Visitas imaginarias con sitio (`+2`) |
| `priorLlegadas` | `4` | Visitas imaginarias en total (`+4`) |

## Ejemplo (calle Feria, martes 10:00)

1. En las últimas 8 semanas, en días laborables entre las 10:00 y las 10:59, hubo 12 llegadas y 9 con sitio: `(9 + 2) / (12 + 4) = 0.69` → nivel `2`, `normalmente`.
2. A las 10:02 Ana libera su coche (`hueco_libre`) → nivel `1`, "Hueco avisado hace 0 min".
3. A las 10:06 Luis aparca (`aparcado`) → consume el hueco de Ana y se vuelve al nivel `2`, `normalmente`. El aparcado de Luis también es una llegada con sitio de la franja: `llegadas` pasa a 13.

El test `worked example (S6)` de `tests/disponibilidad.test.mjs` comprueba estos tres pasos.

## Formas de salida

`calcularDisponibilidad` devuelve `{ disponibilidad, historico }` con las formas del endpoint público (S7):

```js
// disponibilidad, una de:
{ nivel: "1",  tipo: "hueco_avisado", minutos }
{ nivel: "1b", tipo: "huecos_vistos", valor /* "ninguno" | "pocos" | "varios" */, minutos }
{ nivel: "2",  tipo: "historico", categoria /* "normalmente" | "a_veces" | "dificil" */, llegadas }
{ nivel: "3",  tipo: "sin_datos" }

// historico:
{ categoria, llegadas }   // o null con menos de 3 llegadas
```
