---
title: 0002 — Ocupación de la calle calculada al leer, no guardada
owner: curroga
sources:
  - models/Calles.model.js
  - routes/calle.routes.js
verified: 5b04d6c
status: current
---

# 0002. Ocupación de la calle calculada al leer, no guardada

- **Status:** accepted
- **Date:** 2026-11-07 (commit `0b92e05` "fix: compute street occupancy from parked cars")
- **Deciders:** curroga
- **Affects:** [calles](../features/calles/README.md), [aparcamiento](../features/aparcamiento/README.md)

## Context

- Antes, `numOcupados` se guardaba en la calle y solo lo editaba el admin a mano (`models/Calles.model.js`, comentario sobre `pre("init")`). Ese valor podía contradecir a la lista de coches aparcados (`coches`).
- Hay plazas ocupadas por coches que no usan la app, que la API no puede ver.
- Ya hay calles guardadas con un `numOcupados` y sin el campo nuevo.

## Decision

`numOcupados` y `numLibres` no se guardan: son virtuals de Mongoose que se calculan al leer la calle y se envían en el JSON (`toJSON: { virtuals: true }`):

- `numOcupados` = `coches.length` + `ocupadosExternos` (solo si es un entero mayor o igual que 0; si no, cuenta 0) (`models/Calles.model.js:calleSchema.virtual("numOcupados")`, `plazasValidas`).
- `numLibres` = `max(numAparcamientos − numOcupados, 0)` (`models/Calles.model.js:calleSchema.virtual("numLibres")`).

El ajuste manual pasa a un campo propio, `ocupadosExternos`, que el admin cambia con `PATCH /api/calle/:calleId` (`routes/calle.routes.js`). La API ignora `numOcupados` y `numLibres` si llegan en la petición. Las calles antiguas sin `ocupadosExternos` usan su `numOcupados` guardado como ajuste, sin migrar datos (`models/Calles.model.js:calleSchema.pre("init")`).

## Alternatives considered

No registradas.

## Consequences

- **Good:** la ocupación no puede contradecir a los coches aparcados; aparcar, mover, liberar y borrar un coche actualizan la ocupación sin tocar contadores.
- **Bad:** la comprobación de plaza libre al aparcar no puede usar los virtuals (no existen en la base de datos): repite la misma regla en una expresión de agregación (`$expr` con `$let ajuste` en `routes/calle.routes.js`, `POST /:calleId/coches/:cocheId`). Las dos copias de la regla deben cambiar juntas (comentario en `models/Calles.model.js`). *Actualización: el [ADR 0004](0004-avisos-como-eventos.md) quita la comprobación al aparcar; la regla queda solo en el virtual.* Las calles antiguas conservan el campo `numOcupados` guardado.
- **Follow-ups:** ninguno registrado.

> Inferred: no se migraron los datos para no reescribir las calles existentes; el código solo dice "sin migrar los datos".
