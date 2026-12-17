---
title: Coches — visión general
owner: curroga
sources:
  - routes/cars.routes.js
  - models/Cars.models.js
  - models/Calles.model.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Coches

Cada usuario registra sus [coches](../../glossary.md) y solo él puede verlos, editarlos y borrarlos por `/api/car`. Borrar un coche lo saca a la vez de las calles donde esté aparcado.

Casos de uso:

- Listar mis coches (`routes/cars.routes.js:GET /`, filtra por `owner: req.payload._id`).
- Crear un coche; el dueño es siempre el usuario del token (`POST /`).
- Ver y editar un coche propio (`GET /:carId`, `PATCH /:carId`).
- Borrar un coche propio y liberar su plaza (`DELETE /:carId`, en una [transacción](../../glossary.md)).

Aparcar, mover y liberar un coche está en [aparcamiento](../aparcamiento/README.md). Los endpoints y sus códigos están en [Endpoints de la API](../../../Readme.md#endpoints-de-la-api).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    client["Cliente web (externo)"]
    subgraph api["Contenedor API (Express)"]
        auth["isAuthenticated"]
        routes["cars.routes.js"]
        tx["mongoose.connection.transaction<br/>(solo DELETE)"]
        cars["Cars model"]
        calles["Calles model"]
        errh["error-handling/index.js"]
    end
    db[("MongoDB replica set: cars, calles")]
    client -->|"HTTP JSON + Bearer"| auth --> routes
    routes --> cars
    routes --> tx
    tx -->|"findOneAndDelete"| cars
    tx -->|"updateMany $pull coches"| calles
    cars --> db
    calles --> db
    routes -->|"ValidationError / CastError"| errh
```

| Componente | Responsabilidad | Código |
|---|---|---|
| Rutas de coches | CRUD limitado al dueño; responde `404 "Coche no encontrado"` tanto si no existe como si es ajeno | `routes/cars.routes.js` |
| Transacción de borrado | Borra el coche (solo si es del usuario) y hace `$pull` del id en todas las calles; o todo o nada | `routes/cars.routes.js:DELETE /:carId` |
| Modelo `Cars` | Esquema; `parkVersion` oculto (`select: false`) | `models/Cars.models.js` |
| Manejador de errores | `400` por datos no válidos, `404` por id mal formado | `error-handling/index.js` |

## Reglas de propiedad

| Operación | Cómo se comprueba el dueño | Código |
|---|---|---|
| Listar | Filtro `{ owner: req.payload._id }` | `GET /` |
| Crear | `owner` lo pone el servidor desde el token; el body no puede cambiarlo | `POST /` |
| Ver | `findById` y después `owner.toString() !== req.payload._id` → `404` | `GET /:carId` |
| Editar | Igual que ver, y luego `findByIdAndUpdate` con `runValidators` | `PATCH /:carId` |
| Borrar | Filtro `{ _id: carId, owner: req.payload._id }` dentro de la transacción | `DELETE /:carId` |

No hay excepción para el admin en estas rutas: un admin tampoco ve ni borra coches ajenos por `/api/car`. Solo puede liberar coches ajenos de una calle (ver [aparcamiento](../aparcamiento/README.md)).

## Depende de / lo usan

- Usa: [autenticación](../auth/README.md) (`isAuthenticated`, `req.payload._id`), MongoDB como réplica (*replica set*) por las transacciones (ver [ADR 0001](../../adr/0001-replica-set-y-transacciones.md)), el modelo de [calles](../calles/README.md).
- Lo usan: [aparcamiento](../aparcamiento/README.md) (solo aparca coches propios y escribe `parkVersion`); [calles](../calles/README.md) al hacer `populate("coches")`.

## Documentos de esta funcionalidad

- [Modelo de datos](data.md): entidad `Cars`.
- [Flujos](flows.md): crear y borrar un coche (con la carrera contra un aparcamiento).
- No hay `states.md` aquí: `Cars` no tiene campo de estado. Su único ciclo de vida (aparcado / no aparcado) está en [aparcamiento/states.md](../aparcamiento/states.md).

## Hallazgos

- `F-COCHES-1`: `owner` no es obligatorio en el esquema (`models/Cars.models.js`). Un coche guardado sin `owner` (fuera de la API) haría fallar `owner.toString()` en `GET /:carId` y `PATCH /:carId` con un `500` en vez de `404`.
  > Inferred: por la API todos los coches se crean con `owner`, así que solo afecta a datos creados a mano.
- `F-COCHES-2`: `PATCH /:carId` comprueba el dueño con `findById` y escribe con un segundo `findByIdAndUpdate` sin transacción. Si el coche se borra entre las dos operaciones, la respuesta es `200 "Coche actualizado"` sin que exista el coche.
- `F-COCHES-3`: `matricula` no tiene formato ni unicidad: dos usuarios (o el mismo) pueden registrar la misma matrícula.
- `F-COCHES-4`: los coches de cualquier usuario se ven en `GET /api/calle` por el `populate` (ver `F-CALLES-4` en [calles](../calles/README.md#hallazgos)), aunque `/api/car` los oculta a quien no es su dueño.

## Open questions

- ¿Debe `matricula` ser única o tener formato validado? (owner: curroga)
- ¿Debe el admin poder ver o borrar coches de otros usuarios? (owner: curroga)

## Ver también

[Datos](data.md) · [Flujos](flows.md) · [Glosario](../../glossary.md) · [ADR 0001](../../adr/0001-replica-set-y-transacciones.md)
