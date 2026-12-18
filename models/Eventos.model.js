const mongoose = require("mongoose")

const {
  TIPO_EVENTO_MSG,
  VALOR_REQUERIDO_MSG,
  VALOR_EVENTO_MSG,
  VALOR_SOLO_HUECOS_MSG
} = require("./messages")

// Cada acción de un vecino sobre una calle se guarda como un evento inmutable
// (ADR 0004). La disponibilidad de la calle se calcula a partir de ellos al leer.
//
// - aparcado: lo escribe la ruta de aparcar (no se acepta del cliente)
// - hueco_libre: lo escribe la ruta de liberar, solo si libera el dueño
// - huecos_vistos (con valor), habia_sitio, no_habia_sitio: respuestas de los
//   vecinos, por POST /api/calle/:calleId/eventos
const TIPOS = ["aparcado", "hueco_libre", "huecos_vistos", "habia_sitio", "no_habia_sitio"]
// tipos que el cliente puede enviar; aparcado y hueco_libre solo salen de aparcar/liberar
const TIPOS_DE_VECINO = ["huecos_vistos", "habia_sitio", "no_habia_sitio"]
const VALORES_HUECOS = ["ninguno", "pocos", "varios"]
const FUENTES = ["vecino", "gorrilla", "admin", "estimacion", "camara"]

const eventoSchema = new mongoose.Schema({
  calle: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Calles",
    required: [true, "La calle del evento es obligatoria"]
  },
  tipo: {
    type: String,
    required: [true, TIPO_EVENTO_MSG],
    enum: { values: TIPOS, message: TIPO_EVENTO_MSG }
  },
  // solo para huecos_vistos: cuántos huecos vio el vecino
  valor: {
    type: String,
    cast: VALOR_EVENTO_MSG,
    required: [function () { return this.tipo === "huecos_vistos" }, VALOR_REQUERIDO_MSG],
    enum: { values: VALORES_HUECOS, message: VALOR_EVENTO_MSG },
    validate: {
      validator: function () { return this.tipo === "huecos_vistos" },
      message: VALOR_SOLO_HUECOS_MSG
    }
  },
  // quién lo genera (opcional para fuentes automáticas como una cámara)
  usuario: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User"
  },
  // en la fase 1 todos los eventos son de vecinos
  fuente: {
    type: String,
    enum: { values: FUENTES, message: "La fuente del evento no es válida" },
    default: "vecino"
  },
  fecha: {
    type: Date,
    default: Date.now
  }
})

// la disponibilidad lee los eventos recientes de una calle
eventoSchema.index({ calle: 1, fecha: -1 })

const Eventos = mongoose.model("Eventos", eventoSchema)

module.exports = Eventos
module.exports.TIPOS = TIPOS
module.exports.TIPOS_DE_VECINO = TIPOS_DE_VECINO
module.exports.VALORES_HUECOS = VALORES_HUECOS
module.exports.FUENTES = FUENTES
