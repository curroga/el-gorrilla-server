---
title: 0004 — Avisos de vecinos como eventos; aparcar ya no se bloquea por la cuenta
owner: curroga
sources:
  - models/Eventos.model.js
  - models/messages.js
  - routes/calle.routes.js
verified: pendiente (rama feat/fase-1-avisos)
status: current
---

# 0004. Avisos de vecinos como eventos; aparcar ya no se bloquea por la cuenta

- **Status:** accepted
- **Date:** 2026-12-18 (fase 1, rama `feat/fase-1-avisos`)
- **Deciders:** curroga
- **Affects:** [aparcamiento](../features/aparcamiento/README.md), [calles](../features/calles/README.md)
- **Propuesta de producto:** [`docs/producto/propuesta.md` §3 del cliente](https://github.com/curroga/el-gorrilla-client/blob/master/docs/producto/propuesta.md) (el archivo llega a `master` cuando se fusione la rama del cliente `feat/fase-1-rediseno`).

## Context

- La ocupación se calcula con los coches de la app y el ajuste manual del admin (`ocupadosExternos`, [ADR 0002](0002-ocupacion-calculada-al-leer.md)). En un barrio real casi todos los coches no usan la app, así que la cuenta no dice si hay sitio.
- Aparcar respondía `409 "No hay plazas libres"` cuando la cuenta llegaba a `numAparcamientos`. Si un vecino dice que ha aparcado es que había sitio: el `409` contradecía al único dato fiable y le impedía registrar su coche.
- La propuesta de producto (§3) quiere confiar en los vecinos: avisar al aparcar, al irse y responder "¿viste más sitios libres?" / "¿había sitio?". Con esos avisos el servidor calculará niveles de disponibilidad al leer (siguiente tarea de la fase 1).

## Decision

1. **Eventos inmutables.** Nueva colección `eventos` (`models/Eventos.model.js`): `{calle, tipo, valor, usuario, fuente, fecha}`, índice `{calle: 1, fecha: -1}`. Tipos de la fase 1: `aparcado`, `hueco_libre`, `huecos_vistos` (con `valor` `ninguno`/`pocos`/`varios`), `habia_sitio`, `no_habia_sitio`. `fuente` es `vecino` en la fase 1 (el enum ya admite `gorrilla`, `admin`, `estimacion`, `camara`).
2. **Quién escribe cada tipo.**
   - `aparcado`: la ruta de aparcar, dentro de la misma transacción que añade el coche. Volver a aparcar en la calle donde ya está no escribe otro.
   - `hueco_libre`: la ruta de liberar, solo si quien libera es el **dueño** del coche y el coche estaba de verdad en esa calle; también en una transacción con el `$pull`. Un admin que quita un coche ajeno (o un id fantasma) hace limpieza: no escribe nada.
   - `huecos_vistos`, `habia_sitio`, `no_habia_sitio`: `POST /api/calle/:calleId/eventos`. Ese endpoint rechaza `aparcado` y `hueco_libre` (`400`): solo salen de aparcar y liberar, para que no se puedan inventar.
3. **Aparcar no se bloquea.** Se quita la condición de plaza libre del `findOneAndUpdate` de aparcar: el `409 "No hay plazas libres"` desaparece. `numAparcamientos` queda solo como capacidad de la calle. Se mantienen el control de dueño, el movimiento entre calles y la transacción con `parkVersion` ([ADR 0001](0001-replica-set-y-transacciones.md)).

## Alternatives considered

- Seguir bloqueando con la cuenta: descartado por el usuario ("Si el usuario dice que ha aparcado, es que había sitio: se registra siempre").
- Guardar contadores en la calle en lugar de eventos: no permite saber cuándo pasó cada cosa, ni consumir un `hueco_libre` con un `aparcado` posterior, ni calcular la base histórica por franja horaria.

## Consequences

- **Good:** el dato de aparcar nunca se pierde; los eventos tienen hora y se pueden reinterpretar cuando cambien las reglas o umbrales (hipótesis del piloto). Ya no hay que mantener dos copias de la regla de plaza libre (la del virtual y la de `$expr` que citaba el ADR 0002).
- **Bad:** una calle puede quedar con `numOcupados > numAparcamientos` también por los coches de la app (antes solo por acciones del admin); `numLibres` lo recorta a `0`. Los eventos son un historial de dónde y cuándo aparca cada usuario: datos personales ([clasificación de datos](../security/data-classification.md)); la retención está por definir.
- **Bad:** liberar pasa a ir en una transacción (antes era una escritura suelta); exige la réplica igual que aparcar.
- **Follow-ups:** niveles de disponibilidad calculados al leer (T3), endpoint público sin datos personales (T4), retención de los eventos (pendiente de decidir). `db/index.js` crea el índice de eventos con `Eventos.init()` antes de que el servidor empiece a escuchar.
