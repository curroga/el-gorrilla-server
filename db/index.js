// ℹ️ package responsible to make the connection with mongodb
// https://www.npmjs.com/package/mongoose
const mongoose = require("mongoose");

// ℹ️ Sets the MongoDB URI for our app to have access to it (MONGODB_URI or the local Docker setup)
const MONGO_URI = require("./uri");

const User = require("../models/User.model");
const Calles = require("../models/Calles.model");
const Cars = require("../models/Cars.models");
const Eventos = require("../models/Eventos.model");

// Promesa que se cumple cuando la base de datos está lista: conectada y con los
// índices creados. El índice único de username/email es el que impide guardar dos
// usuarios iguales si llegan dos registros a la vez, así que server.js no empieza
// a escuchar hasta que esto termina (y se detiene si falla).
const ready = mongoose.connect(MONGO_URI).then(async (x) => {
  const dbName = x.connections[0].name;
  console.log(`Connected to Mongo! Database name: "${dbName}"`);
  await Promise.all([User.init(), Calles.init(), Cars.init(), Eventos.init()]);
});

ready.catch((err) => {
  console.error("Error connecting to mongo: ", err);
  // una base de datos con usuarios repetidos (guardados antes de que username fuera
  // único) no deja crear el índice: se explica qué hacer en vez de solo el código
  if (err.code === 11000) {
    console.error(
      "No se puede crear el índice único: hay usuarios duplicados (mismo username o email). " +
        "No se ha borrado ni cambiado nada. Consulta \"Usuarios duplicados\" en el README."
    );
  }
});

module.exports = ready;
