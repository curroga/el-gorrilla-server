---
title: Runbook — La API no arranca por usuarios duplicados
owner: curroga
sources:
  - db/index.js
  - server.js
  - models/User.model.js
verified: 5b04d6c
status: current
---

# La API no arranca por usuarios duplicados

**Síntomas:** al arrancar, la consola muestra `Error connecting to mongo:` con un error de código `11000` y después `No se puede crear el índice único: hay usuarios duplicados (mismo username o email). No se ha borrado ni cambiado nada. Consulta "Usuarios duplicados" en el README.`; el proceso termina con código 1 (`db/index.js`, `server.js`).

**Impacto:** la API no acepta ninguna petición. No se ha borrado ni cambiado ningún dato.

**Causa:** el servidor solo escucha cuando la base de datos tiene sus índices, entre ellos los únicos de `username` y `email` (`models/User.model.js`, `User.init()` en `db/index.js`). Una base de datos antigua puede tener dos usuarios con el mismo `username` (antes no era único) y MongoDB no puede crear el índice. Procedimiento original: [Readme.md, "Usuarios duplicados"](../../../Readme.md#usuarios-duplicados).

## Comprobar

1. Abre `mongosh` sobre la base de datos de la API (la de `MONGODB_URI`; en local, `el-gorrilla-server`).
2. Lista los `username` repetidos:

   ```js
   db.users.aggregate([
     { $group: { _id: "$username", ids: { $push: "$_id" }, emails: { $push: "$email" }, n: { $sum: 1 } } },
     { $match: { n: { $gt: 1 } } }
   ])
   ```

3. Si no sale nada, el duplicado puede estar en `email`: repite la consulta agrupando por `"$email"`.

> Inferred: el paso 3 se deduce de que el mensaje de `db/index.js` cita "mismo username o email" y `email` también es único (`models/User.model.js`); el README solo da la consulta por `username`.

## Arreglar

1. En cada grupo, deja una cuenta como está y cambia el `username` de las demás (o el `email`, si el duplicado es de email):

   ```js
   db.users.updateOne({ _id: ObjectId("...") }, { $set: { username: "maria2" } })
   ```

   No borres cuentas: así no cambian sus ids y sus coches (`owner`) y favoritos siguen enlazados.
2. Avisa a esas personas de su nuevo nombre de usuario (el login es por `username`).
3. Arranca de nuevo la API (`npm run dev` o `npm start`) y comprueba que aparece `Server listening on http://localhost:<PORT>`.

## Escalar

TBD (owner: curroga).

## Open questions

- ¿Cómo se avisa a los usuarios afectados (no hay envío de correo en la API)? (owner: curroga)
