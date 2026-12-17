---
title: Autenticación — flujos
owner: curroga
sources:
  - routes/auth.routes.js
  - middlewares/auth.middlewares.js
  - error-handling/index.js
  - models/User.model.js
verified: 5b04d6c
status: current
---

# Flujos de autenticación

Los cuerpos de respuesta citados son los exactos del código y de los tests (`tests/auth.test.mjs`). La lista de endpoints está en [Endpoints de la API](../../../Readme.md#endpoints-de-la-api).

## Registro (`POST /api/auth/signup`)

```mermaid
sequenceDiagram
    autonumber
    actor V as Visitante
    participant R as auth.routes.js signup
    participant B as bcryptjs
    participant DB as MongoDB users
    V->>R: POST /api/auth/signup {username, email, password}
    alt falta un campo
        R-->>V: 400 "Debe llenar todos los campos"
    else algún campo no es texto
        R-->>V: 400 "Formato de datos no válido"
    else contraseña débil o email mal formado
        R-->>V: 400 mensaje de la validación
    else datos válidos
        R->>DB: findOne($or username / email)
        alt ya existe
            R-->>V: 409 "El nombre de usuario o el email ya están en uso."
        else no existe
            R->>B: genSalt(12) + hash(password)
            R->>DB: create {username, email, password: hash}
            alt registro simultáneo: índice único (error 11000)
                DB-->>R: E11000
                R-->>V: 409 mismo mensaje
            else creado (role por defecto "user")
                R-->>V: 201 "Usuario registrado correctamente"
            end
        end
    end
```

- El `role` del body se ignora (`routes/auth.routes.js:POST /signup` solo pasa `username`, `email`, `password`).
- La comprobación previa (`findOne`) no basta ante dos registros a la vez; el índice único resuelve la carrera (tests "two simultaneous signups with the same username" y "parallel signups with the same email (any case)").
- Cualquier otro error va a `next(error)` y el manejador central responde `500` (`error-handling/index.js`).

## Inicio de sesión (`POST /api/auth/login`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant R as auth.routes.js login
    participant DB as MongoDB users
    participant J as jsonwebtoken
    U->>R: POST /api/auth/login {username, password}
    alt falta un campo
        R-->>U: 400 "Debe llenar todos los campos"
    else algún campo no es texto
        R-->>U: 400 "Formato de datos no válido"
    else
        R->>DB: findOne({username})
        alt no existe o bcrypt.compare falla
            R-->>U: 401 "Credenciales no validas"
        else credenciales correctas
            R->>J: sign({_id, username, email, role}, TOKEN_SECRET, HS256, 3h)
            R-->>U: 200 {authToken}
        end
    end
```

El handler no tiene `try/catch`: un fallo de la base de datos lo recoge Express 5 y lo envía al manejador central, que responde `500` (`error-handling/index.js`). No hay límite de intentos de login en el código: TBD (owner: curroga).

## Petición protegida (`isAuthenticated` + `isAdmin`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant M as isAuthenticated
    participant A as isAdmin
    participant H as Handler de la ruta
    participant E as error-handling
    U->>M: Authorization: Bearer token
    alt sin cabecera, tipo distinto de Bearer, firma o caducidad inválidas
        M->>E: UnauthorizedError
        E-->>U: 401 "Token no valido o no hay token"
    else token válido
        M->>M: req.payload = payload del token
        opt ruta solo admin
            M->>A: next()
            alt req.payload.role distinto de "admin"
                A-->>U: 403 "No eres Admin"
            end
        end
        M->>H: next() con req.payload
        H-->>U: respuesta de la ruta
    end
```

`GET /api/auth/verify` es este mismo flujo sin `isAdmin`: el handler responde `200` con `req.payload` (incluye `iat` y `exp`).

## Reintentos e idempotencia

- Registro: no idempotente; repetirlo responde `409`.
- Login: cada llamada emite un token nuevo; los anteriores siguen siendo válidos hasta caducar (no hay lista de revocación en el código).
