const router = require("express").Router();
const mongoose = require("mongoose");
const Calles = require("../models/Calles.model");
const User = require("../models/User.model");
const Cars = require("../models/Cars.models")
const {isAuthenticated, isAdmin} = require("../middlewares/auth.middlewares.js");


// GET "/api/calle" => enviar los titulos de todas las calles
router.get("/", isAuthenticated, async (req, res, next) => {
  
  try {
    
    //1. buscar en la base de datos todas las calles
    const response = await Calles.find().populate("coches")
    
    //2. enviarlos al cliente (postman)
    res.status(200).json(response)
    
  } catch (error) {
    next(error)
  }
})
// router.get("/favoritos", async (req, res, next) => {
//   res.status(200).json("entrando en la ruta de favoritos")
// })
// GET "/calle/favoritos"
router.get("/favoritos", isAuthenticated, async (req, res, next) => {
  const userId = req.payload._id
  
  try {
    const user = await User.findById(userId).populate("favoritos");
    const response = await Calles.find({ _id: { $in: user.favoritos } });
    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
  
});

// POST "/api/calle" => recibe detalles de una nueva calle y lo crea en la DB
router.post("/", isAuthenticated, isAdmin, async (req, res, next) => {
  

  // recopilar la informacion del client (postman)
  
  const { name, numAparcamientos, positionMarker } = req.body

  const newCalle = {
    name,
    numAparcamientos,
    positionMarker    
    // positionMarker: JSON.parse(positionMarker) //! cuando haga pruebas, en el FE coloco solo positionMarker(sin el JSON.PARSE)
  }
  // usar la informacion para crear 
  try {

    await Calles.create(newCalle)
    res.status(201).json("todo bien, creada la calle en la DB")
    return;
    
  } catch (error) {
    next(error)
  }
})

// GET "/api/calle/:calleId" => enviar todos los detalles de una calle por su Id
router.get("/:calleId", isAuthenticated, async (req, res, next) => {

  const { calleId } = req.params

  try {

    // 1. buscar un documento de Calle por su Id
    const response = await Calles.findById(calleId).populate("coches")
    if (!response) {
      res.status(404).json("Calle no encontrada")
      return;
    }

    // 2. enviar el documento al cliente
    res.status(200).json(response)
    
  } catch (error) {
    next(error)    
  }

})

//DELETE "/api/calle/:calleId" borrar un documento de Calle de la BD por su id
router.delete("/:calleId", isAuthenticated, isAdmin, async (req, res, next) => {
  const { calleId } = req.params
  try {
    // borrar el documento por su id
    const deleted = await Calles.findByIdAndDelete(calleId)
    if (!deleted) {
      res.status(404).json("Calle no encontrada")
      return;
    }

    // enviar repuesta al FE(Front End)
    res.status(200).json("todo bien, documento borrado")
    
  } catch (error) {
    next(error)
  }
})

// Patch "/api/calle/:calleId" =>editar un documento de Calle de la BD por su id

router.patch("/:calleId", isAuthenticated, isAdmin, async (req, res, next) => {
  // buscar los cambios a editar del documento
  const { calleId } = req.params
  // numOcupados y numLibres se calculan, no se aceptan del cliente
  const { name, numAparcamientos, ocupadosExternos, positionMarker } = req.body

  const calleUpdates = {
    name,
    numAparcamientos,
    positionMarker    
    //!positionMarker: JSON.parse(positionMarker)    
  }

  // el ajuste del admin es opcional; si llega, debe ser un entero >= 0
  // (el formulario lo envía como texto, por eso se convierte)
  if (ocupadosExternos !== undefined) {
    const esEntero =
      (typeof ocupadosExternos === "number" && Number.isInteger(ocupadosExternos) && ocupadosExternos >= 0) ||
      (typeof ocupadosExternos === "string" && /^\d+$/.test(ocupadosExternos.trim()))
    const value = Number(ocupadosExternos)
    if (!esEntero) {
      res.status(400).json({ errorMessage: "ocupadosExternos debe ser un número entero mayor o igual que 0" })
      return;
    }
    calleUpdates.ocupadosExternos = value
  }

  try {
    // editar el documento por su id
    // runValidators: los mismos requisitos del modelo que al crear (400 si no
    // se cumplen). Los campos que no llegan (undefined) no se tocan.
    const updated = await Calles.findByIdAndUpdate(calleId, calleUpdates, { runValidators: true })
    if (!updated) {
      res.status(404).json("Calle no encontrada")
      return;
    }
      
    // enviar mensaje de "todo bien" al FE
    res.status(200).json("todo bien, documento actualizado")
    
  } catch (error) {
    next(error)    
  }

})

// rutas para crear una lista de favoritos

// POST "/api/calle/favoritos/:calleId" añadir una calle favorita 
router.post("/favoritos/:calleId", isAuthenticated, async (req, res, next) => {
  const { calleId } = req.params;
  const userId = req.payload._id;

  try {
    // $addToSet previene duplicados, es más robusto que $push aquí.
    await User.findByIdAndUpdate(userId, { $addToSet: { favoritos: calleId } });
    res.status(200).json({ message: "Calle añadida a favoritos" });
  } catch (error) {
    next(error);
  }
});

// DELETE "/api/calle/favoritos/:calleId" borrar una calle favorita
router.delete("/favoritos/:calleId", isAuthenticated, async (req, res, next) => {
  const { calleId } = req.params;
  const userId = req.payload._id;

  try {
    await User.findByIdAndUpdate(userId, { $pull: { favoritos: calleId } });
    res.status(200).json({ message: "Calle eliminada de favoritos" });
  } catch (error) {
    next(error);
  }
});

// POST "/api/calle/:calleId/coches/:cocheId" => ruta para añadir un coche a la calle
router.post("/:calleId/coches/:cocheId", isAuthenticated, async (req, res, next) => {
  const { calleId, cocheId  } = req.params
  
  try {
    // Todo el aparcamiento (o movimiento) va en una transacción: o se aplica
    // entero o no se aplica nada. withTransaction la reintenta si choca con otra.
    // transaction() devuelve lo que devuelve la función (driver de MongoDB 6 o superior).
    const result = await mongoose.connection.transaction(async (session) => {
      // solo se puede aparcar un coche propio que exista. Además se escribe el
      // coche (parkVersion) para que dos aparcamientos del mismo coche, o un
      // aparcamiento y el borrado del coche, choquen y se ejecuten uno tras otro
      const coche = await Cars.findOneAndUpdate(
        { _id: cocheId, owner: req.payload._id },
        { $inc: { parkVersion: 1 } },
        { session, timestamps: false }
      )
      if (!coche) {
        return { status: 404, body: "Coche no encontrado" }
      }

      // solo se aparca si el coche ya está en la calle o queda alguna plaza libre;
      // la condición va en la misma operación para que dos peticiones a la vez
      // no puedan ocupar la última plaza dos veces
      const calle = await Calles.findOneAndUpdate(
        {
          _id: calleId,
          $or: [
            { coches: cocheId },
            {
              $expr: {
                $lt: [
                  {
                    $add: [
                      { $size: { $ifNull: ["$coches", []] } },
                      // ajuste del admin; en calles antiguas, el numOcupados guardado.
                      // Solo cuenta un entero >= 0 (misma regla que el modelo).
                      {
                        $let: {
                          vars: { ajuste: { $ifNull: ["$ocupadosExternos", { $ifNull: ["$numOcupados", 0] }] } },
                          in: {
                            $cond: [
                              {
                                $and: [
                                  { $isNumber: "$$ajuste" },
                                  { $gte: ["$$ajuste", 0] },
                                  { $eq: ["$$ajuste", { $trunc: "$$ajuste" }] }
                                ]
                              },
                              "$$ajuste",
                              0
                            ]
                          }
                        }
                      }
                    ]
                  },
                  { $ifNull: ["$numAparcamientos", 0] }
                ]
              }
            }
          ]
        },
        { $addToSet: { coches: cocheId } },
        { session }
      )
      if (!calle) {
        if (await Calles.exists({ _id: calleId }).session(session)) {
          return { status: 409, body: { errorMessage: "No hay plazas libres" } }
        }
        return { status: 404, body: "Calle no encontrada" }
      }

      // si el coche estaba aparcado en otra calle, se mueve: se quita de las demás
      await Calles.updateMany(
        { _id: { $ne: calleId }, coches: cocheId },
        { $pull: { coches: cocheId } },
        { session }
      )
      return { status: 200, body: { message: "Coche añadido a la calle" } }
    })

    res.status(result.status).json(result.body)
  } catch (error) {
    next(error)
  }
})

// DELETE "/api/calle/:calleId/coches/:cocheId" => ruta para quitar un coche de la calle
router.delete("/:calleId/coches/:cocheId", isAuthenticated, async (req, res, next) => {
  const { calleId, cocheId  } = req.params

  try {    
    // solo el dueño del coche o un admin pueden quitarlo; el admin también
    // puede quitar el id de un coche que ya no existe
    // un id con formato inválido no puede ser de ningún coche (ni siquiera para el admin)
    if (!mongoose.isValidObjectId(cocheId)) {
      res.status(404).json("Coche no encontrado")
      return;
    }
    if (req.payload.role !== "admin") {
      const coche = await Cars.exists({ _id: cocheId, owner: req.payload._id })
      if (!coche) {
        res.status(404).json("Coche no encontrado")
        return;
      }
    }

    const calle = await Calles.findByIdAndUpdate(calleId, { $pull: { coches: cocheId } })
    if (!calle) {
      res.status(404).json("Calle no encontrada")
      return;
    }

    res.status(200).json({ message: "Coche quitado de la calle" })
    
  } catch (error) {
    next(error)
  }
})

module.exports = router