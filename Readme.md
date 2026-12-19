# El Gorrilla Server

## Descripción del Proyecto

"El Gorrilla" es el backend de una aplicación web diseñada para ayudar a los usuarios a encontrar plazas de aparcamiento en zonas concurridas de una ciudad. El objetivo principal es reducir el tiempo y la frustración asociados a la búsqueda de aparcamiento.

## Tech Stack

-   **Backend:** Node.js, Express.js
-   **Base de Datos:** MongoDB con Mongoose
-   **Autenticación:** JSON Web Tokens (JWT)

## Cómo Ejecutar

1.  **Instalar Dependencias:**
    ```bash
    npm install
    ```

2.  **Base de datos (réplica de MongoDB):**
    La API usa transacciones de MongoDB (aparcar/mover un coche y borrar un coche se aplican enteros o no se aplican), y MongoDB solo las permite en una réplica (*replica set*). MongoDB Atlas ya lo es: basta con usar su URI como `MONGODB_URI`.
    Para desarrollo local, `docker-compose.yml` levanta una réplica de un solo nodo (`rs0`), sin usuario ni contraseña y solo accesible desde tu máquina:
    ```bash
    docker compose up -d
    docker compose ps   # espera a que mongodb aparezca como "healthy"
    ```
    La primera vez, el healthcheck inicia la réplica (`rs.initiate()`). Sin `MONGODB_URI`, la API usa `mongodb://127.0.0.1:27017/el-gorrilla-server?directConnection=true`.
    Si ya tenías el volumen `mongo-data` del setup anterior (con usuario `root`), los datos se conservan; la réplica arranca sin autenticación.

3.  **Ejecutar en Modo Desarrollo:**
    ```bash
    npm run dev
    ```
    Esto iniciará el servidor con `nodemon`, que reinicia automáticamente el servidor al cambiar los archivos.

4.  **Ejecutar en Modo Producción:**
    ```bash
    npm start
    ```

## Endpoints de la API

A continuación se detallan los endpoints disponibles.

### Autenticación (`/api/auth`)

| Método | Ruta      | Descripción                            | Requiere Autenticación |
| :----- | :-------- | :------------------------------------- | :--------------------- |
| `POST` | `/signup` | Registra un nuevo usuario (409 si el username o el email ya existen). | No                     |
| `POST` | `/login`  | Inicia sesión y devuelve un token JWT. | No                     |
| `GET`  | `/verify` | Verifica el token del usuario.         | **Sí**                 |

### Calles (`/api/calle`)

| Método   | Ruta                        | Descripción                                | Requiere Autenticación | Solo Admin |
| :------- | :-------------------------- | :----------------------------------------- | :--------------------- | :--------- |
| `GET`    | `/`                         | Obtiene todas las calles.                  | **Sí**                 | No         |
| `POST`   | `/`                         | Crea una nueva calle (400 si los datos no son válidos). | **Sí**                 | **Sí**     |
| `GET`    | `/publico`                  | Mapa público, **sin login**: `[{_id, name, positionMarker, disponibilidad, historico}]` por calle ([niveles](docs/features/calles/disponibilidad.md)). Nunca devuelve coches, dueños, usuarios, `ocupadosExternos`, plazas ni favoritos. Ignora la cabecera `Authorization`. | No                     | No         |
| `GET`    | `/:calleId`                 | Obtiene los detalles de una calle.         | **Sí**                 | No         |
| `PATCH`  | `/:calleId`                 | Actualiza una calle (400 si los datos no son válidos). | **Sí**                 | **Sí**     |
| `DELETE` | `/:calleId`                 | Elimina una calle.                         | **Sí**                 | **Sí**     |
| `GET`    | `/favoritos`                | Obtiene las calles favoritas del usuario.  | **Sí**                 | No         |
| `POST`   | `/favoritos/:calleId`       | Añade una calle a favoritos (400 si el id no es válido). | **Sí**                 | No         |
| `DELETE` | `/favoritos/:calleId`       | Elimina una calle de favoritos (400 si el id no es válido). | **Sí**                 | No         |
| `POST`   | `/:calleId/coches/:cocheId` | Aparca un coche propio en la calle; si estaba en otra, lo mueve. Solo el dueño. No se bloquea aunque la calle esté llena (sin `409`). Guarda un evento `aparcado` si el coche no estaba ya en esa calle. | **Sí**                 | No         |
| `DELETE` | `/:calleId/coches/:cocheId` | Quita un coche de una calle (liberar). El dueño o un admin. Si es el dueño y el coche estaba ahí, guarda un evento `hueco_libre`. | **Sí**                 | No         |
| `POST`   | `/:calleId/eventos`         | Aviso de un vecino: `{tipo:"huecos_vistos", valor:"ninguno"\|"pocos"\|"varios"}` o `{tipo:"habia_sitio"\|"no_habia_sitio"}`. `201` con el evento; `400` con otro tipo (incluidos `aparcado` y `hueco_libre`) o un `valor` no válido; `404` si la calle no existe; `429` `{errorMessage: "Ya has avisado hace poco en esta calle"}` si el mismo usuario envió el mismo tipo en esa calle en los últimos 10 min (no se guarda nada). | **Sí**                 | No         |

