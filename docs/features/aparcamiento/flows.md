---
title: Aparcamiento — flujos
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Cars.models.js
  - models/Calles.model.js
  - scripts/clean-phantom-cars.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Flujos de aparcamiento

Los cuerpos de respuesta son los exactos de `routes/calle.routes.js` y de los tests (`tests/calle.test.mjs`).

## Aparcar o mover un coche (`POST /api/calle/:calleId/coches/:cocheId`)

Todo el aparcamiento va en una transacción (`mongoose.connection.transaction`): o se aplica entero o no se aplica nada.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as calle.routes.js POST
    participant T as Transacción
    participant C as MongoDB cars
    participant K as MongoDB calles
    U->>R: POST /api/calle/:calleId/coches/:cocheId
    R->>T: transaction(session)
    T->>C: findOneAndUpdate({_id: cocheId, owner: payload._id}, $inc parkVersion)
    alt coche inexistente o ajeno
        T-->>R: 404 "Coche no encontrado"
    else coche bloqueado
        T->>K: findOneAndUpdate({_id: calleId, $or: [ya aparcado, $expr plaza libre]}, $addToSet coches)
        alt sin coincidencia y la calle existe
            T-->>R: 409 {errorMessage: "No hay plazas libres"}
        else sin coincidencia y la calle no existe
            T-->>R: 404 "Calle no encontrada"
        else calle actualizada
            T->>K: updateMany({_id distinto de calleId, coches: cocheId}, $pull coches)
            T->>T: commit
            T-->>R: 200 {message: "Coche añadido a la calle"}
        end
    end
    R-->>U: status y body devueltos por la transacción
```

- Los resultados `404` y `409` se devuelven desde dentro de la función de la transacción sin lanzar error, así que la transacción se confirma; como ninguna escritura de calle ha ocurrido, la ocupación no cambia. Si la calle está llena o no existe, el `$inc` de `parkVersion` ya hecho sí se confirma (contador interno, no se envía al cliente).
- Un `cocheId` mal formado provoca un `CastError` en `_id` y el manejador responde `404 {"errorMessage":"Recurso no encontrado"}` sin cambios (test "answers 404 for a malformed car id on park and changes nothing").
- Un fallo de escritura al mover (p. ej. el `$pull` en la calle anterior) aborta toda la transacción: `500 {"message":"Internal server error. Check the server console"}` y el coche sigue en la calle original.

## Reintentos por conflicto de escritura

`parkVersion` hace que dos transacciones sobre el mismo coche escriban el mismo documento. MongoDB aborta una con un error transitorio y `withTransaction` la vuelve a ejecutar desde el principio.

```mermaid
sequenceDiagram
    autonumber
    participant P1 as Transacción 1 (aparcar en B)
    participant P2 as Transacción 2 (aparcar en C o borrar coche)
    participant C as MongoDB cars
    participant D as Driver withTransaction
    P1->>C: $inc parkVersion (coche X)
    P2->>C: escritura sobre coche X
    C-->>P2: WriteConflict (TransientTransactionError)
    P2->>D: abort
    P1->>C: resto de escrituras y commit
    D->>P2: reintento desde el principio
    P2->>C: lee el estado ya confirmado por P1
    alt P2 es aparcar en C
        P2->>C: mueve el coche de B a C y commit
    else P2 es borrar el coche
        P2->>C: borra el coche y lo saca de B, commit
    end
