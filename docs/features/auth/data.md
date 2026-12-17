---
title: Autenticación — modelo de datos
owner: curroga
sources:
  - models/User.model.js
  - routes/auth.routes.js
  - routes/calle.routes.js
  - db/index.js
verified: 5b04d6c
status: current
---

# Modelo de datos: User

```mermaid
erDiagram
    USER ||--o{ CARS : "owner"
    USER }o--o{ CALLES : "favoritos"
    USER {
        ObjectId _id PK
        string username UK "trim, obligatorio"
        string email UK "lowercase, trim, obligatorio"
        string password "hash bcrypt"
        string role "user | admin"
        ObjectIdList favoritos FK "ref Calles"
        date createdAt
        date updatedAt
    }
```

Colección MongoDB: `users` (modelo `User`, `models/User.model.js`). Las entidades `CALLES` y `CARS` se describen en [calles/data.md](../calles/data.md) y [coches/data.md](../coches/data.md).

## Diccionario de datos

| Entidad.campo | Tipo | Significado | Valores válidos | Unidades | Escrito por |
|---|---|---|---|---|---|
| `User._id` | ObjectId | Identificador; va en el token como `_id` | — | — | MongoDB al crear (`routes/auth.routes.js:POST /signup`) |
| `User.username` | String | Nombre con el que se inicia sesión | Obligatorio ("El nombre de usuario es obligatorio"), único, sin espacios en los extremos (`trim`) | — | `POST /signup` |
| `User.email` | String | Correo del usuario | Obligatorio, único, se guarda en minúsculas; debe cumplir `emailRegex` de `POST /signup` | — | `POST /signup` |
| `User.password` | String | Hash bcrypt de la contraseña (nunca el texto) | Texto de entrada: mín. 8 caracteres, minúscula, mayúscula y dígito | coste de sal `12` | `POST /signup` (`bcrypt.genSalt(12)`, `bcrypt.hash`) |
| `User.role` | String (enum) | Rol de autorización | `user`, `admin`; por defecto `user` | — | Por defecto al crear; el registro nunca usa el `role` del cliente. Ningún endpoint lo cambia |
| `User.favoritos` | [ObjectId → `Calles`] | Calles favoritas del usuario | Ids de calle; sin duplicados al añadir (`$addToSet`) | — | `routes/calle.routes.js:POST /favoritos/:calleId` (`$addToSet`) y `DELETE /favoritos/:calleId` (`$pull`); ver [calles](../calles/README.md) |
| `User.createdAt`, `User.updatedAt` | Date | Marcas de tiempo | — | — | Mongoose (`timestamps: true`) |

## Índices

- Únicos en `username` y `email` (`unique: true` en `models/User.model.js`). Se crean con `User.init()` en `db/index.js:ready`; el servidor no escucha hasta que existen (`server.js`). Son la garantía real contra registros simultáneos duplicados: el segundo recibe el error `11000` y la ruta responde `409` (`routes/auth.routes.js:POST /signup`, catch).
- Si la base de datos ya tiene usuarios duplicados, el índice no se crea y el servidor termina con código 1 (`db/index.js`, procedimiento en el [Readme](../../../Readme.md#usuarios-duplicados)).

## Retención

Ningún endpoint borra usuarios. Retención y borrado de cuentas: TBD (owner: curroga).

## Open questions

- Retención y borrado de cuentas (incluido qué pasa con sus coches y favoritos): TBD (owner: curroga).
