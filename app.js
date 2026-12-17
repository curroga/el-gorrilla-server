// conecta con la base de datos
require("./db");

const express = require("express");

const app = express();

// middlewares globales (CORS, logger, body parsers, cookies)
require("./config")(app);

const indexRoutes = require("./routes/index.routes");
app.use("/api", indexRoutes);

// rutas que no existen (404) y manejador central de errores
require("./error-handling")(app);

module.exports = app;