### Coches (`/api/car`)

| Método   | Ruta      | Descripción                         | Requiere Autenticación |
| :------- | :-------- | :---------------------------------- | :--------------------- |
| `GET`    | `/`       | Obtiene todos los coches del usuario. | **Sí**                 |
| `POST`   | `/`       | Crea un nuevo coche para el usuario (400 si los datos no son válidos). | **Sí**                 |
| `GET`    | `/:carId` | Obtiene los detalles de un coche.   | **Sí**                 |
| `PATCH`  | `/:carId` | Actualiza un coche (400 si los datos no son válidos). | **Sí**                 |
| `DELETE` | `/:carId` | Elimina un coche.                   | **Sí**                 |

## Modelos de Datos

### User

-   `username`: `String`, requerido y único (se quitan los espacios de los extremos). El login es por `username`.
-   `email`: `String`, requerido y único; se guarda en minúsculas.
-   `password`: `String`, requerido (se guarda el hash de bcrypt).
-   `role`: `String`, enum (`user`, `admin`), por defecto `user`. El registro siempre crea usuarios `user`.
-   `favoritos`: `[ObjectId]`, referencia al modelo `Calles`.
-   `timestamps`: `true`.

### Calles

-   `name`: `String`, requerido.
-   `numAparcamientos`: `Number`, requerido, entero mayor o igual que `0`.
-   `ocupadosExternos`: `Number`, opcional, entero mayor o igual que `0`. Plazas ocupadas por coches que no usan la app; lo ajusta el admin con `PATCH /api/calle/:calleId`.
-   `coches`: `[ObjectId]`, referencia al modelo `Cars` (coches aparcados en la calle).
-   `positionMarker`: `[Number]`.

`numOcupados` y `numLibres` no se guardan: se calculan al leer la calle y se envían en sus respuestas JSON.

-   `numOcupados` = número de `coches` + `ocupadosExternos`.
-   `numLibres` = `numAparcamientos` − `numOcupados` (nunca menos de `0`).

Si la API recibe `numOcupados` o `numLibres`, los ignora. En calles antiguas sin `ocupadosExternos`, se usa como ajuste el `numOcupados` que tuvieran guardado.

### Eventos

Avisos de los vecinos, inmutables ([ADR 0004](docs/adr/0004-avisos-como-eventos.md), [datos](docs/features/aparcamiento/data.md)).

-   `calle`: `ObjectId`, referencia a `Calles`, requerida.
-   `tipo`: `String`, enum (`aparcado`, `hueco_libre`, `huecos_vistos`, `habia_sitio`, `no_habia_sitio`).
-   `valor`: `String`, enum (`ninguno`, `pocos`, `varios`); obligatorio en `huecos_vistos` y prohibido en los demás.
-   `usuario`: `ObjectId`, referencia a `User` (quien hace la petición).
-   `fuente`: `String`, enum (`vecino`, `gorrilla`, `admin`, `estimacion`, `camara`), por defecto `vecino`.
-   `fecha`: `Date`, por defecto el momento de la petición.
-   Índice `{ calle: 1, fecha: -1 }`.

### Cars

-   `modelo`: `String`, requerido.
-   `matricula`: `String`, requerida.
-   `color`: `String`.
-   `owner`: `ObjectId`, referencia al modelo `User` (el usuario que lo crea).
-   `parkVersion`: `Number`, de uso interno (bloqueo de las transacciones al aparcar); nunca se envía al cliente.
-   `timestamps`: `true`.

### Datos no válidos (400)

Al crear o editar una calle o un coche (`POST`/`PATCH` de `/api/calle` y `/api/car`), si los datos no cumplen el modelo la API responde `400` con `{ errorMessage }` y no guarda nada. Al editar, los campos que no se envían no cambian.

| Caso                                                  | `errorMessage`                                                             |
| :---------------------------------------------------- | :------------------------------------------------------------------------- |
| Calle sin `name` (o vacío)                            | `El nombre de la calle es obligatorio`                                     |
| Calle sin `numAparcamientos` (o `null`)               | `El número de aparcamientos es obligatorio`                                |
| `numAparcamientos` negativo, decimal o no numérico    | `El número de aparcamientos debe ser un número entero mayor o igual que 0` |
| Coche sin `modelo` (o vacío)                          | `El modelo es obligatorio`                                                 |
| Coche sin `matricula` (o vacía)                       | `La matrícula es obligatoria`                                              |
| Otro campo con un tipo equivocado (p. ej. un objeto en `color`) | `Formato de datos no válido`                                       |
| Aviso con otro `tipo` (`POST /api/calle/:calleId/eventos`) | `El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio` |
| `huecos_vistos` sin `valor`                           | `Indica cuántos huecos viste: ninguno, pocos o varios`                     |
| `valor` desconocido o que no es texto                 | `El valor debe ser ninguno, pocos o varios`                                |
| `valor` en `habia_sitio` / `no_habia_sitio`           | `Solo los eventos huecos_vistos llevan valor`                              |

