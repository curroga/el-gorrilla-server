---
title: Contenedores (C4 nivel 2)
owner: curroga
sources:
  - app.js
  - server.js
  - config/index.js
  - db/**
  - routes/**
  - docker-compose.yml
  - scripts/clean-phantom-cars.js
  - package.json
verified: 5b04d6c
status: current
---

# Contenedores

Cada unidad desplegable y almacén de datos, y cómo se comunican.

```mermaid
flowchart LR
    user(["Usuario / Admin"])
    op(["Operador"])
    subgraph system["El Gorrilla"]
        spa["SPA web<br/><i>React 18, Vite, Leaflet</i><br/>repo el-gorrilla-client"]
        api["API REST<br/><i>Node.js, Express 5, Mongoose 8</i><br/>este repo"]
        db[("MongoDB<br/><i>replica set</i>")]
        script["Script de mantenimiento<br/><i>scripts/clean-phantom-cars.js</i>"]
    end
    user --> spa
    spa -->|"JSON/HTTP, /api, Authorization: Bearer"| api
    api -->|"Mongoose, transacciones"| db
    op -->|"npm run clean:phantom-cars"| script
    script -->|"driver de MongoDB"| db
```

| Contenedor | Tecnología | Responsabilidad | Código | Desplegado como |
|---|---|---|---|---|
| SPA web | React 18, React Router 6, axios, Leaflet/react-leaflet, Vite 7 | Interfaz: login y registro, mapa y lista de calles, coches, favoritos, formularios de admin. Guarda el token en `localStorage` y lo envía en cada petición ([ADR 0003](../adr/0003-jwt-en-localstorage-con-cabecera-bearer.md)). | [el-gorrilla-client](https://github.com/curroga/el-gorrilla-client) (`src/services/config.service.js`) | Sitio estático en Netlify (`netlify.toml` del cliente); ver [deployment.md](deployment.md) |
| API REST | Node.js, Express 5 (`express@^5.1.0`), Mongoose 8, express-jwt, jsonwebtoken, bcryptjs | Autenticación, calles, coches, aparcamiento y favoritos bajo `/api` (`app.js`, `routes/index.routes.js`). Solo escucha cuando la base de datos está conectada y con índices (`server.js`, `db/index.js`). | `app.js`, `server.js`, `config/`, `routes/`, `models/`, `middlewares/`, `error-handling/` | Proceso Node (`npm start`). Sin despliegue todavía: solo local ([deployment.md](deployment.md)) |
| MongoDB | MongoDB como *replica set* (en local, `mongo:latest` con `--replSet rs0`) | Guarda `users`, `calles` y `cars`. Tiene que ser una réplica porque aparcar, mover y borrar coches usan transacciones ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)). | `db/uri.js`, `db/index.js`, `docker-compose.yml` | Local: contenedor Docker `mongodb` en `127.0.0.1:27017`. Otros entornos: TBD (owner: curroga) |
| Script de mantenimiento | Node.js, Mongoose y driver de MongoDB | Detecta y quita [coches fantasma](../glossary.md) de las calles. | `scripts/clean-phantom-cars.js` | Lo ejecuta una persona a mano ([runbook](../operations/runbooks/coches-fantasma.md)) |

El contrato HTTP entre la SPA y la API está en [Readme.md, "Endpoints de la API"](../../Readme.md#endpoints-de-la-api); el modelo de datos, en [Readme.md, "Modelos de Datos"](../../Readme.md#modelos-de-datos) y en cada funcionalidad ([auth](../features/auth/README.md), [calles](../features/calles/README.md), [coches](../features/coches/README.md), [aparcamiento](../features/aparcamiento/README.md)).

## Dentro de la API

Orden en que una petición atraviesa la API (`app.js`):

1. `config/index.js`: `trust proxy`, CORS con un único origen (`ORIGIN`), registro con `morgan("dev")`, `express.json`, `express.urlencoded`, `cookieParser`.
2. `routes/index.routes.js`: monta `/api/auth`, `/api/calle` y `/api/car`; cada ruta protegida aplica `isAuthenticated` y, si procede, `isAdmin` (`middlewares/auth.middlewares.js`).
3. `error-handling/index.js`: 404 para rutas inexistentes y manejador central de errores ([errors.md](../operations/errors.md)).

## Open questions

- ¿Dónde se alojará MongoDB fuera de local (Atlas u otro)? `Readme.md` solo dice que Atlas ya es una réplica. (owner: curroga)
