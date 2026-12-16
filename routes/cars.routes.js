const router = require("express").Router();
const mongoose = require("mongoose");
const Cars = require("../models/Cars.models")
const Calles = require("../models/Calles.model")

const {isAuthenticated} = require("../middlewares/auth.middlewares.js");

// GET "/api/car" => enviar el modelo de todos los coches
router.get("/", isAuthenticated, async (req, res, next) => {

  try {
    //1. buscar en la base de datos todas los coches  
    const response = await Cars.find({owner: req.payload._id})
    
    //2. enviarlas al cliente 
    res.status(200).json(response)  
  } catch (error) {
    next(error)
  }
})

// POST "/api/car" => recibe detalles de un nuevo coche y lo crea en la BD
router.post("/", isAuthenticated, async (req, res, next) => {
  

  // recopilar la info del cliente (Postman)
    
  const { modelo, matricula, color } = req.body

  const newCoche = {
    modelo,
    matricula,
    color,
    owner: req.payload._id 
  }

  try {
    // usar la informacion para crear
    await Cars.create(newCoche)
    res.status(201).json("Coche creado en la BD")
    return;
    
  } catch (error) {
    next(error)
  }

})

// GET "/api/car/:carId" => enviar todos los detalles de un coche por su Id
router.get("/:carId", isAuthenticated, async (req, res, next) => {
  const {carId} = req.params
  try {
    //1. buscar un documento por su Id
    const response = await Cars.findById(carId)
    //2. solo el dueño puede ver el coche (si no existe o es ajeno, 404)
    if (!response || response.owner.toString() !== req.payload._id) {
      res.status(404).json("Coche no encontrado")
      return;
    }
    //3. enviar el documento al cliente
    res.status(200).json(response)

  } catch (error) {
   next(error) 
  }
})

// DELETE "/api/car/:carId" => borrar un documento de Coche de la BD por su Id
router.delete("/:carId", isAuthenticated, async (req, res, next) => {
  const { carId } = req.params
  try {
    // en una transacción: el coche se borra y se saca de las calles a la vez.
    // Como aparcar también escribe el coche, un aparcamiento simultáneo choca con
    // este borrado y se reintenta: o aparca antes (y aquí se saca) o ve que el
    // coche ya no existe (404). Nunca queda en una calle un coche que no existe
    const deleted = await mongoose.connection.transaction(async (session) => {
      //1. solo el dueño puede borrar el coche
      const car = await Cars.findOneAndDelete({ _id: carId, owner: req.payload._id }, { session })
      if (!car) {
        return false
      }
      //2. sacar el coche de las calles donde esté aparcado para que su plaza quede libre
      await Calles.updateMany({ coches: carId }, { $pull: { coches: carId } }, { session })
      return true
    })
    if (!deleted) {
      res.status(404).json("Coche no encontrado")
      return;
    }
    //3. enviar respuesta al FE
    res.status(200).json("Coche borrado")
  } catch (error) {
    next(error)
  }
})

// Patch "/api/car/:carId" => editar un documento de Coche de la Bd por su Id
router.patch("/:carId", isAuthenticated, async (req, res, next) => {
  const { carId } = req.params
  const { modelo, matricula, color } = req.body

  const carUpdate = {
    modelo,
    matricula,
    color
  }
  try {
    //1. solo el dueño puede editar el coche
    const car = await Cars.findById(carId)
    if (!car || car.owner.toString() !== req.payload._id) {
      res.status(404).json("Coche no encontrado")
      return;
    }
    // runValidators: los mismos requisitos del modelo que al crear (400 si no
    // se cumplen). Los campos que no llegan (undefined) no se tocan.
    await Cars.findByIdAndUpdate(carId, carUpdate, { runValidators: true })

    res.status(200).json("Coche actualizado")
    
  } catch (error) {
    next(error)
  }
})

module.exports = router