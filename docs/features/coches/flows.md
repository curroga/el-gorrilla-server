---
title: Coches — flujos
owner: curroga
sources:
  - routes/cars.routes.js
  - routes/calle.routes.js
  - models/Cars.models.js
verified: 5b04d6c
status: current
---

# Flujos de coches

## Crear un coche (`POST /api/car`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as cars.routes.js POST
    participant M as Cars model
    participant DB as MongoDB cars
    participant E as error-handling
    U->>R: POST /api/car {modelo, matricula, color}
    R->>M: Cars.create({..., owner: payload._id})
    alt falta modelo o matricula, o tipo equivocado
        M->>E: ValidationError
        E-->>U: 400 {errorMessage} y no se guarda nada
    else
        M->>DB: insert
        R-->>U: 201 "Coche creado en la BD"
    end
```

## Borrar un coche (`DELETE /api/car/:carId`)

El borrado y la liberación de su plaza van en una transacción (`mongoose.connection.transaction`, que usa `ClientSession.withTransaction` del driver de MongoDB).

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as cars.routes.js DELETE
    participant T as Transacción
    participant C as MongoDB cars
    participant K as MongoDB calles
    U->>R: DELETE /api/car/:carId
    R->>T: transaction(session)
    loop mientras haya error transitorio (conflicto de escritura)
        T->>C: findOneAndDelete({_id, owner: payload._id})
        alt no existe o es ajeno
            T-->>R: false
        else borrado
            T->>K: updateMany({coches: carId}, $pull coches)
            T->>T: commit
            T-->>R: true
        end
    end
    alt false
        R-->>U: 404 "Coche no encontrado"
    else true
        R-->>U: 200 "Coche borrado"
    else error no transitorio o tiempo agotado
        R-->>U: 500 genérico (error-handling), nada aplicado
    end
```

- Saca el coche de **todas** las calles, también de copias duplicadas antiguas (test "unparks the car from every street, including duplicates").
- Un usuario que no es el dueño recibe `404` y el coche sigue aparcado (test "does not unpark a car when another user tries to delete it").
- Carrera con un aparcamiento: aparcar también escribe el coche (`parkVersion`), así que ambas transacciones chocan y una se reintenta. O el aparcamiento ocurre antes (y el borrado lo saca de la calle) o ve que el coche ya no existe y responde `404`. Nunca queda en una calle el id de un coche borrado (tests "deleting a car while it is being parked never leaves its id on a street" y "...while it is being moved..."). Detalle en [aparcamiento/flows.md](../aparcamiento/flows.md).
- Reintentos: los decide el driver de MongoDB (`node_modules/mongodb/lib/sessions.js:ClientSession.withTransaction`) para errores `TransientTransactionError` y `UnknownTransactionCommitResult`, con un límite de tiempo interno del driver (`MAX_TIMEOUT = 120000` ms en la versión instalada). El código de la API no configura ni reintentos ni tiempo.

## Ver y editar un coche propio

`GET /:carId` y `PATCH /:carId` buscan el coche con `findById` y responden `404 "Coche no encontrado"` si no existe o si `owner` no coincide con `req.payload._id`; un id mal formado responde `404 {"errorMessage":"Recurso no encontrado"}` (`error-handling/index.js`). `PATCH` escribe después con `runValidators` y responde `200 "Coche actualizado"`; ver hallazgo `F-COCHES-2` en el [README](README.md#hallazgos).
