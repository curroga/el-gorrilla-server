const router = require("express").Router();
const mongoose = require("mongoose");
const Calles = require("../models/Calles.model");
const User = require("../models/User.model");
const Cars = require("../models/Cars.models")
const Eventos = require("../models/Eventos.model")
const { TIPOS_DE_VECINO } = require("../models/Eventos.model")
const { TIPO_EVENTO_VECINO_MSG, VALOR_SOLO_HUECOS_MSG, AVISO_REPETIDO_MSG } = require("../models/messages")
const { calcularDisponibilidad, inicioVentanaEventos } = require("../services/disponibilidad")

// un usuario no puede repetir el mismo aviso en la misma calle hasta pasados estos minutos (S14)
const ESPERA_AVISO_REPETIDO_MIN = 10
const {isAuthenticated, isAdmin} = require("../middlewares/auth.middlewares.js");


// GET "/api/calle" => enviar los titulos de todas las calles
router.get("/", isAuthenticated, async (req, res, next) => {
  //1. buscar en la base de datos todas las calles
  const response = await Calles.find().populate("coches")

  //2. enviarlos al cliente
  res.status(200).json(response)
})

// GET "/api/calle/publico" => mapa público, SIN login (S7). Solo devuelve
// {_id, name, positionMarker, disponibilidad, historico} de cada calle: nunca
// coches, dueños, usuarios, ocupadosExternos, plazas ni favoritos.
// Va antes de "/:calleId" para que "publico" no se tome como un id.
router.get("/publico", async (req, res, next) => {
  const ahora = new Date()

  // lean y proyección: solo los campos públicos, sin virtuales (numOcupados/numLibres)
  const calles = await Calles.find({}, { name: 1, positionMarker: 1 }).lean()

  // UNA consulta para todas las calles, solo de la ventana que influye en el cálculo,
  // servida por el índice {calle, fecha}. Al filtrar por las calles que existen se
  // ignoran los eventos de calles borradas.
  const eventos = await Eventos.find(
    { calle: { $in: calles.map((c) => c._id) }, fecha: { $gt: inicioVentanaEventos(ahora), $lte: ahora } },
    { _id: 0, calle: 1, tipo: 1, valor: 1, usuario: 1, fecha: 1 }
  ).lean()

  const eventosPorCalle = new Map()
  for (const evento of eventos) {
    const id = String(evento.calle)
    if (!eventosPorCalle.has(id)) eventosPorCalle.set(id, [])
    eventosPorCalle.get(id).push(evento)
  }

  const response = calles.map((calle) => {
    const { disponibilidad, historico } = calcularDisponibilidad(eventosPorCalle.get(String(calle._id)) || [], ahora)
    return { _id: calle._id, name: calle.name, positionMarker: calle.positionMarker ?? [], disponibilidad, historico }
  })
  res.status(200).json(response)
})

// GET "/api/calle/favoritos" => las calles favoritas del usuario
router.get("/favoritos", isAuthenticated, async (req, res, next) => {
  const userId = req.payload._id

  const user = await User.findById(userId).populate("favoritos");
  const response = await Calles.find({ _id: { $in: user.favoritos } });
  res.status(200).json(response);
});

// POST "/api/calle" => recibe detalles de una nueva calle y lo crea en la DB
router.post("/", isAuthenticated, isAdmin, async (req, res, next) => {
  // recopilar la informacion del cliente
  const { name, numAparcamientos, positionMarker } = req.body

  const newCalle = {
    name,
    numAparcamientos,
    positionMarker
  }

  // usar la informacion para crear
  await Calles.create(newCalle)
  res.status(201).json("todo bien, creada la calle en la DB")
})

// GET "/api/calle/:calleId" => enviar todos los detalles de una calle por su Id
router.get("/:calleId", isAuthenticated, async (req, res, next) => {

  const { calleId } = req.params

  // 1. buscar un documento de Calle por su Id
  const response = await Calles.findById(calleId).populate("coches")
  if (!response) {
    res.status(404).json("Calle no encontrada")
    return;
  }

  // 2. enviar el documento al cliente
  res.status(200).json(response)
})

