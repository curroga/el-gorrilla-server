---
title: Autenticación y autorización
owner: curroga
sources:
  - routes/**
  - middlewares/auth.middlewares.js
  - models/User.model.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Autenticación y autorización

Autenticación con JWT propio (sin proveedor de identidad externo). La decisión y sus consecuencias están en [ADR 0003](../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md); los términos, en el [glosario](../glossary.md); el detalle funcional, en [features/auth](../features/auth/README.md).

```mermaid
sequenceDiagram
    actor U as Usuario
    participant SPA as SPA (navegador)
    participant API
    participant DB as MongoDB
    U->>SPA: username + password
    SPA->>API: POST /api/auth/login
    API->>DB: User.findOne({ username })
    alt usuario no existe o bcrypt.compare falla
        API-->>SPA: 401 Credenciales no validas
    else credenciales correctas
        API->>API: jwt.sign({_id, username, email, role}, TOKEN_SECRET, HS256, 3h)
        API-->>SPA: 200 { authToken }
        SPA->>SPA: localStorage.setItem("authToken")
        SPA->>API: GET /api/auth/verify + Authorization: Bearer
        API->>API: isAuthenticated: firma HS256 y caducidad
        API-->>SPA: 200 payload (rol incluido)
    end
    SPA->>API: petición protegida + Authorization: Bearer
    alt token ausente, mal formado, caducado o con otra firma
        API-->>SPA: 401 Token no valido o no hay token
    else ruta de admin y role distinto de admin
        API-->>SPA: 403 No eres Admin
    end
```

Código del flujo: `routes/auth.routes.js` (`POST /signup`, `POST /login`, `GET /verify`), `middlewares/auth.middlewares.js` (`isAuthenticated`, `isAdmin`), `error-handling/index.js` (`UnauthorizedError` → 401). En el cliente: [`Login.jsx`](https://github.com/curroga/el-gorrilla-client/blob/master/src/components/Login.jsx), [`config.service.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/services/config.service.js), [`auth.context.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/context/auth.context.js).

## Registro y credenciales

| Regla | Dónde |
|---|---|
| `username`, `email` y `password` obligatorios y de tipo texto (un objeto como `{"$gt": ""}` se rechaza con 400). | `routes/auth.routes.js` (`POST /signup`, `POST /login`) |
| Contraseña de al menos 8 caracteres con una minúscula, una mayúscula y un número (`passwordRegex`). | `routes/auth.routes.js` (`POST /signup`) |
| Email con formato válido (`emailRegex`); se guarda en minúsculas. | `routes/auth.routes.js`, `models/User.model.js` |
| `username` y `email` únicos (índices únicos; 409 si ya existen, también en registros simultáneos). | `models/User.model.js`, `routes/auth.routes.js` |
| La contraseña se guarda como hash bcrypt (`genSalt(12)`). | `routes/auth.routes.js` (`POST /signup`) |
| El registro siempre crea `role: "user"`: el `role` del cuerpo se ignora. | `routes/auth.routes.js` (`POST /signup`, objeto `newUser`) |
| El login responde lo mismo si el usuario no existe o la contraseña es incorrecta. | `routes/auth.routes.js` (`POST /login`) |

## Token

| Propiedad | Valor | Dónde |
|---|---|---|
| Algoritmo | HS256 (firma y verificación) | `routes/auth.routes.js`, `middlewares/auth.middlewares.js:isAuthenticated` (`algorithms: ["HS256"]`) |
| Secreto | `TOKEN_SECRET` ([config.md](../operations/config.md)) | ídem |
| Caducidad | 3 h; sin renovación ni revocación | `routes/auth.routes.js` (`expiresIn: "3h"`) |
| Payload | `_id`, `username`, `email`, `role` | `routes/auth.routes.js` |
| Transporte | Solo cabecera `Authorization: Bearer <token>`; otro esquema o ninguna cabecera cuenta como "sin token" | `middlewares/auth.middlewares.js:isAuthenticated.getToken` |

## Roles × permisos

Dos roles (`models/User.model.js:userSchema.role`, enum `user` | `admin`). "Propio" = coche con `owner` igual al `_id` del token. La lista completa de rutas está en [Readme.md, "Endpoints de la API"](../../Readme.md#endpoints-de-la-api).

| Permiso | Anónimo | user | admin | Se comprueba en |
|---|---|---|---|---|
| Registrarse, iniciar sesión | ✓ | ✓ | ✓ | `routes/auth.routes.js` (sin middleware) |
| Verificar el token (`GET /api/auth/verify`) | — | ✓ | ✓ | `isAuthenticated` |
| Ver todas las calles y el detalle de una (con sus coches aparcados) | — | ✓ | ✓ | `routes/calle.routes.js` (`GET /`, `GET /:calleId`): `isAuthenticated` |
| Crear, editar (incluido `ocupadosExternos`) y borrar calles | — | — | ✓ | `routes/calle.routes.js` (`POST /`, `PATCH /:calleId`, `DELETE /:calleId`): `isAuthenticated`, `isAdmin` |
| Ver, añadir y quitar sus favoritos | — | ✓ | ✓ | `routes/calle.routes.js` (`/favoritos`): `isAuthenticated`; opera sobre el `_id` del token |
| Crear coches (con `owner` = usuario del token) | — | ✓ | ✓ | `routes/cars.routes.js` (`POST /`) |
| Listar, ver, editar y borrar coches propios | — | ✓ | ✓ | `routes/cars.routes.js`: filtro `owner: req.payload._id` o comparación `owner.toString() !== req.payload._id` (404 si es ajeno) |
| Ver, editar o borrar coches ajenos | — | — | — | Ídem: el admin tampoco tiene excepción |
| Aparcar o mover un coche propio | — | ✓ | ✓ | `routes/calle.routes.js` (`POST /:calleId/coches/:cocheId`): `Cars.findOneAndUpdate({ _id, owner })` |
| Aparcar un coche ajeno | — | — | — | Ídem (probado: "does not let an admin park another user's car", `tests/calle.test.mjs`) |
| Liberar un coche propio | — | ✓ | ✓ | `routes/calle.routes.js` (`DELETE /:calleId/coches/:cocheId`): `Cars.exists({ _id, owner })` |
| Liberar un coche ajeno o un id de coche que ya no existe | — | — | ✓ | Ídem: rama `req.payload.role !== "admin"` |

El rol se lee del token (`req.payload.role`), no de la base de datos: un `role` enviado en el cuerpo o la query se ignora (probado en `tests/calle.test.mjs`, "ignores a role sent in the query or body and rejects a token signed with another secret").

## Secretos

- `TOKEN_SECRET` y `MONGODB_URI` se leen de variables de entorno; los scripts `npm start` y `npm run dev` las cargan de `env/.env` (`package.json`), que está fuera de git (`.gitignore`: `.env`). Detalle en [config.md](../operations/config.md).
- En tests, `tests/setup.mjs` fija un `TOKEN_SECRET` de prueba propio.
- Quién puede leer los secretos fuera de local y cómo se rotan: TBD (owner: curroga). Rotar `TOKEN_SECRET` invalida todos los tokens emitidos.

> Inferred: la última frase se deduce de que la verificación usa el mismo secreto que la firma (`isAuthenticated`); no hay rotación implementada.

## Open questions

- ¿Cómo se da el rol `admin` a una persona? No hay endpoint para ello. (owner: curroga)
- ¿Dónde se guardará `TOKEN_SECRET` en producción y cada cuánto se rota? (owner: curroga)
- ¿Son aceptables 3 h de sesión sin revocación al cerrar sesión? (owner: curroga)
