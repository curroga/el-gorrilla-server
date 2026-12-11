// Quita de las calles los coches que ya no existen ("coches fantasma").
// Antes, borrar un coche no lo sacaba de calle.coches, así que su plaza
// quedaba ocupada para siempre.
//
// Uso:
//   npm run clean:phantom-cars             -> solo muestra qué cambiaría (no escribe nada)
//   npm run clean:phantom-cars -- --apply  -> quita esos coches de las calles
//
// Se puede ejecutar varias veces: si no queda nada que limpiar, no cambia nada.
const mongoose = require("mongoose");
const MONGO_URI = require("../db/uri");
const Calles = require("../models/Calles.model");
const Cars = require("../models/Cars.models");

/** Calles con algún coche que ya no existe, con los ids de esos coches. */
async function findPhantomCars() {
  const calles = await Calles.find({ "coches.0": { $exists: true } }, { name: 1, coches: 1 }).lean();
  const parkedIds = [...new Set(calles.flatMap((calle) => calle.coches.map(String)))];
  const existing = await Cars.find({ _id: { $in: parkedIds } }, { _id: 1 }).lean();
  const existingIds = new Set(existing.map((car) => String(car._id)));

  return calles
    .map((calle) => ({
      calle,
      phantomIds: calle.coches.map(String).filter((id) => !existingIds.has(id)),
    }))
    .filter(({ phantomIds }) => phantomIds.length > 0);
}

async function main() {
  const apply = process.argv.includes("--apply");
  await mongoose.connect(MONGO_URI);

  try {
    const report = await findPhantomCars();
    if (report.length === 0) {
      console.log("No hay coches fantasma: no hay nada que limpiar.");
      return;
    }

    if (!apply) console.log("Modo simulación: no se ha cambiado nada.");
    let total = 0;
    for (const { calle, phantomIds } of report) {
      console.log(`- Calle "${calle.name}" (${calle._id}): ${phantomIds.length} coche(s) que ya no existe(n)`);
      total += phantomIds.length;
      if (apply) {
        await Calles.updateOne({ _id: calle._id }, { $pull: { coches: { $in: phantomIds } } });
      }
    }

    if (apply) {
      console.log(`Quitados ${total} coche(s) fantasma de ${report.length} calle(s).`);
    } else {
      console.log(`Total: ${total} coche(s) fantasma en ${report.length} calle(s).`);
      console.log("Para quitarlos, ejecuta: npm run clean:phantom-cars -- --apply");
    }
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error("Error limpiando coches fantasma:", error);
  process.exitCode = 1;
});
