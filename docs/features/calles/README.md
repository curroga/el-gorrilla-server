---
title: Calles — visión general
owner: curroga
sources:
  - routes/calle.routes.js
  - models/Calles.model.js
  - models/messages.js
  - models/User.model.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Calles

Catálogo de [calles](../../glossary.md) con su número de [plazas](../../glossary.md), la ocupación calculada al leer y las calles favoritas de cada usuario. El administrador mantiene las calles; cualquier usuario autenticado las consulta y marca favoritas.

Casos de uso:

- Listar todas las calles con sus coches aparcados (`routes/calle.routes.js:GET /`).
- Ver una calle (`GET /:calleId`).
- Crear, editar y borrar calles, solo admin (`POST /`, `PATCH /:calleId`, `DELETE /:calleId` con `isAdmin`).
- Ajustar a mano las plazas ocupadas por coches que no usan la app (`ocupadosExternos`, solo en `PATCH /:calleId`).
- Añadir, listar y quitar favoritos (`POST /favoritos/:calleId`, `GET /favoritos`, `DELETE /favoritos/:calleId`).

Aparcar y liberar coches en una calle (`/:calleId/coches/:cocheId`) está en [aparcamiento](../aparcamiento/README.md). Los endpoints y sus códigos están en [Endpoints de la API](../../../Readme.md#endpoints-de-la-api).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    client["Cliente web (externo)"]
    subgraph api["Contenedor API (Express)"]
        auth["isAuthenticated / isAdmin"]
        crud["calle.routes.js<br/>CRUD de calles"]
        fav["calle.routes.js<br/>favoritos"]
        park["calle.routes.js<br/>aparcamiento (ver feature)"]
        calles["Calles model<br/>virtuals numOcupados / numLibres<br/>pre init: fallback legacy"]
        user["User model (favoritos)"]
        errh["error-handling/index.js"]
    end
    db[("MongoDB: calles, users, cars")]
    client -->|"HTTP JSON + Bearer"| auth
    auth --> crud
    auth --> fav
    auth --> park
    crud --> calles
    fav --> user
    fav --> calles
    calles --> db
    user --> db
    crud -->|"ValidationError / CastError"| errh
```

| Componente | Responsabilidad | Código |
|---|---|---|
| CRUD de calles | Lista y detalle (con `populate("coches")`); alta, edición y borrado solo admin | `routes/calle.routes.js` (`GET /`, `GET /:calleId`, `POST /`, `PATCH /:calleId`, `DELETE /:calleId`) |
| Validación de `ocupadosExternos` | Acepta un entero `>= 0` como número o como texto de dígitos; si no, `400 "ocupadosExternos debe ser un número entero mayor o igual que 0"` | `routes/calle.routes.js:PATCH /:calleId` |
| Modelo `Calles` | Esquema, validación de `numAparcamientos`, virtuals de ocupación y lectura de calles antiguas | `models/Calles.model.js` |
| Favoritos | `$addToSet` / `$pull` sobre `User.favoritos`; la lista se lee con `Calles.find({_id: {$in: user.favoritos}})` | `routes/calle.routes.js` (rutas `/favoritos`) |
| Mensajes de validación | Textos compartidos con el manejador de errores | `models/messages.js` |
| Manejador de errores | `ValidationError` y `CastError` de campo → `400`; id mal formado → `404 "Recurso no encontrado"` | `error-handling/index.js` |

## Ocupación calculada

`numOcupados` y `numLibres` no se guardan: son virtuals de Mongoose y se envían en el JSON (`toJSON: { virtuals: true }`).

- `numOcupados = coches.length + plazasValidas(ocupadosExternos)` (`models/Calles.model.js:virtual numOcupados`).
- `numLibres = max(numAparcamientos - numOcupados, 0)` (`models/Calles.model.js:virtual numLibres`).
- `plazasValidas` cuenta solo un entero `>= 0`; cualquier otro valor guardado cuenta como `0`.
- Calles antiguas: si un documento no tiene `ocupadosExternos` pero sí un `numOcupados` guardado entero `>= 0`, el hook `pre("init")` lo usa como `ocupadosExternos` al leer, sin migrar los datos (test "uses a legacy stored numOcupados as the admin adjustment and ignores stored numLibres").
- `PATCH` ignora `numOcupados` y `numLibres` del cliente (test "ignores numOcupados and numLibres sent by the client"). Un `ocupadosExternos: 0` explícito anula el `numOcupados` antiguo.

La cuenta solo se muestra: aparcar ya no la comprueba ([ADR 0004](../../adr/0004-avisos-como-eventos.md)), así que `numAparcamientos` es la capacidad de la calle y `numOcupados` puede superarla; ver [aparcamiento](../aparcamiento/README.md). Decisión de calcular al leer: [ADR 0002](../../adr/0002-ocupacion-calculada-al-leer.md).

## Depende de / lo usan

- Usa: [autenticación](../auth/README.md) (`isAuthenticated`, `isAdmin`, `req.payload._id`), MongoDB (colecciones `calles`, `users`, `cars` por el `populate`).
- Lo usan: [aparcamiento](../aparcamiento/README.md) (escribe `Calles.coches` y los eventos de cada calle, colección `eventos`, [datos](../aparcamiento/data.md)), [coches](../coches/README.md) (al borrar un coche lo saca de `Calles.coches`), el script de limpieza de coches fantasma.

## Documentos de esta funcionalidad

- [Modelo de datos](data.md): entidad `Calles` y la relación de favoritos.
- [Estados](states.md): estados derivados de ocupación de una calle.
- [Flujos](flows.md): edición de una calle por el admin, lectura con ocupación calculada y favoritos.
- [Niveles de disponibilidad](disponibilidad.md): cálculo al leer de los niveles 1, 1b, 2 y 3 a partir de los eventos de una calle (`services/disponibilidad.js`), con límites por usuario; lo sirve sin login `GET /api/calle/publico`.

## Hallazgos

- `F-CALLES-1`: borrar una calle (`DELETE /:calleId`) no quita su id de `User.favoritos`. `GET /favoritos` no la devuelve (el `$in` no encuentra nada), pero el id queda guardado en el usuario.
- `F-CALLES-2`: `POST /favoritos/:calleId` no comprueba que la calle exista: un ObjectId válido de una calle inexistente se guarda en `favoritos` con `200`.
- `F-CALLES-3`: el admin puede dejar `numAparcamientos` por debajo de `numOcupados` (o subir `ocupadosExternos`) sin aviso, y desde el [ADR 0004](../../adr/0004-avisos-como-eventos.md) también aparcar en una calle llena. El JSON mostrará `numOcupados > numAparcamientos` y `numLibres = 0`. Ver [estados](states.md).
- `F-CALLES-4`: `GET /` y `GET /:calleId` hacen `populate("coches")` y devuelven los coches de **todos** los usuarios (`modelo`, `matricula`, `color`, `owner`), mientras que `GET /api/car/:carId` solo enseña un coche a su dueño (`routes/cars.routes.js`). Revisar si es intencionado.
- `F-CALLES-5`: `POST /` no acepta `ocupadosExternos`: solo se puede fijar después con `PATCH`.
- `F-CALLES-6`: `GET /favoritos` hace `populate("favoritos")` y luego vuelve a consultar las calles con `$in`; el `populate` no se usa. Con un usuario borrado y un token aún válido responde `500` (test fijado "GET favoritos with a valid token for a deleted user answers the generic 500").
- `F-CALLES-7`: borrar una calle con coches aparcados los deja sin calle sin avisar a sus dueños. Sus eventos se quedan en `eventos` apuntando a una calle que ya no existe; el mapa público (`GET /api/calle/publico`) solo lee eventos de calles que existen, así que los ignora.

## Open questions

- ¿Debe el borrado de una calle limpiar los favoritos que la apuntan? (owner: curroga)
- ¿Se permite que una calle quede sobreocupada al reducir `numAparcamientos`, o el `PATCH` debería rechazarlo? (owner: curroga)
- ¿Deben ver todos los usuarios los coches aparcados de otros (matrícula, dueño)? (owner: curroga)
- `positionMarker` no se valida en el servidor (longitud ni rango): ¿debe validarse? (owner: curroga)

## Ver también

[Datos](data.md) · [Estados](states.md) · [Flujos](flows.md) · [Disponibilidad](disponibilidad.md) · [Glosario](../../glossary.md) · [ADR 0002](../../adr/0002-ocupacion-calculada-al-leer.md) · [ADR 0004](../../adr/0004-avisos-como-eventos.md)
