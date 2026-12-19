---
title: Calles — modelo de datos
owner: curroga
sources:
  - models/Calles.model.js
  - models/messages.js
  - routes/calle.routes.js
verified: 5b04d6c
status: current
---

# Modelo de datos: Calles

```mermaid
erDiagram
    CALLES |o--o{ CARS : "coches (aparcados)"
    USER }o--o{ CALLES : "favoritos"
    CALLES ||--o{ EVENTOS : "calle"
    CALLES {
        ObjectId _id PK
        string name "obligatorio"
        number numAparcamientos "entero >= 0, obligatorio"
        number ocupadosExternos "entero >= 0, opcional"
        ObjectIdList coches FK "ref Cars"
        NumberList positionMarker
        number numOcupados "virtual, no se guarda"
        number numLibres "virtual, no se guarda"
    }
```

Colección MongoDB: `calles` (modelo `Calles`, `models/Calles.model.js`). `USER` se describe en [auth/data.md](../auth/data.md), `CARS` en [coches/data.md](../coches/data.md) y `EVENTOS` (avisos de vecinos de cada calle) en [aparcamiento/data.md](../aparcamiento/data.md). El esquema usa `id: false` (no hay virtual `id`, solo `_id`) y no tiene `timestamps`.

## Diccionario de datos

| Entidad.campo | Tipo | Significado | Valores válidos | Unidades | Escrito por |
|---|---|---|---|---|---|
| `Calles.name` | String | Nombre de la calle | Obligatorio: "El nombre de la calle es obligatorio" | — | Admin: `POST /`, `PATCH /:calleId` |
| `Calles.numAparcamientos` | Number | Capacidad total de la calle; solo se muestra, aparcar no la comprueba ([ADR 0004](../../adr/0004-avisos-como-eventos.md)) | Obligatorio; entero `>= 0`; acepta texto numérico de un formulario (test "POST accepts 0 spaces and a numeric string from a form"); error: `NUM_APARCAMIENTOS_MSG` | plazas | Admin: `POST /`, `PATCH /:calleId` (`runValidators: true`) |
| `Calles.ocupadosExternos` | Number | [Ajuste del admin](../../glossary.md): plazas ocupadas por coches que no usan la app | Opcional; entero `>= 0` (`min: 0` en el modelo y validación propia en la ruta) | plazas | Admin: solo `PATCH /:calleId`. Al leer calles antiguas, el hook `pre("init")` lo rellena con el `numOcupados` guardado |
| `Calles.coches` | [ObjectId → `Cars`] | Coches de la app aparcados en la calle | Ids de coches; sin duplicados nuevos (`$addToSet`) | — | [Aparcamiento](../aparcamiento/README.md): `POST`/`DELETE /:calleId/coches/:cocheId`; `DELETE /api/car/:carId`; `scripts/clean-phantom-cars.js` |
| `Calles.positionMarker` | [Number] | Posición de la calle en el mapa | `[latitud, longitud]` según el cliente (ver [glosario](../../glossary.md)); el servidor no valida longitud ni orden | grados (inferido del uso en el mapa) | Admin: `POST /`, `PATCH /:calleId` |
| `Calles.numOcupados` (virtual) | Number | Plazas ocupadas | `coches.length + plazasValidas(ocupadosExternos)` | plazas | Calculado al leer (`models/Calles.model.js`) |
| `Calles.numLibres` (virtual) | Number | Plazas libres | `max(numAparcamientos - numOcupados, 0)` | plazas | Calculado al leer |
| `User.favoritos` | [ObjectId → `Calles`] | Calles favoritas | Definido en [auth/data.md](../auth/data.md) | — | `POST`/`DELETE /favoritos/:calleId` |

> Inferred: las unidades son grados de latitud y longitud porque el cliente los pasa a los marcadores de Leaflet (según el [glosario](../../glossary.md)); el servidor solo guarda `[Number]`.

## Campos antiguos (legacy)

Documentos creados antes de que la ocupación se calculara pueden tener `numOcupados` y `numLibres` guardados.

| Campo guardado | Efecto actual | Código |
|---|---|---|
| `numOcupados` | Si no hay `ocupadosExternos` y es entero `>= 0`, se usa como `ocupadosExternos` al leer | `models/Calles.model.js:pre("init")` |
| `numLibres` | Se ignora: el virtual lo oculta | `models/Calles.model.js:virtual numLibres` |
| sin `coches` | Cuenta como lista vacía; aparcar crea la lista | `virtual numOcupados` (`this.coches \|\| []`); `$addToSet` al aparcar (test "parks on a legacy street stored without a coches field") |

No hay migración de datos: la conversión ocurre al leer. Decisión: [ADR 0002](../../adr/0002-ocupacion-calculada-al-leer.md).

## Validación (400)

Los mensajes exactos están en [Datos no válidos (400)](../../../Readme.md#datos-no-válidos-400) del Readme y en [errores](../../operations/errors.md); no se repiten aquí.

## Retención

Las calles solo se borran con `DELETE /:calleId` (admin, borrado definitivo). Retención: TBD (owner: curroga).