```

- Resultado probado: el coche queda en una sola calle (test "two simultaneous parks or moves of the same car leave it on exactly one street") y nunca queda el id de un coche borrado en una calle (tests "deleting a car while it is being parked/moved never leaves its id on a street").
- Política de reintentos: la del driver (`node_modules/mongodb/lib/sessions.js:ClientSession.withTransaction`), que reintenta mientras el error sea `TransientTransactionError` o `UnknownTransactionCommitResult` y no se supere su `MAX_TIMEOUT` (120000 ms en la versión instalada). Después el error llega al manejador central como `500`. La API no configura estos valores.

## Carrera por la última plaza

La condición de plaza libre va en el filtro del mismo `findOneAndUpdate` que añade el coche, así que dos peticiones no pueden ocupar la misma plaza.

```mermaid
sequenceDiagram
    autonumber
    actor U1 as Usuario 1
    actor U2 as Usuario 2
    participant API
    participant K as MongoDB calles
    par
        U1->>API: aparcar coche A en calle con 1 plaza libre
    and
        U2->>API: aparcar coche B en la misma calle
    end
    API->>K: findOneAndUpdate con $expr (A)
    K-->>API: calle actualizada
    API->>K: findOneAndUpdate con $expr (B)
    K-->>API: null (ya no hay plaza, también tras un conflicto y reintento)
    API->>K: Calles.exists(calleId)
    API-->>U1: 200 {message: "Coche añadido a la calle"}
    API-->>U2: 409 {errorMessage: "No hay plazas libres"}
```

Probado con cuatro aparcamientos simultáneos en la última plaza (`[200, 409, 409, 409]`) y con un movimiento compitiendo con un coche nuevo (test "a move and a new park racing for the last space never exceed capacity").

## Liberar un coche (`DELETE /api/calle/:calleId/coches/:cocheId`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario o admin
    participant R as calle.routes.js DELETE
    participant C as MongoDB cars
    participant K as MongoDB calles
    U->>R: DELETE /api/calle/:calleId/coches/:cocheId
    alt cocheId no es un ObjectId válido
        R-->>U: 404 "Coche no encontrado" (no cambia nada)
    else role distinto de admin y el coche no es suyo o no existe
        R->>C: exists({_id: cocheId, owner: payload._id})
        C-->>R: null
        R-->>U: 404 "Coche no encontrado" (no cambia nada)
    else admin, o el coche es suyo
        R->>K: findByIdAndUpdate(calleId, $pull coches)
        alt calleId mal formado
            R-->>U: 404 {errorMessage: "Recurso no encontrado"}
        else calle inexistente
            R-->>U: 404 "Calle no encontrada"
        else
            R-->>U: 200 {message: "Coche quitado de la calle"}
        end
    end
```

Sin transacción: una sola escritura atómica sobre la calle. Responde `200` también si el coche no estaba en esa calle (hallazgo `F-APARC-1` en el [README](README.md#hallazgos)).

## Limpieza de coches fantasma (`scripts/clean-phantom-cars.js`)

```mermaid
sequenceDiagram
    autonumber
    actor O as Operador
    participant S as clean-phantom-cars.js
    participant K as MongoDB calles (driver)
    participant C as MongoDB cars
    O->>S: npm run clean:phantom-cars [-- --apply]
    S->>K: connect(MONGO_URI)
    alt conexión falla
        S-->>O: "Error limpiando coches fantasma:" y código de salida 1
    else
        S->>K: find calles con coches.0, proyección name y coches
        S->>C: find _id in ids con formato ObjectId
        S->>S: fantasmas = valores sin coche existente (comparación en minúsculas)
        alt ninguno
            S-->>O: "No hay coches fantasma: no hay nada que limpiar."
        else sin --apply
            S-->>O: lista por calle, Total y cómo aplicar (no escribe)
        else con --apply
            loop por cada calle con fantasmas
                S->>K: findOneAndUpdate($pull coches in fantasmas, returnDocument before)
            end
            S-->>O: "Quitados N coche(s) fantasma de M calle(s)."
        end
        S->>K: disconnect
    end
```

- Lee y escribe con el driver (`Calles.collection`) para quitar exactamente los valores guardados, aunque sean textos, ids en mayúsculas o `null`; un coche real guardado como texto (también en mayúsculas) se conserva (tests de `tests/phantom-cars.test.mjs`).
- Idempotente: una segunda ejecución no cambia nada (test "with --apply removes duplicated phantoms and a second run changes nothing").
- El recuento de quitados se calcula con el documento anterior y solo cuenta los fantasmas, para que un aparcamiento simultáneo no lo altere (`removePhantoms`).
- Usa `MONGODB_URI` o, si no existe, la réplica local (`db/uri.js`); el script npm carga `env/.env` si existe (`package.json:clean:phantom-cars`).
