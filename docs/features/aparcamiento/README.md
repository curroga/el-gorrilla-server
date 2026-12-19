---
title: Aparcamiento — visión general
owner: curroga
sources:
  - routes/calle.routes.js
  - routes/cars.routes.js
  - models/Calles.model.js
  - models/Cars.models.js
  - models/Eventos.model.js
  - scripts/clean-phantom-cars.js
  - db/uri.js
  - docker-compose.yml
  - package.json
verified: 5b04d6c
status: current
---

# Aparcamiento

[Aparcar](../../glossary.md) un coche propio en una calle, [moverlo](../../glossary.md) a otra calle y [liberarlo](../../glossary.md), y los [avisos de los vecinos](../../glossary.md) (eventos) que esas acciones y sus respuestas generan. Es la operación central de la aplicación. Incluye el script de mantenimiento que quita los [coches fantasma](../../glossary.md).

Casos de uso:

- Aparcar un coche propio en una calle: `POST /api/calle/:calleId/coches/:cocheId` (`routes/calle.routes.js`).
- Mover un coche que ya está aparcado en otra calle: la misma ruta; lo saca de las demás calles.
- Liberar un coche de una calle, el dueño o un admin: `DELETE /api/calle/:calleId/coches/:cocheId`.
- Contar lo que se vio en una calle (`huecos_vistos`, `habia_sitio`, `no_habia_sitio`): `POST /api/calle/:calleId/eventos`.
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
        eventos["Eventos model"]
        evpost["POST /:calleId/eventos"]
    end
    subgraph script["Script de mantenimiento"]
        clean["clean-phantom-cars.js"]
    end
    db[("MongoDB replica set: cars, calles, eventos")]
    client -->|"HTTP + Bearer"| auth
    auth --> park --> tx
    auth --> unpark
    auth --> evpost
    tx -->|"$inc parkVersion"| cars
    tx -->|"$addToSet / $pull"| calles
    tx -->|"aparcado (si es una llegada nueva)"| eventos
    unpark -->|"exists (¿es el dueño?)"| cars
    unpark -->|"transacción: $pull + hueco_libre si es el dueño"| calles
    unpark --> eventos
    evpost -->|"huecos_vistos / habia_sitio / no_habia_sitio"| eventos
    eventos --> db
    admin -->|"npm run clean:phantom-cars"| clean
    clean -->|"driver: find / $pull"| db
    cars --> db
    calles --> db
