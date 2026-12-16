# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- `npm install` - Install dependencies
- `npm run dev` - Start development server with file watching (uses --watch --env-file=env/.env)
- `npm start` - Start production server (uses --env-file=env/.env)

## Architecture Overview

This is a Node.js/Express.js REST API for "El Gorrilla", a parking spot finder application.

### Core Structure

- **Entry Point**: `server.js` waits for `db/index.js` (connected and indexes built, so the unique username/email index is active) and then starts the Express app from `app.js`; it exits with code 1 if the database cannot be prepared
- **App Configuration**: `app.js` sets up the Express app, middleware, routes, and error handling
- **Database**: MongoDB connection configured in `db/index.js` 
- **Middleware**: Global middleware in `config/index.js`, authentication middleware in `middlewares/auth.middlewares.js`

### Route Organization

All API routes are prefixed with `/api` and organized in `routes/`:
- `/api/auth` - Authentication (signup, login, verify)
- `/api/calle` - Street/parking management (admin and user operations)
- `/api/car` - User car management

### Data Models (Mongoose)

- **User**: username (required, unique, trimmed; login is by username), email (required, unique, lowercase), password (bcrypt hash), role (user/admin, default user), favoritos array
- **Calles**: name (required), numAparcamientos (required, integer >= 0), ocupadosExternos (optional integer >= 0, admin adjustment for cars outside the app), coches array, positionMarker. numOcupados and numLibres are NOT stored: they are virtuals computed from coches, ocupadosExternos and numAparcamientos (legacy streets without ocupadosExternos use their stored numOcupados as the adjustment)
- **Cars**: modelo (required), matricula (required), color, owner reference, parkVersion (internal transaction lock, `select: false`, never sent to the client)
- Invalid data on POST/PATCH of /api/calle and /api/car answers 400 `{ errorMessage }` with the schema's Spanish message (Mongoose ValidationError, and CastError with a custom `cast` message, mapped in `error-handling/index.js`). PATCH uses `runValidators: true`; omitted fields stay unchanged. A duplicate username/email on signup (including the E11000 of two simultaneous signups) answers 409.

### Authentication System

- JWT-based authentication using `express-jwt`
- Two middleware functions: `isAuthenticated` (verifies JWT) and `isAdmin` (checks admin role)
- Tokens expected in Authorization header as "Bearer <token>"
- Admin-only routes for street management operations

### Environment Configuration

- Uses Node.js `--env-file=env/.env` for environment variables
- Key variables: `TOKEN_SECRET`, `MONGODB_URI`, `ORIGIN` (CORS), `PORT`
- MongoDB must be a replica set: parking/moving a car (POST /api/calle/:calleId/coches/:cocheId) and deleting a car (DELETE /api/car/:carId) run in transactions. MongoDB Atlas already is one.
- Default fallback URI (`db/uri.js`) is the local Docker single-node replica set without auth: `mongodb://127.0.0.1:27017/el-gorrilla-server?directConnection=true`. Start it with `docker compose up -d` and wait until `docker compose ps` shows it healthy (the healthcheck runs `rs.initiate()` the first time).
- Tests (`npx vitest run`) use `MongoMemoryReplSet` (single node) from `mongodb-memory-server`, so no Docker is needed.

### Key Features

- Street/parking spot management with real-time occupancy tracking
- User favorites system for streets
- Car registration and parking/unparking operations
- Role-based access control (user vs admin)
- CORS configured for frontend integration

## Development Notes

- The codebase uses Spanish naming conventions (calles, coches, etc.)
- Error handling is centralized in `error-handling/index.js`
- Morgan logger for HTTP request logging in development
- Cookie parser and CORS middleware configured for frontend integration