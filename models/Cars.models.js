const mongoose = require("mongoose")

const carsSchema = new mongoose.Schema (
  {
  modelo: {
    type: String,
    required: [true, "El modelo es obligatorio"]
  },
  matricula: {
    type: String,
    required: [true, "La matrícula es obligatoria"]
  },
  color: String,
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User"
  },
  aparcadoDesde: {
    type: Date,
    select: false
  },
  // uso interno: cada aparcamiento lo incrementa dentro de su transacción para
  // que dos operaciones sobre el mismo coche choquen. No se envía al cliente.
  parkVersion: {
    type: Number,
    select: false
  }
 },
 {
    timestamps: true
 }
);

const Cars = mongoose.model("Cars", carsSchema);

module.exports = Cars