//DELETE "/api/calle/:calleId" borrar un documento de Calle de la BD por su id
router.delete("/:calleId", isAuthenticated, isAdmin, async (req, res, next) => {
  const { calleId } = req.params

  const deleted = await mongoose.connection.transaction(async (session) => {
    const calle = await Calles.findByIdAndDelete(calleId, { session })
    if (calle?.coches?.length) {
      await Cars.updateMany(
        { _id: { $in: calle.coches } },
        { $unset: { aparcadoDesde: 1 } },
        { session, timestamps: false }
      )
    }
    return calle
  })
  if (!deleted) {
    res.status(404).json("Calle no encontrada")
    return;
  }

  // enviar repuesta al FE(Front End)
  res.status(200).json("todo bien, documento borrado")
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
})

// rutas para crear una lista de favoritos

// POST "/api/calle/favoritos/:calleId" añadir una calle favorita 
router.post("/favoritos/:calleId", isAuthenticated, async (req, res, next) => {
  const { calleId } = req.params;
  const userId = req.payload._id;

  // $addToSet previene duplicados, es más robusto que $push aquí.
  await User.findByIdAndUpdate(userId, { $addToSet: { favoritos: calleId } });
  res.status(200).json({ message: "Calle añadida a favoritos" });
});

// DELETE "/api/calle/favoritos/:calleId" borrar una calle favorita
router.delete("/favoritos/:calleId", isAuthenticated, async (req, res, next) => {
  const { calleId } = req.params;
  const userId = req.payload._id;

  await User.findByIdAndUpdate(userId, { $pull: { favoritos: calleId } });
  res.status(200).json({ message: "Calle eliminada de favoritos" });
});

// POST "/api/calle/:calleId/coches/:cocheId" => ruta para añadir un coche a la calle
router.post("/:calleId/coches/:cocheId", isAuthenticated, async (req, res, next) => {
  const { calleId, cocheId  } = req.params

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

    // se aparca siempre, aunque la cuenta diga que la calle está llena: si el
    // vecino dice que ha aparcado es que había sitio (ADR 0004). numAparcamientos
    // queda solo como capacidad. Se lee la calle de antes del cambio para saber
    // si el coche ya estaba en ella.
    const calle = await Calles.findOneAndUpdate(
      { _id: calleId },
      { $addToSet: { coches: cocheId } },
      { session }
    )
    if (!calle) {
      return { status: 404, body: "Calle no encontrada" }
    }

    // volver a aparcar en la misma calle no es una llegada nueva: no se escribe evento
    const yaEstaba = (calle.coches || []).some((id) => id?.equals(cocheId))
    if (!yaEstaba) {
      const [evento] = await Eventos.create([{ calle: calleId, tipo: "aparcado", usuario: req.payload._id }], { session })
      await Cars.updateOne({ _id: cocheId }, { $set: { aparcadoDesde: evento.fecha } }, { session, timestamps: false })
    }

    // si el coche estaba aparcado en otra calle, se mueve: se quita de las demás
    await Calles.updateMany(
      { _id: { $ne: calleId }, coches: cocheId },
      { $pull: { coches: cocheId } },
      { session }
    )
    return { status: 200, body: { message: "Coche añadido a la calle" }, yaEstaba }
  })

  if (result.status === 200) {
    const cabecera = "X-Preguntar-Huecos"
    let preguntar = false
    if (!result.yaEstaba) {
      // S5: consultar los avisos después de confirmar el aparcamiento.
      try {
        preguntar = !(await Eventos.exists({
          calle: calleId,
          fecha: { $gt: new Date(Date.now() - 10 * 60 * 1000) },
          tipo: { $in: ["hueco_libre", "huecos_vistos"] }
        }))
      } catch {
        // La indicación es opcional; el aparcamiento ya se ha confirmado.
      }
    }
    res.set(cabecera, preguntar ? "si" : "no")
    res.append("Access-Control-Expose-Headers", cabecera)
  }

  res.status(result.status).json(result.body)
})

