const app = require("./app");
const dbReady = require("./db");

// ℹ️ Sets the PORT for our app to have access to it. If no env has been set, we hard code it to 5005
const PORT = process.env.PORT || 5005;

// Solo se aceptan peticiones con la base de datos lista (conectada y con los
// índices únicos creados); si no se puede preparar, el proceso termina con error.
dbReady
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server listening on http://localhost:${PORT}`);
    });
  })
  .catch(() => {
    process.exit(1);
  });
