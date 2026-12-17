---
title: Aparcamiento — visión general
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Calles.model.js
  - models/Cars.models.js
  - scripts/clean-phantom-cars.js
  - db/uri.js
  - docker-compose.yml
  - package.json
verified: 5b04d6c
status: current
---

# Aparcamiento

[Aparcar](../../glossary.md) un coche propio en una calle con plazas libres, [moverlo](../../glossary.md) a otra calle y [liberarlo](../../glossary.md). Es la operación central de la aplicación: cambia la ocupación que ven todos los usuarios. Incluye el script de mantenimiento que quita los [coches fantasma](../../glossary.md).

Casos de uso:

- Aparcar un coche propio en una calle: `POST /api/calle/:calleId/coches/:cocheId` (`routes/calle.routes.js`).
- Mover un coche que ya está aparcado en otra calle: la misma ruta; lo saca de las demás calles.
- Liberar un coche de una calle, el dueño o un admin: `DELETE /api/calle/:calleId/coches/:cocheId`.
- Quitar de las calles los ids de coches que ya no existen: `npm run clean:phantom-cars [-- --apply]` (`scripts/clean-phantom-cars.js`).

Los endpoints y sus códigos están en [Endpoints de la API](../../../Readme.md#endpoints-de-la-api); el uso del script, en [Limpiar coches fantasma](../../../Readme.md#limpiar-coches-fantasma).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    client["Cliente web (externo)"]
    admin["Operador (terminal)"]
    subgraph api["Contenedor API (Express)"]
        auth["isAuthenticated"]
        park["POST /:calleId/coches/:cocheId"]
        unpark["DELETE /:calleId/coches/:cocheId"]
        tx["mongoose.connection.transaction<br/>withTransaction con reintentos"]
        cars["Cars model (parkVersion)"]
        calles["Calles model (coches)"]
    end
    subgraph script["Script de mantenimiento"]
        clean["clean-phantom-cars.js"]
    end
    db[("MongoDB replica set: cars, calles")]
    client -->|"HTTP + Bearer"| auth
    auth --> park --> tx
    auth --> unpark
    tx -->|"$inc parkVersion"| cars
    tx -->|"$addToSet con $expr / $pull"| calles
    unpark -->|"exists (no admin)"| cars
    unpark -->|"$pull"| calles
    admin -->|"npm run clean:phantom-cars"| clean
    clean -->|"driver: find / $pull"| db
    cars --> db
    calles --> db
```

| Componente | Responsabilidad | Código |
|---|---|---|
| Aparcar / mover | Transacción: bloquea el coche (`$inc parkVersion`, solo si es del usuario), añade el coche a la calle solo si ya está en ella o queda plaza libre (condición `$expr` en la misma operación) y lo saca de las demás calles | `routes/calle.routes.js:POST /:calleId/coches/:cocheId` |
| Liberar | Valida el id, comprueba el dueño (salvo admin) y hace `$pull` del coche en esa calle | `routes/calle.routes.js:DELETE /:calleId/coches/:cocheId` |
| Bloqueo `parkVersion` | Campo interno del coche cuya escritura hace que dos transacciones sobre el mismo coche choquen y se ejecuten una tras otra | `models/Cars.models.js:parkVersion` |
| Borrado de coche | También en transacción; saca el coche de todas las calles. Ver [coches](../coches/flows.md) | `routes/cars.routes.js:DELETE /:carId` |
| Limpieza de fantasmas | Busca ids de `Calles.coches` sin coche existente y, con `--apply`, los quita | `scripts/clean-phantom-cars.js:findPhantomCars`, `removePhantoms`, `main` |
| Conexión | URI compartida por la API y el script; por defecto la réplica local de Docker | `db/uri.js`, `docker-compose.yml` |

## Reglas que fija el código

- Solo el dueño puede aparcar su coche; ni siquiera un admin aparca coches ajenos (`404 "Coche no encontrado"`; test "does not let an admin park another user's car").
- Un coche que ya está en la calle se vuelve a aparcar sin cambios y con `200`, aunque la calle esté llena (test "parking a car already on a full street is a no-op, not a 409").
- Plaza libre: `coches.length + ajuste < numAparcamientos`, donde `ajuste` es `ocupadosExternos`, o en calles antiguas el `numOcupados` guardado, y solo cuenta si es un entero `>= 0`. Es la misma regla que el virtual `numOcupados` (`models/Calles.model.js:plazasValidas`). Ver [calles](../calles/README.md#ocupación-calculada).
- Calle llena → `409 {"errorMessage":"No hay plazas libres"}`; calle inexistente → `404 "Calle no encontrada"`. Ambas sin cambios (la transacción no escribe nada más).
- Liberar: el dueño o un admin. El admin puede quitar el id de un coche que ya no existe (test "lets an admin remove a phantom car id whose car no longer exists"). Un `cocheId` mal formado responde `404 "Coche no encontrado"` también al admin.
- Las transacciones exigen que MongoDB sea una réplica (*replica set*): `docker-compose.yml` levanta `rs0` de un nodo y `db/uri.js` usa `directConnection=true` por defecto. Decisión: [ADR 0001](../../adr/0001-replica-set-y-transacciones.md).

## Depende de / lo usan

- Usa: [autenticación](../auth/README.md), [calles](../calles/README.md) (`Calles.coches`, `numAparcamientos`, `ocupadosExternos`), [coches](../coches/README.md) (`owner`, `parkVersion`), MongoDB en réplica.
- Lo usan: el cliente web (botones de aparcar y liberar) y el operador (script).

## Documentos de esta funcionalidad

- [Estados](states.md): un coche aparcado / no aparcado / borrado, y la entrada fantasma en una calle.
- [Flujos](flows.md): aparcar y mover con reintentos, carrera por la última plaza, liberar y limpieza de fantasmas.
- No hay `data.md`: esta funcionalidad no tiene entidades propias. Escribe `Calles.coches` ([calles/data.md](../calles/data.md)) y `Cars.parkVersion` ([coches/data.md](../coches/data.md)).

## Hallazgos

- `F-APARC-1`: liberar responde `200 {"message":"Coche quitado de la calle"}` aunque el coche no estuviera aparcado en esa calle (`$pull` sin coincidencias); el cliente no puede distinguirlo.
- `F-APARC-2`: liberar no va en transacción ni escribe `parkVersion`. Cada `$pull` es atómico sobre una sola calle, así que no deja datos inconsistentes.
  > Inferred: no hace falta bloquear porque solo toca un documento; confirmar si es intencionado.
- `F-APARC-3`: el admin puede liberar cualquier coche, pero no aparcarlo ni moverlo. Coherente con los tests; falta confirmar si es la política deseada.
- `F-APARC-4`: el `Readme.md` describe el script en "Mantenimiento" como herramienta para datos de antes del arreglo; el código actual ya no genera fantasmas por borrar coches, pero sí podrían aparecer si se borran coches a mano en la base de datos.

## Open questions

- ¿Debe liberar responder `404` (o un código propio) cuando el coche no está en esa calle? (owner: curroga)
- ¿Puede un usuario tener varios coches aparcados a la vez? El código no lo limita. (owner: curroga)
- ¿Hay que ejecutar el script de fantasmas de forma periódica o solo una vez tras el arreglo? (owner: curroga)

## Ver también

[Estados](states.md) · [Flujos](flows.md) · [Calles](../calles/README.md) · [Coches](../coches/README.md) · [Glosario](../../glossary.md) · [ADR 0001](../../adr/0001-replica-set-y-transacciones.md) · [Runbook de coches fantasma](../../operations/runbooks/coches-fantasma.md)
