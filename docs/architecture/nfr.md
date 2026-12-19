---
title: Requisitos no funcionales
owner: curroga
sources:
  - routes/**
  - models/Calles.model.js
  - db/**
  - server.js
  - .github/workflows/ci.yml
verified: 5b04d6c
status: current
---

# Requisitos no funcionales

Cada objetivo necesita una fuente (una decisión, un contrato, una persona). Los valores desconocidos quedan como `TBD (owner)`: no se inventan. La API no está desplegada ([deployment.md](deployment.md)), así que no hay mediciones reales.

## Objetivos

| Área | Objetivo | Medido con | Fuente | Actual |
|---|---|---|---|---|
| Disponibilidad (SLO) | TBD (owner: curroga) | TBD | — | Sin despliegue |
| Latencia p95, endpoints clave | TBD (owner: curroga) | TBD | — | Sin medir |
| Rendimiento / límites de escala | TBD (owner: curroga) | TBD | — | Sin medir; sin paginación: `GET /api/calle` devuelve todas las calles con sus coches (`routes/calle.routes.js`) |
| Retención de datos | TBD (owner: curroga) | — | — | No hay borrado automático: usuarios, coches y calles se guardan hasta que alguien los borra |
| Copias de seguridad (RPO / RTO) | TBD (owner: curroga) | — | — | Ninguna en el código; en local los datos viven en el volumen Docker `mongo-data` (`docker-compose.yml`) |
| Límite de peticiones (rate limiting) | TBD (owner: curroga) | — | — | No hay ninguno (`config/index.js` no lo configura) |

## Lo que el código sí garantiza

| Propiedad | Qué garantiza | Dónde |
|---|---|---|
| Atomicidad al aparcar, mover y borrar coches | Se aplica todo o nada; si chocan dos operaciones, `withTransaction` reintenta. Requiere MongoDB en réplica ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)). | `routes/calle.routes.js` (`POST /:calleId/coches/:cocheId`), `routes/cars.routes.js` (`DELETE /:carId`) |
| Aparcar nunca se pierde | Desde el [ADR 0004](../adr/0004-avisos-como-eventos.md) ya no se garantiza "nunca más coches que plazas": aparcar se registra siempre y escribe su evento `aparcado` en la misma transacción. | `routes/calle.routes.js` (`POST /:calleId/coches/:cocheId`); probado en `tests/calle.test.mjs` ("four parallel parks on the last free space all succeed") y `tests/eventos.test.mjs` |
| Ocupación coherente | `numOcupados` y `numLibres` se calculan al leer y no pueden contradecir a `coches` ([ADR 0002](../adr/0002-ocupacion-calculada-al-leer.md)). | `models/Calles.model.js` (virtuals) |
| Sesión acotada | El token caduca a las **3 horas** (`expiresIn: "3h"`); no hay renovación. | `routes/auth.routes.js` (`POST /login`) |
| Coste del hash de contraseñas | bcrypt con `genSalt(12)`. | `routes/auth.routes.js` (`POST /signup`) |
| Arranque seguro | El servidor no escucha hasta tener la base de datos conectada y los índices únicos creados; si falla, sale con código 1. | `server.js`, `db/index.js` |
| Unicidad de usuarios | Índices únicos en `username` y `email`, también ante registros simultáneos. | `models/User.model.js`, `routes/auth.routes.js` (error `11000` → 409) |

## Open questions

- ¿Qué disponibilidad y latencia se esperan cuando la API se despliegue? (owner: curroga)
- ¿Cuántas calles, usuarios y coches se esperan? Determina si `GET /api/calle` necesita paginación. (owner: curroga)
- ¿Cuánto tiempo se conservan las cuentas y coches de usuarios inactivos? (owner: curroga)
- ¿Qué política de copias de seguridad y restauración tendrá la base de datos de producción? (owner: curroga)
- ¿Hace falta limitar peticiones (por ejemplo en `/api/auth/login`)? (owner: curroga)