Si fallan varios campos a la vez, los mensajes van juntos separados por `. `.

### Respuesta del mapa público (`GET /api/calle/publico`)

```json
[
  {
    "_id": "…",
    "name": "Feria",
    "positionMarker": [37.4, -5.98],
    "disponibilidad": { "nivel": "1", "tipo": "hueco_avisado", "minutos": 4 },
    "historico": { "categoria": "a_veces", "llegadas": 3 }
  }
]
```

`disponibilidad` es una de `{nivel:"1", tipo:"hueco_avisado", minutos}`, `{nivel:"1b", tipo:"huecos_vistos", valor, minutos}`, `{nivel:"2", tipo:"historico", categoria, llegadas}` o `{nivel:"3", tipo:"sin_datos"}`; `historico` es `{categoria, llegadas}` o `null`. Reglas y límites por usuario: [disponibilidad.md](docs/features/calles/disponibilidad.md). Qué datos son públicos: [clasificación de datos](docs/security/data-classification.md).

En el registro (`POST /api/auth/signup`), un `username` o `email` ya usado responde `409` con `El nombre de usuario o el email ya están en uso.`, también si llegan dos registros iguales a la vez.

## Middlewares

-   `isAuthenticated`: Verifica la validez del token JWT. Protege las rutas que requieren que un usuario esté autenticado.
-   `isAdmin`: Comprueba si el usuario autenticado tiene el rol de `admin`. Se usa para proteger rutas de acceso restringido.
## Mantenimiento

### Demo de la Macarena

Usa una base nueva y exclusiva para la demo, nunca la del barrio. Con la réplica local en marcha, ejecuta desde el directorio del servidor:

```bash
export MONGODB_URI='mongodb://127.0.0.1:27017/macarena-demo?directConnection=true'
npm run seed:demo
npm run dev
```

El script requiere que el nombre de la base termine en `-demo`; si no, sale con código 1 antes de conectar. No lee `env/.env`. La API debe usar la misma URI de demo en esa terminal.

Comprueba `GET /api/calle/publico`: verás Feria, Relator, San Luis, Parras, Castellar y Bustos Tavera con capacidades ficticias (no públicas). Los avisos sintéticos de Feria y Relator caducan en el mapa a los 15 minutos. No se crean cuentas. Ejecuta el script una sola vez por base: añade datos sin borrar los anteriores y repetirlo duplica las calles.

### Limpiar coches fantasma

Antes, borrar un coche (`DELETE /api/car/:carId`) no lo sacaba de las calles donde estaba aparcado, así que su plaza quedaba ocupada para siempre. Ahora se saca al borrarlo; este script limpia los que quedaron de antes. Usa `MONGODB_URI` de `env/.env` o, si no existe, el MongoDB local de Docker. Requiere Node 22.9 o superior (`--env-file-if-exists`).

-   `npm run clean:phantom-cars`: solo muestra qué calles tienen coches que ya no existen. No cambia nada.
-   `npm run clean:phantom-cars -- --apply`: quita esos coches de las calles.

Se puede ejecutar varias veces: si no queda nada que limpiar, no cambia nada.

### Usuarios duplicados

El servidor solo empieza a aceptar peticiones cuando la base de datos está conectada y tiene sus índices, entre ellos el índice único de `username` y el de `email`. Si una base de datos antigua tiene dos usuarios con el mismo `username` (antes no era único), MongoDB no puede crear el índice: el servidor termina con código 1 y el mensaje `No se puede crear el índice único: hay usuarios duplicados`. No borra ni cambia nada.

Para ver los duplicados (en `mongosh`, sobre la base de datos de la API):

```js
db.users.aggregate([
  { $group: { _id: "$username", ids: { $push: "$_id" }, emails: { $push: "$email" }, n: { $sum: 1 } } },
  { $match: { n: { $gt: 1 } } }
])
```

Cambia el `username` de todas las cuentas repetidas menos una (por ejemplo `db.users.updateOne({ _id: ObjectId("...") }, { $set: { username: "maria2" } })`) y avisa a esas personas de su nuevo nombre de usuario. Así no se borra ninguna cuenta ni cambian sus ids (coches y favoritos siguen enlazados). Después, arranca el servidor de nuevo.

## Tests

Tests de integración de la API con **Vitest** y **Supertest**. Cada archivo de tests levanta un MongoDB temporal en memoria (`mongodb-memory-server`) como réplica de un nodo, para que funcionen las transacciones, así que no hace falta Docker ni se tocan los datos reales. La primera ejecución descarga el binario de MongoDB.

-   `npm test`: Vitest en modo watch.
-   `npm run test:run`: ejecuta la suite una vez.

Los tests están en `tests/` y fijan el comportamiento actual de la API. Los casos marcados como `Current behavior (pinned)` documentan comportamientos que probablemente sean bugs y se corregirán aparte.
