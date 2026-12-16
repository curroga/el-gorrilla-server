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
| `POST` | `/signup` | Registra un nuevo usuario.             | No                     |
| `POST` | `/login`  | Inicia sesión y devuelve un token JWT. | No                     |
| `GET`  | `/verify` | Verifica el token del usuario.         | **Sí**                 |

### Calles (`/api/calle`)

| Método   | Ruta                        | Descripción                                | Requiere Autenticación | Solo Admin |
| :------- | :-------------------------- | :----------------------------------------- | :--------------------- | :--------- |
| `GET`    | `/`                         | Obtiene todas las calles.                  | **Sí**                 | No         |
| `POST`   | `/`                         | Crea una nueva calle.                      | **Sí**                 | **Sí**     |
| `GET`    | `/:calleId`                 | Obtiene los detalles de una calle.         | **Sí**                 | No         |
| `PATCH`  | `/:calleId`                 | Actualiza una calle.                       | **Sí**                 | **Sí**     |
| `DELETE` | `/:calleId`                 | Elimina una calle.                         | **Sí**                 | **Sí**     |
| `GET`    | `/favoritos`                | Obtiene las calles favoritas del usuario.  | **Sí**                 | No         |
| `POST`   | `/favoritos/:calleId`       | Añade una calle a favoritos.               | **Sí**                 | No         |
| `DELETE` | `/favoritos/:calleId`       | Elimina una calle de favoritos.            | **Sí**                 | No         |
| `POST`   | `/:calleId/coches/:cocheId` | Aparca un coche propio en la calle; si estaba en otra, lo mueve. Solo el dueño. | **Sí**                 | No         |
| `DELETE` | `/:calleId/coches/:cocheId` | Quita un coche de una calle (liberar). El dueño o un admin.     | **Sí**                 | No         |

### Coches (`/api/car`)

| Método   | Ruta      | Descripción                         | Requiere Autenticación |
| :------- | :-------- | :---------------------------------- | :--------------------- |
| `GET`    | `/`       | Obtiene todos los coches del usuario. | **Sí**                 |
| `POST`   | `/`       | Crea un nuevo coche para el usuario.  | **Sí**                 |
| `GET`    | `/:carId` | Obtiene los detalles de un coche.   | **Sí**                 |
| `PATCH`  | `/:carId` | Actualiza un coche.                 | **Sí**                 |
| `DELETE` | `/:carId` | Elimina un coche.                   | **Sí**                 |

## Modelos de Datos

### User

-   `username`: `String`, único y requerido.
-   `email`: `String`, único y requerido.
-   `password`: `String`, requerido.
-   `role`: `String`, enum (`user`, `admin`), por defecto `user`.
-   `favoritos`: `[ObjectId]`, referencia al modelo `Calles`.

### Calles

-   `name`: `String`, requerido.
-   `numAparcamientos`: `Number`, requerido.
-   `numOcupados`: `Number`, por defecto `0`.
-   `numLibres`: `Number`, por defecto `0`.
-   `coches`: `[ObjectId]`, referencia al modelo `Cars`.
-   `positionMarker`: `[Number]`.

### Cars

-   `modelo`: `String`, requerido.
-   `matricula`: `String`, requerida.
-   `color`: `String`.
-   `owner`: `ObjectId`, referencia al modelo `User`.
-   `timestamps`: `true`.

## Middlewares

-   `isAuthenticated`: Verifica la validez del token JWT. Protege las rutas que requieren que un usuario esté autenticado.
-   `isAdmin`: Comprueba si el usuario autenticado tiene el rol de `admin`. Se usa para proteger rutas de acceso restringido.
## Mantenimiento

### Limpiar coches fantasma

Antes, borrar un coche (`DELETE /api/car/:carId`) no lo sacaba de las calles donde estaba aparcado, así que su plaza quedaba ocupada para siempre. Ahora se saca al borrarlo; este script limpia los que quedaron de antes. Usa `MONGODB_URI` de `env/.env` o, si no existe, el MongoDB local de Docker. Requiere Node 22.9 o superior (`--env-file-if-exists`).

-   `npm run clean:phantom-cars`: solo muestra qué calles tienen coches que ya no existen. No cambia nada.
-   `npm run clean:phantom-cars -- --apply`: quita esos coches de las calles.

Se puede ejecutar varias veces: si no queda nada que limpiar, no cambia nada.

## Tests

Tests de integración de la API con **Vitest** y **Supertest**. Cada archivo de tests levanta un MongoDB temporal en memoria (`mongodb-memory-server`) como réplica de un nodo, para que funcionen las transacciones, así que no hace falta Docker ni se tocan los datos reales. La primera ejecución descarga el binario de MongoDB.

-   `npm test`: Vitest en modo watch.
-   `npm run test:run`: ejecuta la suite una vez.

Los tests están en `tests/` y fijan el comportamiento actual de la API. Los casos marcados como `Current behavior (pinned)` documentan comportamientos que probablemente sean bugs y se corregirán aparte.
