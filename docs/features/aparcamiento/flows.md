---
title: Aparcamiento — flujos
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Cars.models.js
  - models/Calles.model.js
  - models/Eventos.model.js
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
    participant E as MongoDB eventos
    U->>R: POST /api/calle/:calleId/coches/:cocheId
    R->>T: transaction(session)
    T->>C: findOneAndUpdate({_id: cocheId, owner: payload._id}, $inc parkVersion)
    alt coche inexistente o ajeno
        T-->>R: 404 "Coche no encontrado"
    else coche bloqueado
        T->>K: findOneAndUpdate({_id: calleId}, $addToSet coches) (devuelve la calle de antes)
        alt la calle no existe
            T-->>R: 404 "Calle no encontrada"
        else calle actualizada
            opt el coche no estaba ya en esta calle
                T->>E: create aparcado {calle, usuario: payload._id, fuente: vecino}
            end
            T->>K: updateMany({_id distinto de calleId, coches: cocheId}, $pull coches)
            T->>T: commit
            T-->>R: 200 {message: "Coche añadido a la calle"}
        end
    end
    opt llegada nueva confirmada
        R->>E: comprobar si hay avisos recientes de huecos en esa calle
    end
    R-->>U: status y body de la transacción; cabecera X-Preguntar-Huecos solo en 200
```

- Solo el `200` de este POST autenticado incluye `X-Preguntar-Huecos`, expuesta por CORS en esa misma respuesta. El JSON sigue siendo `{"message":"Coche añadido a la calle"}` y la API pública no cambia.
- `si` indica una llegada nueva sin eventos `hueco_libre` ni `huecos_vistos` en esa calle de hace estrictamente menos de 10 minutos. Un aviso de hace exactamente 10 minutos y el evento `aparcado` no cuentan. Se consultan los eventos con el índice de calle y fecha, no el nivel de disponibilidad público, que puede ocultar un aviso más reciente.
- `no` indica que no se debe preguntar: hay un aviso reciente, el coche ya estaba en esa calle o falló la consulta. La consulta se hace tras confirmar la transacción, así que su fallo no deshace ni cambia la respuesta de aparcamiento. La cabecera no contiene datos personales; el límite de una encuesta diaria se aplica en el dispositivo.
- No hay comprobación de plazas: se aparca aunque la cuenta diga que la calle está llena ([ADR 0004](../../adr/0004-avisos-como-eventos.md)).
- Los `404` se devuelven desde dentro de la función de la transacción sin lanzar error, así que la transacción se confirma; como ninguna escritura de calle ni de evento ha ocurrido, nada cambia. Si la calle no existe, el `$inc` de `parkVersion` ya hecho sí se confirma (contador interno, no se envía al cliente).
- Un `cocheId` mal formado provoca un `CastError` en `_id` y el manejador responde `404 {"errorMessage":"Recurso no encontrado"}` sin cambios (test "answers 404 for a malformed car id on park and changes nothing").
- Un fallo de escritura al mover (p. ej. el `$pull` en la calle anterior) aborta toda la transacción: `500 {"message":"Internal server error. Check the server console"}`, el coche sigue en la calle original y no queda ningún evento (test "a failed write while moving rolls the event back with the move").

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

## Aparcamientos simultáneos en la misma calle

Desde el [ADR 0004](../../adr/0004-avisos-como-eventos.md) no hay "última plaza" que disputar: varios aparcamientos a la vez en la misma calle se aplican todos (choques de escritura en la calle se resuelven con los reintentos de `withTransaction`). Probado con cuatro aparcamientos simultáneos en una calle con una plaza libre según la cuenta (`[200, 200, 200, 200]`, test "four parallel parks on the last free space all succeed (S4 fase 1)") y con un movimiento compitiendo con un coche nuevo (test "a move and a new park racing for the last space both succeed (S4 fase 1)"). La calle puede quedar con `numOcupados > numAparcamientos`; ver [estados de calles](../calles/states.md).

## Liberar un coche (`DELETE /api/calle/:calleId/coches/:cocheId`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario o admin
    participant R as calle.routes.js DELETE
    participant C as MongoDB cars
    participant K as MongoDB calles
    participant E as MongoDB eventos
    U->>R: DELETE /api/calle/:calleId/coches/:cocheId
    alt cocheId no es un ObjectId válido
        R-->>U: 404 "Coche no encontrado" (no cambia nada)
    else
        R->>C: exists({_id: cocheId, owner: payload._id}) → esDueño
    end
    alt no es el dueño y (soloPropietario presente o role distinto de admin)
        R-->>U: 404 "Coche no encontrado" (no cambia nada)
    else dueño, o admin sin soloPropietario
        R->>K: transacción: findOneAndUpdate({_id: calleId}, $pull coches) (calle de antes)
        opt esDueño y el coche estaba en esa calle
            R->>E: create hueco_libre {calle, usuario: payload._id, fuente: vecino}
        end
        alt calleId mal formado
            R-->>U: 404 {errorMessage: "Recurso no encontrado"}
        else calle inexistente
            R-->>U: 404 "Calle no encontrada"
        else
            R-->>U: 200 {message: "Coche quitado de la calle"}
        end
    end
```

