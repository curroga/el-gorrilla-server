---
title: Calles — estados de ocupación
owner: curroga
sources:
  - models/Calles.model.js
  - routes/calle.routes.js
  - routes/cars.routes.js
  - scripts/clean-phantom-cars.js
verified: 5b04d6c
status: current
---

# Estados de ocupación de una calle

`Calles` no tiene campo de estado. Los estados de abajo son **derivados**: se deducen en cada lectura de `numAparcamientos`, `coches` y `ocupadosExternos` (`models/Calles.model.js:virtual numOcupados`, `virtual numLibres`). Ningún código guarda ni consulta el nombre del estado.

Definiciones (con `ocupados = coches.length + plazasValidas(ocupadosExternos)`):

| Estado derivado | Condición | Qué ve el cliente |
|---|---|---|
| ConPlazasLibres | `ocupados < numAparcamientos` | `numLibres > 0` |
| Completa | `ocupados = numAparcamientos` | `numLibres = 0` |
| Sobreocupada | `ocupados > numAparcamientos` | `numLibres = 0` (recortado por `Math.max`), `numOcupados > numAparcamientos` |

Desde el [ADR 0004](../../adr/0004-avisos-como-eventos.md), aparcar no comprueba la cuenta: Sobreocupada es alcanzable también aparcando coches de la app.

```mermaid
stateDiagram-v2
    [*] --> ConPlazasLibres: POST / con numAparcamientos mayor que 0
    [*] --> Completa: POST / con numAparcamientos = 0
    ConPlazasLibres --> ConPlazasLibres: aparcar [quedan 2 o más libres]
    ConPlazasLibres --> Completa: aparcar [queda 1 libre]
    Completa --> Sobreocupada: aparcar coche nuevo
    Completa --> ConPlazasLibres: liberar / borrar coche / limpiar fantasma
    ConPlazasLibres --> Completa: PATCH numAparcamientos u ocupadosExternos
    Completa --> Sobreocupada: PATCH reduce numAparcamientos o sube ocupadosExternos
    ConPlazasLibres --> Sobreocupada: PATCH reduce numAparcamientos o sube ocupadosExternos
    Sobreocupada --> Completa: liberar / PATCH
    Sobreocupada --> ConPlazasLibres: PATCH amplía capacidad
    Sobreocupada --> Sobreocupada: aparcar coche nuevo
    ConPlazasLibres --> [*]: DELETE /:calleId
    Completa --> [*]: DELETE /:calleId
    Sobreocupada --> [*]: DELETE /:calleId
```

| Desde | Hasta | Disparador | Guarda | Código |
|---|---|---|---|---|
| — | ConPlazasLibres / Completa | Admin crea la calle | `numAparcamientos` entero `>= 0`; `coches` vacío y sin `ocupadosExternos` | `routes/calle.routes.js:POST /` |
| ConPlazasLibres | ConPlazasLibres / Completa | Aparcar un coche nuevo | Ninguna sobre la cuenta | `routes/calle.routes.js:POST /:calleId/coches/:cocheId` |
| Completa / Sobreocupada | Sobreocupada | Aparcar un coche nuevo | Ninguna sobre la cuenta: `200` (test "parks on a full street and the count shows it over capacity") | mismo handler |
| cualquiera | (sin cambio) | Aparcar un coche que ya está en la calle | `$addToSet`: `200` sin cambios y sin evento (test "parking a car already on a full street is a no-op, not a 409") | mismo handler |
| Completa / Sobreocupada | menos ocupada | Liberar un coche, moverlo a otra calle, borrarlo o quitar un fantasma | — | `DELETE /:calleId/coches/:cocheId`; `updateMany` con `$pull` al mover; `routes/cars.routes.js:DELETE /:carId`; `scripts/clean-phantom-cars.js:removePhantoms` |
| cualquiera | cualquiera | Admin edita `numAparcamientos` u `ocupadosExternos` | Solo validación de formato (entero `>= 0`); **no** se compara con la ocupación | `routes/calle.routes.js:PATCH /:calleId` |
| cualquiera | fin | Admin borra la calle | — | `routes/calle.routes.js:DELETE /:calleId` |

## Hallazgos

- `F-CALLES-3` (ver [README](README.md#hallazgos)): Sobreocupada es alcanzable por `PATCH` y al aparcar; la respuesta oculta el exceso con `numLibres = 0`. La disponibilidad que verá el usuario saldrá de los eventos, no de esta cuenta ([ADR 0004](../../adr/0004-avisos-como-eventos.md)).
- Una calle con coches fantasma (ids de coches borrados antes de que el borrado los sacara de las calles) cuenta esas plazas como ocupadas hasta que se ejecuta el script; ver [aparcamiento](../aparcamiento/states.md).
- Ids de coche duplicados en `coches` (datos antiguos) cuentan dos veces en `numOcupados`, porque el virtual usa `coches.length`. `$addToSet` evita duplicados nuevos; el borrado de un coche quita todas sus copias (test "unparks the car from every street, including duplicates").
