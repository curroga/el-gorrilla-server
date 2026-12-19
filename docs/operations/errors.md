---
title: Catálogo de errores
owner: curroga
sources:
  - error-handling/index.js
  - models/messages.js
  - models/**
  - routes/**
  - middlewares/auth.middlewares.js
  - db/index.js
  - server.js
verified: 5b04d6c
status: current
---

# Catálogo de errores

La API no usa códigos de error propios: cada error se identifica por su estado HTTP y su mensaje. Hay tres formas de cuerpo:

- `{ "errorMessage": "..." }`: la mayoría de errores de negocio, autenticación y validación.
- `{ "message": "..." }`: ruta inexistente (404) y error interno (500).
- Un texto JSON suelto (`"Calle no encontrada"`, `"Coche no encontrado"`): los 404 de recursos que no existen en `routes/calle.routes.js` y `routes/cars.routes.js`.

**Hallazgo:** los 404 de recurso no existente responden un texto suelto, mientras que el 404 de id mal formado responde `{ errorMessage: "Recurso no encontrado" }`; el cliente tiene que contemplar los dos formatos.

Los mensajes de validación de calles y coches (400) están en [Readme.md, "Datos no válidos (400)"](../../Readme.md#datos-no-válidos-400) y no se repiten aquí.

## Manejador central (`error-handling/index.js`)

| Estado | Cuerpo | Causa | Reintentable | Se produce en |
|---|---|---|---|---|
| 404 | `{ message: "This route does not exist" }` | Ruta inexistente | No | Primer middleware de `error-handling/index.js` |
| 401 | `{ errorMessage: "Token no valido o no hay token" }` | `UnauthorizedError` de `express-jwt`: sin cabecera, esquema distinto de `Bearer`, token caducado (3 h) o firmado con otro secreto | Sí, tras volver a iniciar sesión | `middlewares/auth.middlewares.js:isAuthenticated` |
| 404 | `{ errorMessage: "Recurso no encontrado" }` | `CastError` sobre `_id`: id con formato inválido en la URL (p. ej. `GET /api/calle/not-an-id`, aparcar con `cocheId` mal formado) | No | Consultas por `_id` de `routes/calle.routes.js` y `routes/cars.routes.js` |
| 400 | `{ errorMessage: "<mensajes del modelo unidos por '. '>" }` | `ValidationError` de Mongoose al crear o editar una calle o un coche | No, sin corregir los datos | `Calles.create`, `Cars.create`, `findByIdAndUpdate(..., { runValidators: true })` |
| 400 | `{ errorMessage: "Formato de datos no válido" }` o el mensaje propio del campo (`NUM_APARCAMIENTOS_MSG`, `VALOR_EVENTO_MSG`) | `CastError` fuera de `_id`: valor de tipo equivocado al editar, o id mal formado en `favoritos` | No | `castMessage` en `error-handling/index.js`, `models/messages.js:CUSTOM_CAST_MESSAGES` |
| 500 | `{ message: "Internal server error. Check the server console" }` | Cualquier otro error, incluidos los de los handlers `async` (Express 5 los reenvía) y fallos de MongoDB. El error completo se escribe con `console.error("ERROR", ...)`. | Depende de la causa | Último caso de `error-handling/index.js`; p. ej. `GET /api/calle/favoritos` con el token de un usuario borrado (`tests/calle.test.mjs`) |

## Errores de las rutas

| Estado | Cuerpo | Causa | Reintentable | Se produce en |
|---|---|---|---|---|
| 400 | `{ errorMessage: "Debe llenar todos los campos" }` | Falta `username`, `email` o `password` (registro) o `username`/`password` (login) | No | `routes/auth.routes.js` (`POST /signup`, `POST /login`) |
| 400 | `{ errorMessage: "Formato de datos no válido" }` | Algún campo del registro o login no es texto | No | `routes/auth.routes.js` |
| 400 | `{ errorMessage: "La contraseña debe de tener mínimo 8 caracteres, una mayúscula y un número" }` | Contraseña débil (`passwordRegex`) | No | `routes/auth.routes.js` (`POST /signup`) |
| 400 | `{ errorMessage: "Debe escribir el email correctamente" }` | Email con formato inválido (`emailRegex`) | No | `routes/auth.routes.js` (`POST /signup`) |
| 409 | `{ errorMessage: "El nombre de usuario o el email ya están en uso." }` | `username` o `email` ya registrados, también si llegan dos registros a la vez (error `11000`) | No | `routes/auth.routes.js` (`POST /signup`) |
| 401 | `{ errorMessage: "Credenciales no validas" }` | Usuario inexistente o contraseña incorrecta (mismo mensaje) | Sí, con otras credenciales | `routes/auth.routes.js` (`POST /login`) |
| 403 | `{ errorMessage: "No eres Admin" }` | Ruta de admin con `role` distinto de `admin` en el token | No | `middlewares/auth.middlewares.js:isAdmin` |
| 404 | `"Calle no encontrada"` | La calle no existe (detalle, editar, borrar, aparcar, liberar, avisos) | No | `routes/calle.routes.js` |
| 400 | `{ errorMessage: "ocupadosExternos debe ser un número entero mayor o igual que 0" }` | `ocupadosExternos` no es un entero mayor o igual que 0 (número o texto de dígitos) | No | `routes/calle.routes.js` (`PATCH /:calleId`) |
| 400 | `{ errorMessage: "El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio" }` | Aviso con otro `tipo`, incluidos `aparcado` y `hueco_libre`, que solo escriben aparcar y liberar | No | `routes/calle.routes.js` (`POST /:calleId/eventos`) |
| 400 | `{ errorMessage: "Indica cuántos huecos viste: ninguno, pocos o varios" }`, `"El valor debe ser ninguno, pocos o varios"` o `"Solo los eventos huecos_vistos llevan valor"` | `valor` que falta, no es válido o sobra (`ValidationError` del modelo `Eventos`) | No | `routes/calle.routes.js` (`POST /:calleId/eventos`), `models/Eventos.model.js` |
| 429 | `{ errorMessage: "Ya has avisado hace poco en esta calle" }` | El mismo usuario envió el mismo `tipo` en la misma calle en los últimos 10 min; no se guarda nada (S14) | Sí, pasados 10 min o con otro tipo | `routes/calle.routes.js` (`POST /:calleId/eventos`, `ESPERA_AVISO_REPETIDO_MIN`), `models/messages.js` (`AVISO_REPETIDO_MSG`) |
| 404 | `"Coche no encontrado"` | El coche no existe o no es del usuario (aparcar, liberar sin ser admin, ver, editar, borrar); al liberar, también un `cocheId` mal formado (también para el admin) | No | `routes/calle.routes.js`, `routes/cars.routes.js` |

Las respuestas de éxito y el resto del contrato están en [Readme.md, "Endpoints de la API"](../../Readme.md#endpoints-de-la-api).

## Errores de arranque

| Señal | Causa | Qué hacer | Se produce en |
|---|---|---|---|
| Sale con código 1 y `No se puede crear el índice único: hay usuarios duplicados (mismo username o email)...` | Base de datos con usuarios repetidos | [Runbook](runbooks/usuarios-duplicados.md) | `db/index.js` (error `11000`), `server.js` |
| Sale con código 1 tras `Error connecting to mongo:` | No se puede conectar a `MONGODB_URI` o crear los índices | Comprobar MongoDB ([local-setup.md](local-setup.md)) | `db/index.js`, `server.js` |
| ``RangeError: express-jwt: `secret` is a required option`` | Falta `TOKEN_SECRET` | [config.md](config.md) | `middlewares/auth.middlewares.js` |

## Open questions

- ¿Se unifica el formato de los 404 (`"Calle no encontrada"` frente a `{ errorMessage }`)? (owner: curroga)
