---
title: Contexto del sistema (C4 nivel 1)
owner: curroga
sources:
  - Readme.md
  - routes/**
  - middlewares/auth.middlewares.js
  - config/index.js
verified: 5b04d6c
status: current
---

# Contexto del sistema

El Gorrilla ayuda a los usuarios a encontrar plazas de aparcamiento en zonas concurridas de una ciudad (`Readme.md`, "Descripción del Proyecto"). Cada usuario registra sus coches y los aparca o libera en [calles](../glossary.md) con un número fijo de plazas; la app muestra cuántas quedan libres. Un admin da de alta las calles y ajusta las plazas ocupadas por coches que no usan la app. El sistema son dos repositorios: este servidor (API) y el cliente web [el-gorrilla-client](https://github.com/curroga/el-gorrilla-client).

```mermaid
flowchart LR
    user(["Usuario<br/>Registra coches, aparca, marca favoritos"])
    admin(["Admin<br/>Gestiona calles y libera coches"])
    system["<b>El Gorrilla</b><br/>Cliente web + API de plazas de aparcamiento"]
    osm["Servidores de teselas de OpenStreetMap<br/>(externo)"]
    user -->|"Navegador, HTTPS"| system
    admin -->|"Navegador, HTTPS"| system
    system -->|"Teselas del mapa, desde el navegador"| osm
```

| Actor o sistema | Rol | Integración | Owner |
|---|---|---|---|
| Usuario | Se registra, inicia sesión, gestiona sus coches, los aparca, mueve y libera, y marca calles favoritas. | Cliente web → API REST con JWT (`routes/auth.routes.js`, `routes/cars.routes.js`, `routes/calle.routes.js`) | — |
| Admin | Además de lo anterior, crea, edita y borra calles, ajusta `ocupadosExternos` y libera coches de otros usuarios. | Mismo cliente; rol `admin` en el token (`middlewares/auth.middlewares.js:isAdmin`) | — |
| OpenStreetMap (teselas) | Proporciona las imágenes del mapa. Solo lo usa el navegador; la API no lo llama. | HTTPS directo desde Leaflet (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` en [`src/components/maps/MapView.jsx`](https://github.com/curroga/el-gorrilla-client/blob/master/src/components/maps/MapView.jsx)) | Externo |

Los contenedores (cliente, API, base de datos) están en [c4-containers.md](c4-containers.md); quién puede hacer qué, en [auth.md](../security/auth.md).

> Inferred: no hay más sistemas externos. La API no tiene dependencias de correo, pagos ni proveedores de identidad (`package.json` solo depende de Express, Mongoose, JWT, bcrypt, CORS, morgan y cookie-parser).

## Open questions

- ¿Cómo se crea el primer admin? El registro siempre crea usuarios `user` (`routes/auth.routes.js`, `POST /signup`) y no hay ningún endpoint que cambie `role`. (owner: curroga)