// DELETE "/api/calle/:calleId/coches/:cocheId" => ruta para quitar un coche de la calle
router.delete("/:calleId/coches/:cocheId", isAuthenticated, async (req, res, next) => {
  const { calleId, cocheId  } = req.params

  // solo el dueño del coche o un admin pueden quitarlo; el admin también
  // puede quitar el id de un coche que ya no existe
  // un id con formato inválido no puede ser de ningún coche (ni siquiera para el admin)
  if (!mongoose.isValidObjectId(cocheId)) {
    res.status(404).json("Coche no encontrado")
    return;
  }
  // solo el dueño avisa de un hueco libre; un admin quitando un coche ajeno es limpieza
  const esDueño = Boolean(await Cars.exists({ _id: cocheId, owner: req.payload._id }))
  // Cualquier aparición del parámetro (repetido, vacío u otro valor) exige al dueño: falla cerrado.
  const soloPropietario = Object.hasOwn(req.query, "soloPropietario")
  if (!esDueño && (soloPropietario || req.payload.role !== "admin")) {
    res.status(404).json("Coche no encontrado")
    return;
  }

  // quitar el coche y escribir el hueco_libre van juntos: o se aplican los dos o ninguno
  const calle = await mongoose.connection.transaction(async (session) => {
    // la calle de antes del cambio dice si el coche estaba de verdad en ella
    const antes = await Calles.findOneAndUpdate({ _id: calleId }, { $pull: { coches: cocheId } }, { session })
    const estaba = antes && (antes.coches || []).some((id) => id?.equals(cocheId))
    if (estaba) {
      await Cars.updateOne({ _id: cocheId }, { $unset: { aparcadoDesde: 1 } }, { session, timestamps: false })
    }
    if (estaba && esDueño) {
      await Eventos.create([{ calle: calleId, tipo: "hueco_libre", usuario: req.payload._id }], { session })
    }
    return antes
  })
  if (!calle) {
    res.status(404).json("Calle no encontrada")
    return;
  }

  res.status(200).json({ message: "Coche quitado de la calle" })
})

// POST "/api/calle/:calleId/eventos" => un vecino cuenta lo que vio en la calle
// (huecos_vistos con valor, habia_sitio, no_habia_sitio). aparcado y hueco_libre
// no se aceptan aquí: solo los escriben las rutas de aparcar y liberar.
router.post("/:calleId/eventos", isAuthenticated, async (req, res, next) => {
  const { calleId } = req.params
  const { tipo, valor } = req.body ?? {}

  // un id mal formado lanza CastError → 404 en el manejador de errores
  if (!(await Calles.exists({ _id: calleId }))) {
    res.status(404).json("Calle no encontrada")
    return;
  }

  if (!TIPOS_DE_VECINO.includes(tipo)) {
    res.status(400).json({ errorMessage: TIPO_EVENTO_VECINO_MSG })
    return;
  }

  // habia_sitio / no_habia_sitio no llevan valor: cualquier valor enviado
  // (también null o "") se rechaza con el mismo mensaje
  if (tipo !== "huecos_vistos" && Object.hasOwn(req.body, "valor")) {
    res.status(400).json({ errorMessage: VALOR_SOLO_HUECOS_MSG })
    return;
  }

  // usuario, fuente y fecha los pone el servidor; los del cliente se ignoran.
  // Un valor que no cumple el modelo responde 400 (ValidationError), antes que el 429.
  const evento = new Eventos({ calle: calleId, tipo, valor, usuario: req.payload._id, fuente: "vecino" })
  await evento.validate()

  // límite de abuso (S14): el mismo usuario no repite el mismo tipo en la misma calle
  // durante ESPERA_AVISO_REPETIDO_MIN; no se guarda nada. Otros usuarios y otros tipos sí pueden.
  const repetido = await Eventos.exists({
    calle: calleId,
    usuario: req.payload._id,
    tipo,
    fecha: { $gt: new Date(Date.now() - ESPERA_AVISO_REPETIDO_MIN * 60 * 1000) }
  })
  if (repetido) {
    res.status(429).json({ errorMessage: AVISO_REPETIDO_MSG })
    return;
  }

  await evento.save()

  // se devuelve el evento sin el usuario
  const { _id, calle, fuente, fecha } = evento
  const body = { _id, calle, tipo: evento.tipo, fuente, fecha }
  if (evento.valor !== undefined) body.valor = evento.valor
  res.status(201).json(body)
})

module.exports = router
