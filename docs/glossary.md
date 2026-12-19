---
title: Glosario
owner: curroga
sources:
  - models/**
  - routes/**
  - middlewares/auth.middlewares.js
  - db/**
  - docker-compose.yml
  - scripts/clean-phantom-cars.js
verified: 5b04d6c
status: current
---

# Glosario

Términos del dominio de El Gorrilla y su significado exacto en el código. El resto de documentos enlaza aquí en lugar de redefinirlos. El detalle de cada funcionalidad está en [auth](features/auth/README.md), [calles](features/calles/README.md), [coches](features/coches/README.md) y [aparcamiento](features/aparcamiento/README.md).

## Dominio

| Término | Significado | No confundir con | En el código |
|---|---|---|---|
| Calle | Tramo de vía con un número fijo de plazas donde los usuarios aparcan sus coches. Solo un admin la crea, edita o borra. | Una dirección postal: la calle no tiene dirección, solo `name` y `positionMarker`. | `models/Calles.model.js:Calles` |
| Plaza (aparcamiento) | Hueco para un coche dentro de una calle. No existe como documento: solo se cuentan. | Calle. | `models/Calles.model.js:calleSchema.numAparcamientos` |
| `numAparcamientos` | Total de plazas de la calle. Entero mayor o igual que 0, obligatorio. | `numLibres` (plazas que quedan). | `models/Calles.model.js:calleSchema.numAparcamientos` |
| `ocupadosExternos` | Plazas ocupadas por coches que no usan la app. Lo ajusta a mano un admin. Opcional, entero mayor o igual que 0. | `numOcupados` (el total calculado). | `models/Calles.model.js:calleSchema.ocupadosExternos`, `routes/calle.routes.js` (`PATCH /:calleId`) |
| `numOcupados` | Plazas ocupadas: número de `coches` aparcados + `ocupadosExternos`. **No se guarda**: se calcula al leer (ver [ADR 0002](adr/0002-ocupacion-calculada-al-leer.md)). | El `numOcupados` guardado de una calle antigua, que hoy solo se usa como `ocupadosExternos` si este falta. | `models/Calles.model.js:calleSchema.virtual("numOcupados")` |
| `numLibres` | Plazas libres: `numAparcamientos` − `numOcupados`, nunca menos de 0. **No se guarda.** | — | `models/Calles.model.js:calleSchema.virtual("numLibres")` |
| Ajuste del admin | Otro nombre de `ocupadosExternos`: el número de plazas ocupadas que el admin fija a mano. | `numOcupados`. | `models/Calles.model.js:calleSchema.ocupadosExternos` |
| Calle completa | Calle cuyas plazas ocupadas igualan `numAparcamientos`: `numLibres` es 0. Aparcar no se bloquea ([ADR 0004](adr/0004-avisos-como-eventos.md)): la calle pasa a sobreocupada. Es un estado calculado, no un campo (ver [estados de calles](features/calles/states.md)). | Calle sobreocupada. | `models/Calles.model.js:calleSchema.virtual("numLibres")`, `routes/calle.routes.js` (`POST /:calleId/coches/:cocheId`) |
| Calle sobreocupada | Calle con más plazas ocupadas que `numAparcamientos`. `numLibres` se queda en 0. La API no deja llegar a este estado aparcando, pero sí cuando un admin cambia `numAparcamientos` u `ocupadosExternos` con `PATCH`. | Calle completa. | `models/Calles.model.js:calleSchema.virtual("numLibres")` (`Math.max`), `routes/calle.routes.js` (`PATCH /:calleId`) |
| Calle antigua | Calle guardada antes de que existiera `ocupadosExternos`, con un `numOcupados` guardado. Ese valor se usa como ajuste del admin si es un entero mayor o igual que 0. | — | `models/Calles.model.js:calleSchema.pre("init")`, `routes/calle.routes.js` (condición `$let ajuste` de `POST /:calleId/coches/:cocheId`) |
| `positionMarker` | Posición de la calle en el mapa como `[latitud, longitud]`. El servidor solo la guarda como `[Number]` sin validar su forma; el orden lo fija el cliente ([`AddCalles.jsx`](https://github.com/curroga/el-gorrilla-client/blob/master/src/components/calles/AddCalles.jsx) muestra `Lat` en `[0]` y `Lng` en `[1]` y lo pasa a los marcadores de Leaflet). | — | `models/Calles.model.js:calleSchema.positionMarker` |
| Coche | Vehículo registrado por un usuario. Solo su dueño lo ve, edita, borra o aparca. | — | `models/Cars.models.js:Cars` |
| Dueño (`owner`) | Usuario que creó el coche; se toma del token, nunca del cuerpo de la petición. | — | `routes/cars.routes.js` (`POST /`), `models/Cars.models.js:carsSchema.owner` |
| Matrícula (`matricula`) | Texto obligatorio que identifica el coche. El servidor no valida su formato ni su unicidad. | — | `models/Cars.models.js:carsSchema.matricula` |
| Aparcar | Añadir un coche propio a `coches` de una calle, aunque la cuenta diga que está llena, y escribir un evento `aparcado` si no estaba ya en ella. | Liberar. | `routes/calle.routes.js` (`POST /:calleId/coches/:cocheId`) |
| Evento (aviso de vecino) | Hecho inmutable sobre una calle: `aparcado`, `hueco_libre`, `huecos_vistos` (`ninguno`/`pocos`/`varios`), `habia_sitio`, `no_habia_sitio`, con usuario, fuente y fecha. | Recuento (futuro). | `models/Eventos.model.js`, [aparcamiento/data.md](features/aparcamiento/data.md) |
| Mover | Aparcar en otra calle un coche que ya estaba aparcado: en la misma transacción se quita de las demás calles. | — | `routes/calle.routes.js` (`Calles.updateMany ... $pull` en `POST /:calleId/coches/:cocheId`) |
| Liberar (quitar) | Sacar un coche de `coches` de una calle. Lo puede hacer el dueño o un admin. | Borrar el coche (`DELETE /api/car/:carId`), que además lo saca de todas las calles. | `routes/calle.routes.js` (`DELETE /:calleId/coches/:cocheId`) |
| Favoritos | Lista de calles que un usuario marca para encontrarlas rápido. | — | `models/User.model.js:userSchema.favoritos`, `routes/calle.routes.js` (`/favoritos`) |
| Coche fantasma | Id que sigue en `coches` de una calle aunque el coche ya no existe, y ocupa una plaza. Lo dejaban los borrados de coches anteriores a la transacción de borrado. | — | `scripts/clean-phantom-cars.js:findPhantomCars`, [runbook](operations/runbooks/coches-fantasma.md) |
| `parkVersion` | Contador interno del coche que cada aparcamiento incrementa dentro de su transacción para que dos operaciones sobre el mismo coche choquen. Nunca se envía al cliente. | — | `models/Cars.models.js:carsSchema.parkVersion` (`select: false`) |

## Usuarios y acceso

| Término | Significado | No confundir con | En el código |
|---|---|---|---|
| Usuario (`user`) | Persona registrada. Rol por defecto; el registro siempre crea este rol. | — | `models/User.model.js:userSchema.role`, `routes/auth.routes.js` (`POST /signup`) |
| Admin (`admin`) | Usuario con `role: "admin"`. Gestiona calles y puede liberar coches ajenos. | — | `middlewares/auth.middlewares.js:isAdmin` |
| `username` | Nombre de usuario único con el que se inicia sesión. | `email`, que también es único pero no sirve para el login. | `models/User.model.js:userSchema.username` |
| Token (`authToken`) | JWT firmado con `TOKEN_SECRET` que devuelve el login y que el cliente envía como `Authorization: Bearer <token>`. | Cookie de sesión: no se usan cookies. | `routes/auth.routes.js` (`POST /login`), `middlewares/auth.middlewares.js:isAuthenticated`, [ADR 0003](adr/0003-jwt-en-localstorage-con-cabecera-bearer.md) |
| Payload | Datos del usuario dentro del token (`_id`, `username`, `email`, `role`); el servidor los deja en `req.payload`. | — | `routes/auth.routes.js` (`POST /login`), `middlewares/auth.middlewares.js:isAuthenticated` (`requestProperty: "payload"`) |
| Usuario duplicado | Dos usuarios con el mismo `username` o `email` en una base de datos antigua; impiden crear el índice único y arrancar el servidor. | — | `db/index.js` (error `11000`), [runbook](operations/runbooks/usuarios-duplicados.md) |

## Infraestructura

| Término | Significado | No confundir con | En el código |
|---|---|---|---|
| Réplica (*replica set*) | Despliegue de MongoDB que permite transacciones. En local, una réplica de un solo nodo llamada `rs0`. | Copia de seguridad. | `docker-compose.yml` (`--replSet rs0`), `db/uri.js` |
| Conflicto de escritura (reintento) | Choque entre dos transacciones que escriben el mismo documento, por ejemplo dos aparcamientos del mismo coche que incrementan `parkVersion`. MongoDB rechaza una de ellas con `TransientTransactionError` y el driver la repite desde el principio (ver [flujos de aparcamiento](features/aparcamiento/flows.md)). | — | `routes/calle.routes.js` (`mongoose.connection.transaction`), `node_modules/mongodb/lib/sessions.js:ClientSession.withTransaction` |
| Transacción | Grupo de escrituras en MongoDB que se aplica entero o no se aplica. Se usa al aparcar, mover y borrar un coche (ver [ADR 0001](adr/0001-replica-set-y-transacciones.md)). | — | `routes/calle.routes.js`, `routes/cars.routes.js` (`mongoose.connection.transaction`) |
