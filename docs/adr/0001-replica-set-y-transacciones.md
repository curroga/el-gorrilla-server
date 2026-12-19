---
title: 0001 — MongoDB en réplica y transacciones para aparcar, mover y borrar coches
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Cars.models.js
  - db/**
  - docker-compose.yml
  - tests/setup.mjs
verified: 5b04d6c
status: current
---

# 0001. MongoDB en réplica y transacciones para aparcar, mover y borrar coches

- **Status:** accepted
- **Date:** 2026-12-16 (commits `8a625d5` "fix: park, move and delete cars inside MongoDB transactions" y `4d62aa2` "build: run the local MongoDB as a single-node replica set")
- **Deciders:** curroga
- **Affects:** [aparcamiento](../features/aparcamiento/README.md), [coches](../features/coches/README.md), [calles](../features/calles/README.md); contenedores API y MongoDB ([c4-containers.md](../architecture/c4-containers.md))

## Context

- Aparcar un coche toca varios documentos: comprobar que el coche es del usuario, añadirlo a `coches` de la calle destino y, si estaba en otra calle, quitarlo de ella (`routes/calle.routes.js`, `POST /:calleId/coches/:cocheId`). El comentario de esa ruta pide que "o se aplica entero o no se aplica nada".

> Inferred: sin transacción, un fallo a mitad o dos peticiones cruzadas podían dejar el coche en dos calles o en ninguna, o llenar la última plaza dos veces; es lo que fijan los tests de carreras de `tests/calle.test.mjs`.
- Borrar un coche no lo sacaba de las calles donde estaba aparcado, así que su plaza quedaba ocupada para siempre: los [coches fantasma](../glossary.md) (`Readme.md`, "Limpiar coches fantasma"; `scripts/clean-phantom-cars.js`).
- MongoDB solo permite transacciones en una réplica (*replica set*) (`db/uri.js`, comentario; `docker-compose.yml`, comentario). MongoDB Atlas ya lo es (`Readme.md`, "Cómo Ejecutar").

## Decision

Usamos transacciones de MongoDB (`mongoose.connection.transaction`) para:

- **Aparcar y mover** (`routes/calle.routes.js`, `POST /:calleId/coches/:cocheId`): en una transacción se incrementa `parkVersion` del coche propio, se añade a la calle destino solo si ya está en ella o queda plaza libre (condición dentro del mismo `findOneAndUpdate`), y se quita de las demás calles. *Actualización: el [ADR 0004](0004-avisos-como-eventos.md) quita la condición de plaza libre y añade el evento `aparcado` a la misma transacción; liberar también va en transacción.*
- **Borrar un coche** (`routes/cars.routes.js`, `DELETE /:carId`): en una transacción se borra el coche del dueño y se saca de todas las calles.

Escribir `parkVersion` (`models/Cars.models.js:carsSchema.parkVersion`, `select: false`) hace que dos operaciones sobre el mismo coche choquen y se serialicen. Por eso MongoDB tiene que ser una réplica en todos los entornos: en local, una réplica de un nodo `rs0` (`docker-compose.yml`); en tests, `MongoMemoryReplSet` de un nodo (`tests/setup.mjs`).

## Alternatives considered

No registradas.

## Consequences

- **Good:** un coche nunca queda en dos calles ni en una calle si ya no existe; una calle nunca supera `numAparcamientos` con peticiones simultáneas (probado en `tests/calle.test.mjs`, p. ej. "two simultaneous parks or moves of the same car leave it on exactly one street", "deleting a car while it is being parked never leaves its id on a street").
- **Bad:** MongoDB independiente (un solo `mongod` sin `--replSet`) ya no sirve; el `docker-compose.yml` local pasó a réplica sin usuario ni contraseña, porque una réplica con autenticación necesita `keyFile` (comentario en `docker-compose.yml`). Las operaciones transaccionales dependen de que el driver de MongoDB 6 o superior devuelva el resultado de la función (comentario en `routes/calle.routes.js`).
- **Follow-ups:** limpiar los coches fantasma anteriores a esta decisión con `npm run clean:phantom-cars` ([runbook](../operations/runbooks/coches-fantasma.md)). Liberar un coche (`DELETE /:calleId/coches/:cocheId`) es una sola escritura y no usa transacción.
