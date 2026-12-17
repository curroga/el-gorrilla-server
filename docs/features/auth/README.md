---
title: Autenticación — visión general
owner: curroga
sources:
  - routes/auth.routes.js
  - middlewares/auth.middlewares.js
  - models/User.model.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Autenticación

Registro de usuarios, inicio de sesión con [token JWT](../../glossary.md) y verificación del token. Los middlewares `isAuthenticated` e `isAdmin` protegen el resto de rutas de la API (calles, coches, aparcamiento).

Casos de uso:

- Registrarse con `username`, `email` y `password` (`routes/auth.routes.js:POST /signup`).
- Iniciar sesión con `username` y `password` y recibir un `authToken` (`routes/auth.routes.js:POST /login`).
- Comprobar que el token sigue siendo válido y obtener su payload (`routes/auth.routes.js:GET /verify`).
- Restringir rutas a usuarios autenticados o a administradores (`middlewares/auth.middlewares.js:isAuthenticated`, `isAdmin`).

Usuarios: cualquier visitante (registro e inicio de sesión) y el cliente web, que guarda el token y lo envía en cada petición.

Dónde guarda el cliente el token se decide en el [ADR 0003](../../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md); el servidor no lo condiciona, solo lee la cabecera `Authorization: Bearer <token>` (`middlewares/auth.middlewares.js:isAuthenticated`, `getToken`).

Los endpoints y sus códigos de respuesta están en [Endpoints de la API](../../../Readme.md#endpoints-de-la-api); aquí no se repiten.

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    client["Cliente web (externo)"]
    subgraph api["Contenedor API (Express)"]
        router["auth.routes.js<br/>signup / login / verify"]
        isAuth["isAuthenticated<br/>(express-jwt, HS256)"]
        isAdmin["isAdmin"]
        errh["error-handling/index.js"]
        user["User model (Mongoose)"]
        bcrypt["bcryptjs"]
        jwt["jsonwebtoken"]
        other["calle.routes.js / cars.routes.js"]
    end
    db[("MongoDB: colección users")]
    client -->|"HTTP JSON"| router
    client -->|"Authorization: Bearer"| isAuth
    router --> user --> db
    router --> bcrypt
    router -->|"firma el token"| jwt
    router -->|"GET /verify"| isAuth
    isAuth -->|"req.payload"| other
    isAuth -->|"UnauthorizedError"| errh
    other --> isAdmin
```

| Componente | Responsabilidad | Código |
|---|---|---|
| Rutas de autenticación | Validan la entrada, crean el usuario con contraseña cifrada, emiten el token y devuelven el payload | `routes/auth.routes.js` |
| `isAuthenticated` | Extrae el token de `Authorization: Bearer`, lo verifica con `TOKEN_SECRET` y algoritmo `HS256` y deja el payload en `req.payload` | `middlewares/auth.middlewares.js:isAuthenticated` |
| `isAdmin` | Responde `403 {"errorMessage":"No eres Admin"}` si `req.payload.role !== "admin"` | `middlewares/auth.middlewares.js:isAdmin` |
| Manejador de errores | Convierte `UnauthorizedError` en `401 {"errorMessage":"Token no valido o no hay token"}` | `error-handling/index.js` |
| Modelo `User` | Esquema e índices únicos de `username` y `email` | `models/User.model.js` |
| Preparación de la base de datos | Crea los índices (`User.init()`) antes de que el servidor escuche | `db/index.js:ready`, `server.js` |

## Reglas que fija el código

- El registro siempre crea usuarios con `role: "user"`: el `role` que envía el cliente se ignora (`routes/auth.routes.js:POST /signup`, test `tests/auth.test.mjs` "ignores a role sent by the client"). No hay ningún endpoint que cree administradores.
- Contraseña: mínimo 8 caracteres, al menos una minúscula, una mayúscula y un dígito (`passwordRegex` en `routes/auth.routes.js:POST /signup`). Se guarda el hash de bcrypt con `genSalt(12)`.
- Solo se aceptan textos en `username`, `email` y `password`: un objeto (p. ej. `{"$gt": ""}`) responde `400 "Formato de datos no válido"` para que no llegue a la consulta como filtro (signup y login).
- El login devuelve el mismo `401 "Credenciales no validas"` para usuario inexistente y contraseña incorrecta.
- El token se firma con `HS256`, caduca a las `3h` (`expiresIn: "3h"`) y su payload es `_id`, `username`, `email`, `role` (`routes/auth.routes.js:POST /login`). `jsonwebtoken` añade `iat` y `exp`.
- `isAdmin` decide con el `role` **del token**, no con el de la base de datos. Un `role` enviado en la query o el body no cuenta (test `tests/calle.test.mjs` "ignores a role sent in the query or body and rejects a token signed with another secret").

## Depende de / lo usan

- Usa: MongoDB (colección `users`), `bcryptjs`, `jsonwebtoken`, `express-jwt`, la variable de entorno `TOKEN_SECRET` (ver [configuración](../../operations/config.md)).
- Lo usan: [calles](../calles/README.md), [coches](../coches/README.md) y [aparcamiento](../aparcamiento/README.md) a través de `isAuthenticated` / `isAdmin` y `req.payload._id`.
- Visión de seguridad del sistema: [security/auth.md](../../security/auth.md).

## Documentos de esta funcionalidad

- [Modelo de datos](data.md): entidad `User`.
- [Flujos](flows.md): registro, inicio de sesión y petición protegida.
- No hay `states.md`: `User` no tiene campo de estado ni ciclo de vida (solo `role`, fijado al registrarse y sin endpoint que lo cambie).

## Hallazgos

- `F-AUTH-1`: un cambio de `role` en la base de datos (que hoy solo puede hacerse a mano) no se aplica hasta que el usuario obtiene un token nuevo, porque `isAdmin` lee `req.payload.role`. Un token de admin sigue siendo admin hasta que caduca (`3h`).
- `F-AUTH-2`: la expresión de email `/^[\w-\.]+@([\w-]+\.)+[\w-]{2,4}$/` limita el último dominio a 2–4 caracteres, así que rechaza direcciones válidas como `@ejemplo.online` (`routes/auth.routes.js:POST /signup`).
- `F-AUTH-3`: `username` se guarda con `trim` (`models/User.model.js`), pero el login busca el texto tal cual llega (`User.findOne({ username })`): un `username` con espacios en los extremos no inicia sesión.
- `F-AUTH-4`: un token válido de un usuario ya borrado sigue pasando `isAuthenticated`; en `GET /api/calle/favoritos` provoca un `500` (test fijado `tests/calle.test.mjs` "GET favoritos with a valid token for a deleted user answers the generic 500").

## Open questions

- ¿Cómo se crean los administradores? No hay endpoint; ¿es un cambio manual en MongoDB? (owner: curroga)
- ¿Es intencionada la caducidad de `3h` sin token de refresco? (owner: curroga)
- ¿Se debe revocar el acceso al cambiar el `role` o borrar un usuario antes de que caduque el token? Política: TBD (owner: curroga)

## Ver también

[Datos](data.md) · [Flujos](flows.md) · [Glosario](../../glossary.md) · [ADR 0003](../../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md) · [Errores](../../operations/errors.md)
