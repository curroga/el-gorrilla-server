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

// Se lee y se escribe con el driver de MongoDB (Calles.collection), sin que
// Mongoose convierta los valores: así se quitan exactamente los valores guardados,
// aunque alguien los haya editado a mano (un id como texto, "abc" o null).

// Un id guardado como texto puede estar en mayúsculas: se compara en minúsculas.
const idKey = (value) => String(value).toLowerCase();

/** Calles con algún coche que ya no existe, con los valores guardados de esos coches. */
async function findPhantomCars() {
  const calles = await Calles.collection
    .find({ "coches.0": { $exists: true } }, { projection: { name: 1, coches: 1 } })
    .toArray();
  // solo un ObjectId (o su texto) puede ser el id de un coche que exista
  const parkedIds = [...new Set(calles.flatMap((calle) => calle.coches.map(String)))].filter((id) =>
    mongoose.isObjectIdOrHexString(id)
  );
  const existing = await Cars.find({ _id: { $in: parkedIds } }, { _id: 1 }).lean();
  const existingIds = new Set(existing.map((car) => String(car._id)));

  return calles
    .map((calle) => ({
      calle,
      phantoms: calle.coches.filter(
        (value) => !(mongoose.isObjectIdOrHexString(value) && existingIds.has(idKey(value)))
      ),
    }))
    .filter(({ phantoms }) => phantoms.length > 0);
}

/**
 * Quita esos valores de la calle y devuelve cuántos se han quitado de verdad.
 * Se cuentan solo los fantasmas antes y después, para que un coche que la app
 * aparque o quite a la vez no altere el recuento.
 */
async function removePhantoms({ calle, phantoms }) {
  const before = await Calles.collection.findOneAndUpdate(
    { _id: calle._id },
    { $pull: { coches: { $in: phantoms } } },
    { returnDocument: "before", projection: { coches: 1 } }
  );
  if (!before) return 0;
  const phantomKeys = new Set(phantoms.map(idKey));
  return (before.coches || []).filter((value) => phantomKeys.has(idKey(value))).length;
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
    let removed = 0;
    let cleanedStreets = 0;
    for (const entry of report) {
      console.log(`- Calle "${entry.calle.name}" (${entry.calle._id}): ${entry.phantoms.length} coche(s) que ya no existe(n)`);
      total += entry.phantoms.length;
      if (apply) {
        const count = await removePhantoms(entry);
        removed += count;
        if (count > 0) cleanedStreets += 1;
      }
    }

    if (apply) {
      console.log(`Quitados ${removed} coche(s) fantasma de ${cleanedStreets} calle(s).`);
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
