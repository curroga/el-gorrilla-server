---
title: Aparcamiento — modelo de datos (eventos)
owner: curroga
sources:
  - models/Eventos.model.js
  - models/messages.js
  - routes/calle.routes.js
verified: pendiente (rama feat/fase-1-avisos)
status: current
---

# Modelo de datos: Eventos

Cada acción de un vecino sobre una calle se guarda como un evento inmutable. Decisión: [ADR 0004](../../adr/0004-avisos-como-eventos.md). Propuesta de producto: [§3 de `docs/producto/propuesta.md` del cliente](https://github.com/curroga/el-gorrilla-client/blob/master/docs/producto/propuesta.md).

```mermaid
erDiagram
    CALLES ||--o{ EVENTOS : "calle"
    USER |o--o{ EVENTOS : "usuario"
    EVENTOS {
        ObjectId _id PK
        ObjectId calle FK "ref Calles, obligatorio"
        string tipo "enum, obligatorio"
        string valor "solo huecos_vistos"
        ObjectId usuario FK "ref User"
        string fuente "enum, por defecto vecino"
        date fecha "por defecto ahora"
    }
```

Colección MongoDB: `eventos` (modelo `Eventos`, `models/Eventos.model.js`). Índice `{ calle: 1, fecha: -1 }` para leer los eventos recientes de una calle. Sin `timestamps`: la hora es `fecha`.

## Diccionario de datos

| Campo | Tipo | Valores válidos | Escrito por |
|---|---|---|---|
| `calle` | ObjectId → `Calles` | Obligatorio | Servidor: el `:calleId` de la ruta (el del cuerpo se ignora) |
| `tipo` | String | `aparcado`, `hueco_libre`, `huecos_vistos`, `habia_sitio`, `no_habia_sitio` | `aparcado`: aparcar. `hueco_libre`: liberar (solo el dueño). El resto: `POST /api/calle/:calleId/eventos` |
| `valor` | String | Solo en `huecos_vistos`, y obligatorio ahí: `ninguno`, `pocos` (1-2), `varios` | `POST /api/calle/:calleId/eventos` |
| `usuario` | ObjectId → `User` | Quien hace la petición (`req.payload._id`) | Servidor; el del cuerpo se ignora |
| `fuente` | String | `vecino`, `gorrilla`, `admin`, `estimacion`, `camara`; en la fase 1 siempre `vecino` | Servidor |
| `fecha` | Date | Momento de la petición | Servidor (`Date.now`); la del cuerpo se ignora |

## Validación (400)

| Caso | `errorMessage` |
|---|---|
| `tipo` distinto de `huecos_vistos`, `habia_sitio`, `no_habia_sitio` (incluidos `aparcado`, `hueco_libre`, ausente o no texto) | `El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio` |
| `huecos_vistos` sin `valor` (o vacío) | `Indica cuántos huecos viste: ninguno, pocos o varios` |
| `huecos_vistos` con un `valor` desconocido o que no es texto | `El valor debe ser ninguno, pocos o varios` |
| Cualquier `valor` en `habia_sitio` / `no_habia_sitio`, también `null` o vacío (la ruta lo comprueba antes de crear el evento) | `Solo los eventos huecos_vistos llevan valor` |

Los mensajes están en `models/messages.js`; `VALOR_EVENTO_MSG` está registrado en `CUSTOM_CAST_MESSAGES` para que un `valor` de tipo equivocado reciba su propio mensaje.

## Retención

Los eventos no se borran. Son un historial de dónde y cuándo aparca cada usuario ([clasificación de datos](../../security/data-classification.md)). Retención: TBD (owner: curroga).
