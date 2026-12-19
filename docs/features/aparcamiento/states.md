---
title: Aparcamiento — estados
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Cars.models.js
  - models/Calles.model.js
  - scripts/clean-phantom-cars.js
verified: 5b04d6c
status: current
---

# Estados del aparcamiento

Ningún documento guarda un campo de estado de aparcamiento. Los estados son **derivados**: un coche está aparcado en una calle si su id está en `Calles.coches` de esa calle (`models/Calles.model.js:coches`). El estado de ocupación de la calle está en [calles/states.md](../calles/states.md).

## Coche

Invariante que buscan las transacciones: un coche existente está como mucho en una calle, y un coche borrado no está en ninguna (tests "two simultaneous parks or moves of the same car leave it on exactly one street" y "deleting a car while it is being parked never leaves its id on a street").

```mermaid
stateDiagram-v2
    [*] --> NoAparcado: POST /api/car
    NoAparcado --> Aparcado: aparcar [dueño] / evento aparcado
    NoAparcado --> NoAparcado: aparcar [calle inexistente 404]
    Aparcado --> Aparcado: mover a otra calle [dueño] / evento aparcado en la nueva
    Aparcado --> Aparcado: aparcar en la misma calle [sin cambios]
    Aparcado --> NoAparcado: liberar [dueño] / evento hueco_libre
    Aparcado --> NoAparcado: liberar [admin, coche ajeno] (limpieza, sin evento)
    Aparcado --> NoAparcado: admin borra la calle
    NoAparcado --> [*]: DELETE /api/car [dueño]
    Aparcado --> [*]: DELETE /api/car [dueño, lo saca de las calles]
```

| Desde | Hasta | Disparador | Guarda | Código |
|---|---|---|---|---|
| — | NoAparcado | Crear coche | Usuario autenticado | `routes/cars.routes.js:POST /` |
| NoAparcado | Aparcado | `POST /api/calle/:calleId/coches/:cocheId` | Coche con `owner = req.payload._id`; calle existe (sin comprobar plazas, [ADR 0004](../../adr/0004-avisos-como-eventos.md)). Escribe `aparcado` | `routes/calle.routes.js:POST /:calleId/coches/:cocheId` (`findOneAndUpdate` de `Cars` y de `Calles`, `Eventos.create`) |
| Aparcado (calle A) | Aparcado (calle B) | La misma ruta con otra calle | Igual que aparcar en B (escribe `aparcado` en B); después `updateMany` con `$pull` en las demás calles, en la misma transacción | mismo handler |
| Aparcado | Aparcado (sin cambios) | La misma ruta con la calle actual | El coche ya estaba en la calle de antes del `$addToSet`: sin evento | mismo handler |
| Aparcado | NoAparcado | `DELETE /api/calle/:calleId/coches/:cocheId` | Id válido; dueño o `role` admin en el token; calle existe. Escribe `hueco_libre` solo si es el dueño | `routes/calle.routes.js:DELETE /:calleId/coches/:cocheId` |
| Aparcado | NoAparcado | Admin borra la calle | `isAdmin` | `routes/calle.routes.js:DELETE /:calleId` |
| NoAparcado / Aparcado | fin | `DELETE /api/car/:carId` | Dueño; transacción que borra el coche y hace `$pull` en todas las calles | `routes/cars.routes.js:DELETE /:carId` |

Cualquier fallo dentro de la transacción de aparcar o mover deja el coche donde estaba (tests "a failed write while moving rolls the whole move back" y "a server-rejected pull while moving rolls the whole move back").

## Entrada de `Calles.coches` (coche fantasma)

Un [coche fantasma](../../glossary.md) es un valor de `Calles.coches` que no corresponde a ningún coche existente: un id de coche borrado, un texto que no es un ObjectId o `null` (`scripts/clean-phantom-cars.js:findPhantomCars`).

```mermaid
stateDiagram-v2
    [*] --> Valida: aparcar
    Valida --> [*]: liberar, mover o borrar coche por la API
    Valida --> Fantasma: coche borrado sin sacarlo de las calles
    [*] --> Fantasma: valor editado a mano
    Fantasma --> [*]: script con --apply
    Fantasma --> [*]: admin libera el id
```

| Desde | Hasta | Disparador | Guarda | Código |
|---|---|---|---|---|
| Valida | Fantasma | Coche borrado antes del arreglo, o borrado a mano en MongoDB | — | Histórico: el `DELETE /api/car/:carId` antiguo (según `Readme.md`, "Limpiar coches fantasma") |
| Fantasma | fin | `npm run clean:phantom-cars -- --apply` | Valor no es ObjectId o no hay coche con ese id (comparación en minúsculas) | `scripts/clean-phantom-cars.js:removePhantoms` |
| Fantasma | fin | Admin libera el id | `cocheId` con formato de ObjectId | `routes/calle.routes.js:DELETE /:calleId/coches/:cocheId` |

## Hallazgos

- Con el código actual, un coche no puede pasar a Fantasma por la API: el borrado lo saca de las calles en la misma transacción. Solo quedan los fantasmas antiguos o los que cree una edición manual de la base de datos.
- Un fantasma con formato inválido (p. ej. `"abc"`) solo se puede quitar con el script: la ruta de liberar responde `404` a ids mal formados, también para el admin (test "answers 404 for malformed ids on unpark, for users and admins, and changes nothing").
- Mientras exista, un fantasma ocupa plaza en la cuenta (`numOcupados`); ya no impide aparcar.
- `Aparcado --> NoAparcado` por borrar la calle no deja rastro ni avisa al dueño (ver `F-CALLES-7` en [calles](../calles/README.md#hallazgos)).
