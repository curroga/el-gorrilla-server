const express = require("express");
// registro de peticiones en la terminal
const logger = require("morgan");
const cookieParser = require("cookie-parser");
const cors = require("cors");

const FRONTEND_URL = process.env.ORIGIN || "http://localhost:3000";

// Middleware configuration
module.exports = (app) => {
  // el servidor se despliega detrás de un proxy
  app.set("trust proxy", 1);

  // solo se aceptan peticiones del frontend (ORIGIN)
  app.use(
    cors({
      origin: [FRONTEND_URL]
    })
  );

  app.use(logger("dev"));

  // para leer el body de las peticiones
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(cookieParser());
};
