---
title: Coches — modelo de datos
owner: curroga
sources:
  - models/Cars.models.js
  - routes/cars.routes.js
  - routes/calle.routes.js
verified: 5b04d6c
status: current
---

# Modelo de datos: Cars

```mermaid
erDiagram
    USER ||--o{ CARS : "owner"
    CALLES |o--o{ CARS : "coches (aparcados)"
    CARS {
        ObjectId _id PK
        string modelo "obligatorio"
        string matricula "obligatoria"
        string color
        ObjectId owner FK "ref User"
        number parkVersion "interno, select false"
        date aparcadoDesde "opcional, solo en la lista del dueño"
        date createdAt
        date updatedAt
    }
```

Colección MongoDB: `cars` (modelo `Cars`, `models/Cars.models.js`). `USER` está en [auth/data.md](../auth/data.md) y `CALLES` en [calles/data.md](../calles/data.md). Un coche no guarda en qué calle está: la relación vive en `Calles.coches`.

## Diccionario de datos

| Entidad.campo | Tipo | Significado | Valores válidos | Unidades | Escrito por |
|---|---|---|---|---|---|
| `Cars.modelo` | String | Modelo del coche | Obligatorio: "El modelo es obligatorio" | — | `routes/cars.routes.js:POST /`, `PATCH /:carId` |
| `Cars.matricula` | String | Matrícula | Obligatoria: "La matrícula es obligatoria"; sin formato ni unicidad | — | `POST /`, `PATCH /:carId` |
| `Cars.color` | String | Color | Opcional; un tipo equivocado (p. ej. un objeto) → `400 "Formato de datos no válido"` | — | `POST /`, `PATCH /:carId` |
| `Cars.owner` | ObjectId → `User` | Dueño del coche | El `_id` del token; no obligatorio en el esquema | — | `POST /` (`owner: req.payload._id`); nunca se edita |
| `Cars.aparcadoDesde` | Date | Llegada del coche a la calle actual | Opcional; misma `fecha` que el evento `aparcado` | ISO 8601 UTC en la API | Servidor, en la transacción de aparcamiento |
| `Cars.parkVersion` | Number | [Bloqueo de aparcamiento](../../glossary.md): contador que cada aparcamiento incrementa para que dos operaciones sobre el mismo coche choquen | Entero creciente; ausente hasta el primer aparcamiento | — | `routes/calle.routes.js:POST /:calleId/coches/:cocheId` (`$inc`, con `timestamps: false`) |
| `Cars.createdAt`, `Cars.updatedAt` | Date | Marcas de tiempo | — | — | Mongoose (`timestamps: true`); aparcar no cambia `updatedAt` |

- `parkVersion` nunca se envía al cliente (`select: false`) y aparcar no toca `updatedAt` (test "the internal lock written by parking is not sent to clients and does not touch updatedAt").
- Si una transacción de aparcamiento se aborta, `parkVersion` no se guarda (test "a server-rejected pull while moving rolls the whole move back").

## Hora de llegada

Solo `GET /api/car` devuelve `aparcadoDesde` al dueño. No aparece en el detalle del coche ni en las calles. Si han pasado más de 12 horas, el cliente puede preguntar «¿Sigues aparcado en [calle]?». Si falta la fecha, incluso en aparcamientos antiguos, no se deduce de `updatedAt` ni del historial del usuario.

Editar el coche o repetir el aparcamiento en la misma calle conserva la fecha. Cambiar de calle registra una nueva llegada. Al retirar el coche (también si lo retira un administrador) o borrar la calle, se elimina la fecha en la misma transacción.

## Validación (400)

Los mensajes exactos están en [Datos no válidos (400)](../../../Readme.md#datos-no-válidos-400) y en [errores](../../operations/errors.md). En `PATCH`, los campos que no llegan no cambian (test "PATCH leaves the omitted fields unchanged").

## Retención

Un coche se borra definitivamente con `DELETE /:carId`. Retención: TBD (owner: curroga).
