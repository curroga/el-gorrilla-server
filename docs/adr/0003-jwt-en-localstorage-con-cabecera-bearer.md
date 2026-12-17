---
title: 0003 — JWT guardado en localStorage del cliente y enviado como cabecera Bearer
owner: curroga
sources:
  - routes/auth.routes.js
  - middlewares/auth.middlewares.js
  - config/index.js
verified: 5b04d6c
status: current
---

# 0003. JWT guardado en localStorage del cliente y enviado como cabecera Bearer

- **Status:** accepted
- **Date:** 2022-11-10 (servidor: commit `34f4e52` "Rutas de registrar, validar y verificar(con token) done"; cliente: commit `065bc3c` "Autenticador, sistema de token, autorizacion de FE done")
- **Deciders:** curroga
- **Affects:** [auth](../features/auth/README.md) y todas las rutas protegidas ([calles](../features/calles/README.md), [coches](../features/coches/README.md), [aparcamiento](../features/aparcamiento/README.md)); contenedores SPA y API

## Context

- La API es REST y sin estado: no guarda sesiones (`package.json` no incluye ningún almacén de sesiones).
- El cliente es una SPA alojada aparte de la API ([deployment.md](../architecture/deployment.md)), que llama a la API con axios ([`src/services/config.service.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/services/config.service.js)).

## Decision

- **Servidor:** `POST /api/auth/login` firma un JWT HS256 con `TOKEN_SECRET`, `expiresIn: "3h"` y payload `{ _id, username, email, role }`, y lo devuelve en el cuerpo como `{ authToken }` (`routes/auth.routes.js`). Las rutas protegidas solo leen el token de la cabecera `Authorization: Bearer <token>` (`middlewares/auth.middlewares.js:isAuthenticated`, `getToken`); no se usan cookies.
- **Cliente:** guarda el token con `localStorage.setItem("authToken", ...)` tras el login ([`src/components/Login.jsx`](https://github.com/curroga/el-gorrilla-client/blob/master/src/components/Login.jsx)), lo añade a cada petición en un interceptor de axios ([`src/services/config.service.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/services/config.service.js)), lo valida al arrancar con `GET /api/auth/verify` ([`src/context/auth.context.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/context/auth.context.js)) y lo borra al cerrar sesión ([`src/components/Navbar.jsx`](https://github.com/curroga/el-gorrilla-client/blob/master/src/components/Navbar.jsx)).

## Alternatives considered

No registradas.

## Consequences

- **Good:** la sesión sobrevive a recargar la página; la API no guarda estado de sesión; al no usar cookies, las peticiones entre sitios no llevan credenciales automáticamente.
- **Bad:** cualquier script que se ejecute en el origen del cliente puede leer el token de `localStorage` ([threat-model.md](../security/threat-model.md)). No hay revocación: cerrar sesión solo borra la copia del navegador y el token sigue siendo válido hasta que caduca (3 h). El rol viaja dentro del token, así que un cambio de rol no se aplica hasta el siguiente login. El email del usuario viaja en el payload, legible por quien tenga el token.
- **Follow-ups:** ninguno registrado.
