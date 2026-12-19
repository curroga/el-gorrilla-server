---
title: El Gorrilla — documentación
owner: curroga
sources:
  - package.json
  - Readme.md
  - app.js
  - server.js
  - routes/index.routes.js
verified: 5b04d6c
status: current
---

# El Gorrilla — documentación

El Gorrilla ayuda a encontrar aparcamiento en calles concurridas: cada calle tiene un número de plazas, los usuarios aparcan en ella sus coches registrados y la app muestra cuántas plazas quedan libres (`Readme.md`, "Descripción del Proyecto"). Este repositorio es la API (Express 5 + MongoDB con Mongoose, `package.json`); el frontend es un repositorio aparte, [el-gorrilla-client](https://github.com/curroga/el-gorrilla-client), con su propia documentación en [`docs/`](https://github.com/curroga/el-gorrilla-client/blob/master/docs/README.md).

Aquí está la documentación de todo el sistema (contexto, contenedores, decisiones, seguridad) y la de la API. El contrato de los endpoints no se repite: está en [Readme.md, "Endpoints de la API"](../Readme.md#endpoints-de-la-api).

## Empieza aquí

- [Puesta en marcha en local](operations/local-setup.md): réplica de MongoDB con `docker compose up -d`, `env/.env` y `npm run dev` (escucha en `PORT`, 5005 por defecto, `server.js`).
- [Glosario](glossary.md): calle, plaza, `numOcupados`/`numLibres`, aparcar, mover, liberar, coche fantasma…
- [Contexto del sistema (C4 nivel 1)](architecture/c4-context.md) → [Contenedores (C4 nivel 2)](architecture/c4-containers.md)

## Funcionalidades

El código está organizado por capas (`models/`, `routes/`, `middlewares/`); las funcionalidades se agrupan por las palabras del dominio que comparten sus rutas y modelos.

| Funcionalidad | Qué hace |
|---|---|
| [auth](features/auth/README.md) | Registro, login con JWT y verificación del token; roles `user` y `admin` (`routes/auth.routes.js`, `middlewares/auth.middlewares.js`). |
| [calles](features/calles/README.md) | Alta, edición y borrado de calles (solo admin), ocupación calculada al leer, calles favoritas de cada usuario y [niveles de disponibilidad](features/calles/disponibilidad.md) calculados a partir de los eventos (`routes/calle.routes.js`, `models/Calles.model.js`, `services/disponibilidad.js`). |
| [coches](features/coches/README.md) | Coches de cada usuario: solo su dueño los ve, edita y borra; al borrar uno se saca de las calles (`routes/cars.routes.js`). |
| [aparcamiento](features/aparcamiento/README.md) | Aparcar, mover y liberar un coche en una calle en una transacción; avisos de los vecinos como eventos (`aparcado`, `hueco_libre`, `huecos_vistos`, `habia_sitio`, `no_habia_sitio`); limpieza de coches fantasma (`routes/calle.routes.js`, `models/Eventos.model.js`, `scripts/clean-phantom-cars.js`). |

## Decisiones

| ADR | Estado | Decisión |
|---|---|---|
| [0001](adr/0001-replica-set-y-transacciones.md) | accepted | MongoDB en réplica y transacciones para aparcar, mover y borrar coches. |
| [0002](adr/0002-ocupacion-calculada-al-leer.md) | accepted | La ocupación de la calle (`numOcupados`, `numLibres`) se calcula al leer, no se guarda. |
| [0003](adr/0003-jwt-en-localstorage-con-cabecera-bearer.md) | accepted | El JWT se guarda en `localStorage` del cliente y se envía como cabecera `Bearer`. |
| [0004](adr/0004-avisos-como-eventos.md) | accepted | Los avisos de los vecinos se guardan como eventos inmutables y aparcar ya no se bloquea por la cuenta de plazas (sin `409`). |

## Arquitectura

- [Despliegue](architecture/deployment.md): la API aún no está desplegada; el cliente se publica en Netlify. CI de ambos repositorios.
- [Requisitos no funcionales](architecture/nfr.md): lo que el código garantiza hoy y los objetivos pendientes de definir.

## Operación

- [Configuración](operations/config.md): variables de entorno (`MONGODB_URI`, `TOKEN_SECRET`, `PORT`, `ORIGIN`).
- [Catálogo de errores](operations/errors.md): código, causa y lo que ve el cliente.
- [Despliegue y vuelta atrás](operations/deploy-and-rollback.md): pendiente hasta que la API se despliegue.
- Runbooks: [coches fantasma ocupan plazas](operations/runbooks/coches-fantasma.md) · [la API no arranca por usuarios duplicados](operations/runbooks/usuarios-duplicados.md)

## Seguridad

- [Autenticación y autorización](security/auth.md): flujo del token y matriz de roles × permisos.
- [Clasificación de datos](security/data-classification.md): qué datos sensibles hay, dónde viven y quién los lee.
- [Modelo de amenazas (STRIDE)](security/threat-model.md)

## Mantenerla al día

Cada documento indica el código que describe (`sources`) y el commit en el que se comprobó por última vez (`verified`). Ejecuta `/skill:architecture-docs check` para ver qué ha cambiado desde entonces y `/skill:architecture-docs update` para ponerlo al día. La documentación cambia en el mismo PR que el código que describe.