```

| Componente | Responsabilidad | Código |
|---|---|---|
| Aparcar / mover | Transacción: bloquea el coche (`$inc parkVersion`, solo si es del usuario), lo añade a la calle (siempre, aunque la cuenta diga que está llena), escribe un evento `aparcado` si el coche no estaba ya en esa calle y lo saca de las demás calles | `routes/calle.routes.js:POST /:calleId/coches/:cocheId` |
| Liberar | Valida el id, comprueba si es el dueño (si no lo es, solo sigue un admin) y, en una transacción, hace `$pull` del coche y escribe `hueco_libre` si es el dueño y el coche estaba en esa calle | `routes/calle.routes.js:DELETE /:calleId/coches/:cocheId` |
| Avisos de vecinos | Valida el tipo y guarda `huecos_vistos`, `habia_sitio` o `no_habia_sitio` | `routes/calle.routes.js:POST /:calleId/eventos`, `models/Eventos.model.js` |
| Bloqueo `parkVersion` | Campo interno del coche cuya escritura hace que dos transacciones sobre el mismo coche choquen y se ejecuten una tras otra | `models/Cars.models.js:parkVersion` |
| Borrado de coche | También en transacción; saca el coche de todas las calles. Ver [coches](../coches/flows.md) | `routes/cars.routes.js:DELETE /:carId` |
| Limpieza de fantasmas | Busca ids de `Calles.coches` sin coche existente y, con `--apply`, los quita | `scripts/clean-phantom-cars.js:findPhantomCars`, `removePhantoms`, `main` |
| Conexión | URI compartida por la API y el script; por defecto la réplica local de Docker | `db/uri.js`, `docker-compose.yml` |

## Reglas que fija el código

- Solo el dueño puede aparcar su coche; ni siquiera un admin aparca coches ajenos (`404 "Coche no encontrado"`; test "does not let an admin park another user's car").
- Aparcar no se bloquea por la cuenta: si el vecino dice que ha aparcado, había sitio. Ya no existe el `409 "No hay plazas libres"`; `numAparcamientos` es solo la capacidad de la calle ([ADR 0004](../../adr/0004-avisos-como-eventos.md); test "parks on a calle whose count is full and writes the event").
- Aparcar escribe un evento `aparcado` (`usuario` = quien aparca, `fuente` `vecino`) en la misma transacción. Volver a aparcar en la calle donde ya está responde `200` sin cambios y sin otro evento (test "re-parking the same car in the same calle writes no second event"). Mover de A a B escribe un `aparcado` en B.
- Calle inexistente → `404 "Calle no encontrada"`, sin cambios ni evento.
- Liberar: el dueño o un admin. Solo el dueño, y solo si el coche estaba en esa calle, escribe `hueco_libre`; un admin que quita un coche ajeno o un id fantasma hace limpieza y no escribe nada (tests "an admin removing another user's car is cleanup and writes nothing", "the owner unparking a car that was not in that calle writes nothing"). El admin puede quitar el id de un coche que ya no existe. Un `cocheId` mal formado responde `404 "Coche no encontrado"` también al admin.
- `POST /api/calle/:calleId/eventos` acepta `{tipo:"huecos_vistos", valor}` (`ninguno`/`pocos`/`varios`) y `{tipo:"habia_sitio"|"no_habia_sitio"}` → `201` con el evento (`_id`, `calle`, `tipo`, `valor` si lo hay, `fuente`, `fecha`; sin `usuario`). Cualquier otro tipo, incluidos `aparcado` y `hueco_libre`, o un `valor` que falta o no es válido → `400` con `errorMessage` ([mensajes](data.md#validación-400)); calle inexistente → `404 "Calle no encontrada"`; id mal formado → `404 {"errorMessage":"Recurso no encontrado"}`; sin token → `401`. `usuario`, `fuente`, `fecha` y `calle` del cuerpo se ignoran.
- Las transacciones exigen que MongoDB sea una réplica (*replica set*): `docker-compose.yml` levanta `rs0` de un nodo y `db/uri.js` usa `directConnection=true` por defecto. Decisión: [ADR 0001](../../adr/0001-replica-set-y-transacciones.md).

## Depende de / lo usan

- Usa: [autenticación](../auth/README.md), [calles](../calles/README.md) (`Calles.coches`), [coches](../coches/README.md) (`owner`, `parkVersion`), MongoDB en réplica.
- Lo usan: el cliente web (botones de aparcar y liberar, preguntas a los vecinos) y el operador (script). Los eventos alimentarán los niveles de disponibilidad (fase 1, T3).

## Documentos de esta funcionalidad

- [Estados](states.md): un coche aparcado / no aparcado / borrado, y la entrada fantasma en una calle.
- [Modelo de datos](data.md): eventos (`Eventos`). Además escribe `Calles.coches` ([calles/data.md](../calles/data.md)) y `Cars.parkVersion` ([coches/data.md](../coches/data.md)).
- [Flujos](flows.md): aparcar y mover con reintentos, aparcamientos simultáneos, liberar, avisos de vecinos y limpieza de fantasmas.

## Hallazgos

- `F-APARC-1`: liberar responde `200 {"message":"Coche quitado de la calle"}` aunque el coche no estuviera aparcado en esa calle (`$pull` sin coincidencias); el cliente no puede distinguirlo.
- `F-APARC-2`: liberar va en una transacción (el `$pull` y el `hueco_libre` juntos) pero no escribe `parkVersion`: dos liberaciones a la vez chocan en el documento de la calle, y solo una ve el coche en ella, así que solo una escribe `hueco_libre`.
- `F-APARC-3`: el admin puede liberar cualquier coche, pero no aparcarlo ni moverlo. Coherente con los tests; falta confirmar si es la política deseada.
- `F-APARC-4`: el `Readme.md` describe el script en "Mantenimiento" como herramienta para datos de antes del arreglo; el código actual ya no genera fantasmas por borrar coches, pero sí podrían aparecer si se borran coches a mano en la base de datos.

## Open questions

- ¿Debe liberar responder `404` (o un código propio) cuando el coche no está en esa calle? (owner: curroga)
- ¿Puede un usuario tener varios coches aparcados a la vez? El código no lo limita. (owner: curroga)
- ¿Hay que ejecutar el script de fantasmas de forma periódica o solo una vez tras el arreglo? (owner: curroga)

## Ver también

[Datos](data.md) · [Estados](states.md) · [Flujos](flows.md) · [ADR 0004](../../adr/0004-avisos-como-eventos.md) · [Calles](../calles/README.md) · [Coches](../coches/README.md) · [Glosario](../../glossary.md) · [ADR 0001](../../adr/0001-replica-set-y-transacciones.md) · [Runbook de coches fantasma](../../operations/runbooks/coches-fantasma.md)
