---
title: Despliegue y vuelta atrás
owner: curroga
sources:
  - .github/workflows/**
  - package.json
  - server.js
  - db/index.js
verified: 5b04d6c
status: current
---

# Despliegue y vuelta atrás

**La API no está desplegada.** No hay procedimiento de despliegue ni de vuelta atrás para el servidor: el único workflow (`.github/workflows/ci.yml`) ejecuta los tests y no despliega. Entornos y CI: [deployment.md](../architecture/deployment.md).

## Desplegar

1. API: TBD (owner: curroga).
2. Cliente: Netlify construye con `npm run build` y publica `build` ([`netlify.toml`](https://github.com/curroga/el-gorrilla-client/blob/master/netlify.toml)); el procedimiento lo documenta el repositorio del cliente.

Lo que cualquier despliegue de la API necesitará, según el código:

- Una réplica de MongoDB en `MONGODB_URI` ([ADR 0001](../adr/0001-replica-set-y-transacciones.md)).
- `TOKEN_SECRET` y `ORIGIN` con la URL del cliente ([config.md](config.md)).
- Arrancar con `npm start` (`package.json`), que carga `env/.env`; en un hosting que inyecte las variables de otra forma, el comando de arranque es TBD (owner: curroga).

## Verificar

- El proceso solo escucha cuando la base de datos está conectada y con índices; si no, sale con código 1 (`server.js`, `db/index.js`). Un proceso vivo que responde implica base de datos lista.
- `GET /api` responde `"All good in here"` (`routes/index.routes.js`). No hay endpoint de salud que compruebe MongoDB.
- Paneles, alertas y pruebas de humo: TBD (owner: curroga).

## Volver atrás

1. API: TBD (owner: curroga).
2. Base de datos: no hay migraciones en el repositorio. Los cambios de esquema conocidos se hicieron compatibles con los datos antiguos sin migrarlos (calles con `numOcupados` guardado, [ADR 0002](../adr/0002-ocupacion-calculada-al-leer.md)); el índice único de `username` exige limpiar duplicados antes de arrancar ([runbook](runbooks/usuarios-duplicados.md)).

## Open questions

- ¿Dónde se desplegará la API y con qué herramienta? (owner: curroga)
- ¿Cómo se volverá a la versión anterior (redeploy de un commit, imagen anterior)? (owner: curroga)
- ¿Hace falta un endpoint de salud que compruebe MongoDB? (owner: curroga)