El `$pull` y el `hueco_libre` van en una transacción: o se aplican los dos o ninguno. Un admin que libera un coche ajeno (o un id fantasma) hace limpieza: no escribe evento. Responde `200` también si el coche no estaba en esa calle, y entonces tampoco escribe evento (hallazgo `F-APARC-1` en el [README](README.md#hallazgos)).

La acción «Me voy» usa `?soloPropietario=1`: solo el dueño puede liberar el coche, aunque la sesión activa sea de un administrador. Si no es el dueño, la ruta devuelve el mismo `404 "Coche no encontrado"` sin quitar el coche ni escribir un evento. Cualquier aparición del parámetro, aunque esté repetido, vacío o con otro valor, activa la misma restricción: la ruta falla cerrada. Las llamadas sin ese parámetro conservan la limpieza de coches ajenos o fantasma por administradores.

## Avisos de vecinos (`POST /api/calle/:calleId/eventos`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as calle.routes.js POST eventos
    participant K as MongoDB calles
    participant E as MongoDB eventos
    U->>R: POST {tipo, valor?}
    R->>K: exists({_id: calleId})
    alt calleId mal formado
        R-->>U: 404 {errorMessage: "Recurso no encontrado"}
    else la calle no existe
        R-->>U: 404 "Calle no encontrada"
    else tipo no es huecos_vistos, habia_sitio ni no_habia_sitio
        R-->>U: 400 {errorMessage: "El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio"}
    else
        R->>R: validate {calle, tipo, valor, usuario: payload._id, fuente: vecino}
        alt valor no válido (ValidationError)
            R-->>U: 400 {errorMessage: mensaje del modelo}
        else
            R->>E: exists({calle, usuario, tipo, fecha > ahora − 10 min})
            alt ya avisó de ese tipo en esa calle hace menos de 10 min
                R-->>U: 429 {errorMessage: "Ya has avisado hace poco en esta calle"}
            else
                R->>E: save
                R-->>U: 201 {_id, calle, tipo, valor?, fuente, fecha}
            end
        end
    end
```

- Sin token, `isAuthenticated` responde `401` antes de leer nada.
- `usuario`, `fuente`, `fecha` y `calle` del cuerpo se ignoran (test "ignores usuario, fuente, fecha and calle sent by the client"). La respuesta no incluye `usuario`.
- Mensajes de validación: [data.md](data.md#validación-400).
- Límite de abuso (S14): el mismo usuario no puede repetir el mismo `tipo` en la misma calle durante 10 min (`ESPERA_AVISO_REPETIDO_MIN`); otros usuarios, otros tipos y otras calles no se ven afectados. Un aviso no válido responde `400` antes que `429`. `aparcado` y `hueco_libre` (aparcar/liberar) no cuentan para este límite. Tests: `POST /api/calle/:calleId/eventos throttle (S14)` en `tests/eventos.test.mjs`.
- La comprobación y la escritura no son atómicas: dos peticiones simultáneas pueden guardar los dos avisos. El cálculo cuenta a cada usuario una sola vez ([disponibilidad](../calles/disponibilidad.md#límites-por-usuario-s14)), así que no cambian la disponibilidad.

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
