const { CUSTOM_CAST_MESSAGES, FORMATO_NO_VALIDO_MSG } = require("../models/messages")

// mensaje para el cliente de un error de conversión de tipo: el propio del esquema
// si lo tiene, si no uno genérico (nunca el texto de Mongoose)
const castMessage = (err) => (CUSTOM_CAST_MESSAGES.has(err.message) ? err.message : FORMATO_NO_VALIDO_MSG)

module.exports = (app) => {
  app.use((req, res, next) => {
    // this middleware runs whenever requested page is not available
    res.status(404).json({ message: "This route does not exist" });
  });

  app.use((err, req, res, next) => {
    // whenever you call next(err), this middleware will handle the error
    // always logs the error
    console.error("ERROR", req.method, req.path, err);

    if(err.name === "UnauthorizedError"){
      res.status(401).json({errorMessage: "Token no valido o no hay token"})
      return;
    }

    // un id con formato inválido en la URL no puede existir: 404
    if (err.name === "CastError" && err.path === "_id" && !res.headersSent) {
      res.status(404).json({ errorMessage: "Recurso no encontrado" })
      return;
    }

    // datos que no cumplen el modelo al crear o editar (campo obligatorio, número no
    // válido, tipo equivocado...): 400 con los mensajes de validación del modelo
    if (err.name === "ValidationError" && !res.headersSent) {
      const messages = Object.values(err.errors).map((e) => (e.name === "CastError" ? castMessage(e) : e.message))
      res.status(400).json({ errorMessage: [...new Set(messages)].join(". ") })
      return;
    }

    // al editar, un valor que no se puede convertir llega como CastError suelto:
    // 400 solo si el campo tiene mensaje propio (lista explícita en models/messages.js);
    // los demás siguen como antes
    if (err.name === "CastError" && err.path !== "_id" && CUSTOM_CAST_MESSAGES.has(err.message) && !res.headersSent) {
      res.status(400).json({ errorMessage: err.message })
      return;
    }

    // only render if the error ocurred before sending the response
    if (!res.headersSent) {
      res
        .status(500)
        .json({
          message: "Internal server error. Check the server console",
        });
    }
  });
};
