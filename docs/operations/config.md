---
title: Configuración
owner: curroga
sources:
  - package.json
  - server.js
  - db/uri.js
  - config/index.js
  - middlewares/auth.middlewares.js
  - routes/auth.routes.js
  - tests/setup.mjs
verified: 5b04d6c
status: current
---

# Configuración

La API se configura solo con variables de entorno; no hay *feature flags*. Los scripts de `package.json` las cargan del archivo `env/.env` con la opción `--env-file` de Node:

| Script | Carga | Si falta `env/.env` |
|---|---|---|
| `npm start` | `node --env-file=env/.env server.js` | Obligatorio (`--env-file`) |
| `npm run dev` | `node --watch --env-file=env/.env server.js` | Obligatorio (`--env-file`) |
| `npm run clean:phantom-cars` | `node --env-file-if-exists=env/.env scripts/clean-phantom-cars.js` | Opcional: usa los valores por defecto |
| `npm test`, `npm run test:run` | Ninguno: `tests/setup.mjs` fija `MONGODB_URI` (MongoDB en memoria) y `TOKEN_SECRET` | — |

`env/.env` no está en git (`.gitignore` excluye `.env`) y el repositorio no incluye un `.env.example`.

## Variables

| Variable | Por defecto | Efecto | Necesaria en | ¿Secreta? | Se lee en |
|---|---|---|---|---|---|
| `TOKEN_SECRET` | — (ninguno) | Secreto HS256 con que se firman y verifican los JWT. **Sin ella la API no arranca**: `express-jwt` lanza ``RangeError: express-jwt: `secret` is a required option`` al cargar `middlewares/auth.middlewares.js`. Cambiarla invalida todos los tokens emitidos. | Todos los entornos | Sí | `middlewares/auth.middlewares.js:isAuthenticated`, `routes/auth.routes.js` (`POST /login`) |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/el-gorrilla-server?directConnection=true` (la réplica local de `docker-compose.yml`) | Base de datos. Tiene que ser una réplica (*replica set*) porque la API usa transacciones ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)). | Fuera de local | Sí, si incluye usuario y contraseña | `db/uri.js` (lo usan `db/index.js` y `scripts/clean-phantom-cars.js`) |
| `PORT` | `5005` | Puerto HTTP de la API. | Opcional | No | `server.js` |
| `ORIGIN` | `http://localhost:3000` | Único origen aceptado por CORS (la URL del cliente). Coincide con el puerto de Vite del cliente (`server.port: 3000` en [`vite.config.js`](https://github.com/curroga/el-gorrilla-client/blob/master/vite.config.js)). | Fuera de local | No | `config/index.js` (`FRONTEND_URL`) |

Configuración fija en código (no se cambia por entorno): `app.set("trust proxy", 1)` y `morgan("dev")` (`config/index.js`); caducidad del token `3h` (`routes/auth.routes.js`).

## Hallazgo: el puerto por defecto del cliente no coincide

El cliente llama por defecto a `http://localhost:5000/api` (`VITE_SERVER_URL || "http://localhost:5000/api"` en [`src/services/config.service.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/services/config.service.js)), pero la API escucha por defecto en el puerto `5005` (`server.js`). Con los valores por defecto de los dos repositorios el cliente no llega a la API. Mientras no se unifique, hay que fijar uno de los dos:

- en el servidor, `PORT=5000` en `env/.env`; o
- en el cliente, `VITE_SERVER_URL=http://localhost:5005/api`.

Quién cambia cada variable en cada entorno: TBD (owner: curroga); solo existe el entorno local ([deployment.md](../architecture/deployment.md)).

## Open questions

- ~~¿Qué puerto por defecto debe quedar, 5000 o 5005?~~ Decidido: se queda **5000**, el del cliente. Falta cambiar el `PORT` por defecto de `server.js` ([#21](https://github.com/curroga/el-gorrilla-server/issues/21)).
- ¿Se añade un `env/.env.example` con las variables (sin valores secretos)? (owner: curroga)
- ¿Dónde se guardarán `TOKEN_SECRET` y `MONGODB_URI` en producción? (owner: curroga)
