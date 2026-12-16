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

    // datos que no cumplen el modelo (campo obligatorio, número no válido...): 400
    // con los mensajes de validación del modelo
    if (err.name === "ValidationError" && !res.headersSent) {
      const messages = [...new Set(Object.values(err.errors).map((e) => e.message))]
      res.status(400).json({ errorMessage: messages.join(". ") })
      return;
    }

    // un valor que no se puede convertir al tipo del campo (p. ej. texto en un
    // número) al editar: 400 con el mensaje del modelo. Solo los campos con un
    // mensaje propio (opción `cast` del esquema); el mensaje por defecto de
    // Mongoose empieza por "Cast to" y esos errores siguen como antes
    if (err.name === "CastError" && err.path !== "_id" && !String(err.message).startsWith("Cast to") && !res.headersSent) {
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
