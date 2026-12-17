---
title: Modelo de amenazas (STRIDE)
owner: curroga
sources:
  - config/index.js
  - middlewares/auth.middlewares.js
  - routes/**
  - error-handling/index.js
  - db/**
  - docker-compose.yml
  - server.js
verified: 5b04d6c
status: current
---

# Modelo de amenazas

Fronteras de confianza (de [c4-containers.md](../architecture/c4-containers.md)) y, para cada una, STRIDE. La API no está desplegada ([deployment.md](../architecture/deployment.md)): las amenazas de red de producción (TLS, proxy) quedan abiertas.

```mermaid
flowchart LR
    browser["Navegador<br/>SPA + localStorage"]
    api["API Express"]
    db[("MongoDB")]
    op(["Operador"])
    browser -->|"F1: Internet, Bearer JWT"| api
    api -->|"F2: MONGODB_URI"| db
    op -->|"F3: scripts y mongosh"| db
```

| Frontera | Amenaza (STRIDE) | Ejemplo | Mitigación en el código | Hueco / acción |
|---|---|---|---|---|
| F1 Navegador → API | Spoofing | Robo del token de `localStorage` por un script inyectado (XSS) en el origen del cliente y reutilización | Token con caducidad de 3 h (`routes/auth.routes.js`); firma HS256 verificada (`isAuthenticated`) | El token es legible por JavaScript ([ADR 0003](../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md)); no hay revocación al cerrar sesión |
| F1 | Spoofing | Fuerza bruta de contraseñas contra `POST /api/auth/login` | Mismo mensaje para usuario inexistente y contraseña errónea; bcrypt con coste 12 | Sin límite de peticiones ni bloqueo (`config/index.js` no lo configura). TBD (owner: curroga) |
| F1 | Spoofing | Token forjado con otro secreto o `alg` distinto | `algorithms: ["HS256"]`; probado con un token firmado con otro secreto (`tests/calle.test.mjs`) | Si falta `TOKEN_SECRET`, `express-jwt` lanza `RangeError` al cargar el middleware y la API no arranca ([config.md](../operations/config.md)) |
| F1 | Tampering | Inyección de operadores de MongoDB en login o registro (`{"$gt": ""}`) | Comprobación `typeof ... !== "string"` (`routes/auth.routes.js`) | Las demás rutas filtran por ids de la URL y del token; los campos del cuerpo pasan por el esquema de Mongoose, que rechaza un tipo equivocado con 400 ([errors.md](../operations/errors.md)) |
| F1 | Tampering | Enviar `role: "admin"` al registrarse o en la petición | El registro ignora `role`; el rol solo se lee del token (`req.payload.role`) | — |
| F1 | Tampering | Enviar `numOcupados`/`numLibres` o el `owner` de un coche | Se ignoran: se calculan o se toman del token (`routes/calle.routes.js`, `routes/cars.routes.js`) | — |
| F1 | Tampering | Añadir a favoritos un id de calle que no existe | El id debe tener formato válido (400) | **Hallazgo:** `POST /api/calle/favoritos/:calleId` no comprueba que la calle exista (`routes/calle.routes.js`, solo `User.findByIdAndUpdate ... $addToSet`). Al listar se filtra (`Calles.find({ _id: { $in } })`), así que solo deja ids huérfanos en `users.favoritos` |
| F1 | Repudiation | Un admin borra una calle o libera un coche ajeno y no queda rastro de quién | Solo `morgan("dev")` registra método, ruta y estado (`config/index.js`) | Sin registro de auditoría con el usuario. TBD (owner: curroga) |
| F1 | Information disclosure | Un usuario ve la matrícula y el `owner` de los coches de otros | — | **Hallazgo:** `GET /api/calle` y `GET /api/calle/:calleId` hacen `populate("coches")` completo (`routes/calle.routes.js`). Ver [data-classification.md](data-classification.md) |
| F1 | Information disclosure | Mensajes de error internos en la respuesta | El manejador central responde mensajes genéricos y nunca el texto de Mongoose (`error-handling/index.js`, `models/messages.js`) | El error completo se escribe en consola (`console.error`) |
| F1 | Information disclosure | El email viaja en el payload del token, que no está cifrado (solo firmado) | — | Aceptado en [ADR 0003](../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md) |
| F1 | Information disclosure | Otro sitio web lee respuestas de la API desde el navegador | CORS con un único origen: `ORIGIN` o `http://localhost:3000` (`config/index.js`) | CORS no protege de clientes que no son navegadores; con el token, cualquiera puede llamar a la API |
| F1 | Denial of service | Muchas peticiones a `GET /api/calle`, que devuelve todas las calles con todos sus coches | — | Sin paginación ni límite de peticiones ([nfr.md](../architecture/nfr.md)) |
| F1 | Elevation of privilege | Un usuario gestiona calles o toca coches ajenos | `isAdmin` en `POST`/`PATCH`/`DELETE` de calles; filtro por `owner` en coches y aparcamiento ([auth.md](auth.md)) | Un cambio de rol no surte efecto hasta que caduca el token |
| F2 API → MongoDB | Spoofing / Tampering | Acceso a la base de datos sin credenciales | En local solo escucha en `127.0.0.1` (`docker-compose.yml`) | La réplica local no tiene autenticación; producción: TBD (owner: curroga) |
| F2 | Tampering | Escrituras a medias al aparcar, mover o borrar un coche | Transacciones ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)) | Liberar y borrar una calle son escrituras sueltas; borrar una calle deja su id en `favoritos` |
| F2 | Denial of service | Base de datos con usuarios duplicados impide crear el índice único | El servidor no arranca y explica la causa (`db/index.js`, `server.js`) | [Runbook](../operations/runbooks/usuarios-duplicados.md) |
| F3 Operador → MongoDB | Tampering | El script de limpieza quita datos válidos | Por defecto solo simula; `--apply` para escribir; idempotente (`scripts/clean-phantom-cars.js`) | [Runbook](../operations/runbooks/coches-fantasma.md) |

S Spoofing · T Tampering · R Repudiation · I Information disclosure · D Denial of service · E Elevation of privilege.

## Open questions

- ¿Se moverá el token a una cookie `HttpOnly` o se acepta el riesgo de `localStorage`? (owner: curroga)
- ¿Hace falta auditar las acciones de admin? (owner: curroga)
- ¿Qué protección de red (TLS, proxy, autenticación de MongoDB) tendrá producción? (owner: curroga)
