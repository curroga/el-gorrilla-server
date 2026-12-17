---
title: Puesta en marcha en local
owner: curroga
sources:
  - package.json
  - docker-compose.yml
  - server.js
  - db/uri.js
  - config/index.js
  - routes/index.routes.js
  - vitest.config.mjs
  - .github/workflows/ci.yml
verified: 5b04d6c
status: current
---

# Puesta en marcha en local

Objetivo: de un clon limpio a la app funcionando en menos de 15 minutos. Los pasos base están en [Readme.md, "Cómo Ejecutar"](../../Readme.md#cómo-ejecutar); aquí se completan con lo que falta para conectar el cliente.

## Requisitos

| Herramienta | Versión | Fuente |
|---|---|---|
| Node.js | 22 (la de CI); `npm run clean:phantom-cars` necesita 22.9 o superior | `.github/workflows/ci.yml` (`node-version: 22`); `Readme.md`, "Limpiar coches fantasma". `package.json` no fija `engines`. |
| Docker con Compose | TBD (owner: curroga) | `docker-compose.yml` |
| Cliente (opcional) | Node 24 | [`netlify.toml`](https://github.com/curroga/el-gorrilla-client/blob/master/netlify.toml) y CI del cliente |

## Pasos

```bash
# 1. Dependencias
npm install

# 2. MongoDB local como réplica de un nodo (rs0), solo en 127.0.0.1:27017
docker compose up -d
docker compose ps        # espera a que mongodb aparezca como "healthy"

# 3. Variables: crea env/.env con al menos TOKEN_SECRET (ver config.md).
#    MONGODB_URI, PORT y ORIGIN son opcionales en local.

# 4. API con recarga automática
npm run dev
```

Las variables y sus valores por defecto están en [config.md](config.md). La primera vez, el healthcheck de Docker inicia la réplica (`rs.initiate()` en `docker-compose.yml`).

Para usar el cliente ([el-gorrilla-client](https://github.com/curroga/el-gorrilla-client)), arráncalo con `npm run dev` en su repositorio (Vite en el puerto 3000, el origen que la API acepta por defecto) y antes resuelve la diferencia de puertos: el cliente llama por defecto a `http://localhost:5000/api` y la API escucha en `5005`, así que arranca el cliente con `VITE_SERVER_URL=http://localhost:5005/api` o pon `PORT=5000` en `env/.env` (detalle en [Problemas habituales](#problemas-habituales) y [config.md](config.md)).

## Comprobar que funciona

- La consola muestra `Connected to Mongo! Database name: "el-gorrilla-server"` (`db/index.js`) y `Server listening on http://localhost:5005` (`server.js`, o el `PORT` que hayas puesto).
- `curl http://localhost:5005/api` responde `"All good in here"` (`routes/index.routes.js`).
- `npm run test:run` pasa la suite; no necesita Docker ni `env/.env` porque levanta su propio MongoDB en memoria (`tests/setup.mjs`). La primera vez descarga el binario de MongoDB (`vitest.config.mjs`, comentario de `hookTimeout`).
- No hay usuarios de prueba: regístrate con `POST /api/auth/signup`. Para tener un admin, cambia `role` a `"admin"` en `mongosh` (no hay endpoint para ello; ver [auth.md](../security/auth.md)).

## Problemas habituales

| Síntoma | Solución |
|---|---|
| El cliente no llega a la API (error de red a `localhost:5000`) | **Hallazgo:** el cliente usa por defecto `http://localhost:5000/api` ([`src/services/config.service.js`](https://github.com/curroga/el-gorrilla-client/blob/master/src/services/config.service.js)) y la API escucha en `5005` (`server.js`). Pon `PORT=5000` en `env/.env` o `VITE_SERVER_URL=http://localhost:5005/api` en el cliente ([config.md](config.md)). |
| La API no arranca con ``RangeError: express-jwt: `secret` is a required option`` | Falta `TOKEN_SECRET` en `env/.env` ([config.md](config.md)). |
| `npm run dev` falla porque no encuentra `env/.env` | Crea el archivo: `start` y `dev` usan `--env-file`, que lo exige (`package.json`). |
| Error de CORS en el navegador | El cliente no se sirve desde `ORIGIN` (por defecto `http://localhost:3000`, `config/index.js`). |
| La API sale con código 1 y `No se puede crear el índice único: hay usuarios duplicados` | Base de datos antigua con usuarios repetidos: [runbook](runbooks/usuarios-duplicados.md). |
| Aparcar o borrar un coche devuelve 500 y la consola habla de transacciones o *replica set* | MongoDB no es una réplica. Usa el `docker-compose.yml` del repositorio o una URI de réplica ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)). |
| `docker compose ps` no llega a `healthy` | Revisa `docker compose logs mongodb`; el healthcheck reintenta 20 veces cada 5 s (`docker-compose.yml`). Si venías del volumen `mongo-data` antiguo con usuario `root`, los datos se conservan y la réplica arranca sin autenticación (`Readme.md`). |

> Inferred: el error exacto de Node cuando falta `env/.env` y el de MongoDB cuando no es una réplica no se han reproducido para este documento.

## Open questions

- ¿Qué versión mínima de Docker/Compose se soporta? (owner: curroga)
