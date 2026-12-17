---
title: Calles — flujos
owner: curroga
sources:
  - routes/calle.routes.js
  - models/Calles.model.js
  - error-handling/index.js
verified: 5b04d6c
status: current
---

# Flujos de calles

El flujo de aparcar y liberar está en [aparcamiento/flows.md](../aparcamiento/flows.md). La autenticación previa (`isAuthenticated`, `isAdmin`) se describe en [auth/flows.md](../auth/flows.md#petición-protegida-isauthenticated--isadmin).

## Admin edita una calle (`PATCH /api/calle/:calleId`)

```mermaid
sequenceDiagram
    autonumber
    actor A as Admin
    participant R as calle.routes.js PATCH
    participant M as Calles model
    participant DB as MongoDB calles
    participant E as error-handling
    A->>R: PATCH {name?, numAparcamientos?, ocupadosExternos?, positionMarker?}
    Note over R: numOcupados y numLibres del body se ignoran
    alt ocupadosExternos presente y no es entero mayor o igual que 0
        R-->>A: 400 "ocupadosExternos debe ser un número entero mayor o igual que 0"
    else
        R->>M: findByIdAndUpdate(calleId, cambios, runValidators)
        alt id mal formado
            M->>E: CastError en _id
            E-->>A: 404 "Recurso no encontrado"
        else datos que no cumplen el modelo
            M->>E: ValidationError o CastError de campo
            E-->>A: 400 {errorMessage} y no se guarda nada
        else calle inexistente
            M-->>R: null
            R-->>A: 404 "Calle no encontrada"
        else
            M->>DB: update (los campos undefined no se tocan)
            R-->>A: 200 "todo bien, documento actualizado"
        end
    end
```

- `ocupadosExternos` acepta un número entero `>= 0` o un texto de solo dígitos (el formulario lo envía como texto); rechaza `-1`, `"abc"`, `1.5`, `""`, `null`, `" "`, `true`, `[3]` y `"1e1"` (test `it.each` "rejects the adjustment %j with 400 and changes nothing").
- No se comprueba la ocupación actual: puede dejar la calle [Sobreocupada](states.md).
- `POST /` (crear) sigue el mismo camino de validación sin el paso de `ocupadosExternos` y responde `201 "todo bien, creada la calle en la DB"`.

## Leer una calle con ocupación calculada (`GET /api/calle/:calleId`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as calle.routes.js GET
    participant M as Calles model
    participant DB as MongoDB
    U->>R: GET /api/calle/:calleId
    R->>DB: findById + populate("coches")
    alt id mal formado (CastError en _id)
        R-->>U: 404 {errorMessage: "Recurso no encontrado"} (error-handling)
    else no existe
        R-->>U: 404 "Calle no encontrada"
    else existe
        DB-->>M: documento guardado
        M->>M: pre init: si falta ocupadosExternos usa numOcupados antiguo
        M->>M: virtuals numOcupados y numLibres
        R-->>U: 200 calle + coches + numOcupados + numLibres
    end
```

`GET /api/calle` hace lo mismo para todas las calles con `Calles.find().populate("coches")`.

## Favoritos

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as calle.routes.js favoritos
    participant DB as MongoDB
    U->>R: POST /favoritos/:calleId
    R->>DB: User.findByIdAndUpdate($addToSet favoritos)
    R-->>U: 200 {message: "Calle añadida a favoritos"}
    U->>R: GET /favoritos
    R->>DB: User.findById(payload._id)
    alt usuario borrado (token aún válido)
        R-->>U: 500 genérico
    else
        R->>DB: Calles.find(_id in favoritos)
        R-->>U: 200 lista de calles
    end
    U->>R: DELETE /favoritos/:calleId
    R->>DB: User.findByIdAndUpdate($pull favoritos)
    R-->>U: 200 {message: "Calle eliminada de favoritos"}
```

- Añadir dos veces la misma calle deja un solo favorito (`$addToSet`; test "adds a favorite once, lists it and removes it").
- Un `calleId` mal formado acaba en `CastError` fuera de `_id` → `400` (`error-handling/index.js`; Readme: "400 si el id no es válido").
- No se comprueba que la calle exista (hallazgo `F-CALLES-2` en el [README](README.md#hallazgos)).
