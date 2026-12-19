---
title: Clasificación de datos
owner: curroga
sources:
  - models/**
  - routes/**
  - config/index.js
  - error-handling/index.js
  - docker-compose.yml
verified: 5b04d6c
status: current
---

# Clasificación de datos

Clases: público · interno · personal (PII) · restringido (credenciales). Las colecciones están en [Readme.md, "Modelos de Datos"](../../Readme.md#modelos-de-datos); los permisos, en [auth.md](auth.md).

| Dato | Clase | Dónde vive | Quién puede leerlo (vía API) | Cifrado en reposo / en tránsito | Retención |
|---|---|---|---|---|---|
| Contraseña | restringido | `users.password`, solo como hash bcrypt (`routes/auth.routes.js`, `POST /signup`) | Nadie: ninguna ruta devuelve usuarios | hash bcrypt / TBD | TBD (owner: curroga) |
| `TOKEN_SECRET` | restringido | Variable de entorno, cargada de `env/.env` (`package.json`) | Nadie | — / — | — |
| Token JWT (`authToken`) | restringido | `localStorage` del navegador ([ADR 0003](../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md)); no se guarda en el servidor | El propio usuario y cualquier script del origen del cliente | No / TBD | Hasta 3 h (`expiresIn`) o hasta cerrar sesión |
| `MONGODB_URI` (puede llevar credenciales) | restringido | Variable de entorno (`db/uri.js`) | Nadie | — / — | — |
| Email | personal | `users.email`; también dentro del payload del token (`routes/auth.routes.js`, `POST /login`) | El propio usuario (`GET /api/auth/verify`) | TBD / TBD | TBD (owner: curroga) |
| `username` | personal | `users.username`; payload del token | El propio usuario | TBD / TBD | TBD (owner: curroga) |
| Matrícula, modelo, color del coche | personal | `cars` | Dueño (`/api/car`). **Además, cualquier usuario autenticado**: `GET /api/calle` y `GET /api/calle/:calleId` devuelven los coches aparcados completos (`populate("coches")`, `routes/calle.routes.js`), con `matricula` y `owner` | TBD / TBD | TBD (owner: curroga) |
| Dónde está aparcado un coche | personal | `calles.coches` | Cualquier usuario autenticado (mismas rutas) | TBD / TBD | Hasta liberar o borrar el coche |
| Eventos (`eventos`: calle, tipo, usuario, fecha) | personal | `eventos` ([aparcamiento/data.md](../features/aparcamiento/data.md)); historial de dónde y cuándo aparca o avisa cada usuario | Nadie por ahora: `POST /api/calle/:calleId/eventos` devuelve el evento creado sin `usuario` y ninguna ruta los lista | TBD / TBD | TBD (owner: curroga) |
| `owner` del coche (id de usuario) | interno | `cars.owner` | Cualquier usuario autenticado, vía coches aparcados | TBD / TBD | — |
| Favoritos | personal | `users.favoritos` | El propio usuario (`GET /api/calle/favoritos`) | TBD / TBD | TBD (owner: curroga) |
| `role` | interno | `users.role`; payload del token | El propio usuario | TBD / TBD | — |
| Calles (`name`, `numAparcamientos`, `ocupadosExternos`, `positionMarker`) | interno | `calles` | Cualquier usuario autenticado | TBD / TBD | Hasta que un admin la borra |
| `parkVersion` | interno | `cars.parkVersion` | Nadie (`select: false`, `models/Cars.models.js`) | — | — |
| Logs de peticiones y errores | interno | Salida estándar: `morgan("dev")` (`config/index.js`) y `console.error("ERROR", req.method, req.path, err)` (`error-handling/index.js`) | Quien tenga acceso a la consola del servidor | — | TBD (owner: curroga) |

En local, MongoDB no tiene usuario ni contraseña y solo escucha en `127.0.0.1:27017` (`docker-compose.yml`).

> Inferred: el cifrado en tránsito y en reposo dependerá del hosting de la API y de la base de datos, que no existe todavía ([deployment.md](../architecture/deployment.md)); en local la API sirve HTTP sin TLS (`server.js` usa `app.listen`).

## Open questions

- ¿Deben los demás usuarios ver la matrícula y el `owner` de los coches aparcados en una calle, o solo la ocupación? (owner: curroga)
- ¿Cuánto tiempo se conservan los datos personales de una cuenta y cómo se borra una cuenta? No hay endpoint para borrar usuarios. (owner: curroga)
- ¿Qué cifrado en reposo y en tránsito tendrá producción? (owner: curroga)
