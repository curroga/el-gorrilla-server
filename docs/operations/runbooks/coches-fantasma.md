---
title: Runbook — Coches fantasma ocupan plazas
owner: curroga
sources:
  - scripts/clean-phantom-cars.js
  - db/uri.js
  - routes/cars.routes.js
  - routes/calle.routes.js
  - package.json
verified: 5b04d6c
status: current
---

# Coches fantasma ocupan plazas

**Síntomas:** una calle muestra menos plazas libres (`numLibres`) de las reales aunque no haya coches de la app aparcados (desde el [ADR 0004](../../adr/0004-avisos-como-eventos.md) aparcar ya no responde `409`). En `coches` de la calle aparecen ids que no corresponden a ningún coche existente ([coche fantasma](../../glossary.md)).

**Impacto:** los usuarios no pueden aparcar en esa calle aunque tenga sitio. `numOcupados` cuenta cada id de `coches` (`models/Calles.model.js:calleSchema.virtual("numOcupados")`).

**Causa conocida:** antes, borrar un coche (`DELETE /api/car/:carId`) no lo sacaba de las calles. Hoy el borrado lo saca en la misma transacción (`routes/cars.routes.js`, [ADR 0001](../../adr/0001-replica-set-y-transacciones.md)), así que los fantasmas solo deberían venir de datos anteriores o de ediciones a mano. Contexto: [Readme.md, "Limpiar coches fantasma"](../../../Readme.md#limpiar-coches-fantasma).

## Comprobar

1. Ejecuta el script en modo simulación desde la raíz del repositorio. Usa `MONGODB_URI` de `env/.env` o, si no existe ese archivo, la réplica local de Docker (`db/uri.js`). Necesita Node 22.9 o superior.

   ```bash
   npm run clean:phantom-cars
   ```

2. Lee la salida (`scripts/clean-phantom-cars.js:main`):
   - `No hay coches fantasma: no hay nada que limpiar.`: el problema es otro; revisa `ocupadosExternos` de la calle (lo ajusta un admin con `PATCH /api/calle/:calleId`).
   - `Modo simulación: no se ha cambiado nada.` seguido de una línea por calle (`- Calle "<name>" (<id>): N coche(s) que ya no existe(n)`) y `Total: ...`.

Cuenta como fantasma cualquier valor de `coches` que no sea el id de un coche existente, incluidos valores editados a mano (texto, `"abc"`, `null`) (`scripts/clean-phantom-cars.js:findPhantomCars`).

## Arreglar

1. Para una sola calle, un admin puede quitar el id con `DELETE /api/calle/:calleId/coches/:cocheId`: el admin puede quitar ids de coches que ya no existen (`routes/calle.routes.js`). Solo sirve si el id tiene formato de `ObjectId`.
2. Para todas las calles, aplica el script:

   ```bash
   npm run clean:phantom-cars -- --apply
   ```

   Muestra `Quitados N coche(s) fantasma de M calle(s).`. Solo quita los valores detectados (`$pull` con `$in`) y no toca coches aparcados a la vez por la app (`scripts/clean-phantom-cars.js:removePhantoms`).
3. Vuelve a ejecutar `npm run clean:phantom-cars`: debe decir `No hay coches fantasma`. Se puede repetir sin riesgo: si no queda nada, no cambia nada.

Si el script falla, escribe `Error limpiando coches fantasma:` con el error y sale con código 1.

## Escalar

TBD (owner: curroga). Si aparecen fantasmas nuevos tras la limpieza, hay otra ruta que borra coches sin sacarlos de las calles: es un bug, no un problema de datos.

> Inferred: la última frase se deduce de que el único borrado de coches del código (`routes/cars.routes.js`, `DELETE /:carId`) ya los saca de las calles.
