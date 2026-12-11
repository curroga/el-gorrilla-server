// The cleanup script removes from the streets the cars that no longer exist
// (deleted before deleting a car also unparked it). It runs as a child process
// against the same in-memory MongoDB, exactly as `npm run clean:phantom-cars`.
import { beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Calles, Cars, connected, mongoose } from "./helpers.mjs";

beforeAll(connected);

const serverRoot = fileURLToPath(new URL("..", import.meta.url));

async function runScript(...args) {
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ["scripts/clean-phantom-cars.js", ...args],
      { cwd: serverRoot, env: process.env }
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

async function streetWithPhantom() {
  const car = await Cars.create({ modelo: "Ibiza" });
  const phantom = new mongoose.Types.ObjectId();
  const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10, coches: [car._id, phantom] });
  return { calle, car, phantom };
}

const storedCoches = async (calle) => (await Calles.findById(calle._id)).coches.map(String);

describe("clean-phantom-cars script", () => {
  it("by default only reports the phantom cars and changes nothing", async () => {
    const { calle, car, phantom } = await streetWithPhantom();

    const res = await runScript();

    expect(res).toEqual({
      code: 0,
      stderr: "",
      stdout:
        "Modo simulación: no se ha cambiado nada.\n" +
        `- Calle "Gran Vía" (${calle._id}): 1 coche(s) que ya no existe(n)\n` +
        "Total: 1 coche(s) fantasma en 1 calle(s).\n" +
        "Para quitarlos, ejecuta: npm run clean:phantom-cars -- --apply\n",
    });
    expect(await storedCoches(calle)).toEqual([car._id.toString(), phantom.toString()]);
  });

  it("with --apply removes only the phantom cars", async () => {
    const { calle, car } = await streetWithPhantom();
    const clean = await Calles.create({ name: "Alcalá", numAparcamientos: 5, coches: [car._id] });

    const res = await runScript("--apply");

    expect(res).toEqual({
      code: 0,
      stderr: "",
      stdout:
        `- Calle "Gran Vía" (${calle._id}): 1 coche(s) que ya no existe(n)\n` +
        "Quitados 1 coche(s) fantasma de 1 calle(s).\n",
    });
    expect(await storedCoches(calle)).toEqual([car._id.toString()]);
    expect(await storedCoches(clean)).toEqual([car._id.toString()]);
  });

  it("says there is nothing to clean when every parked car exists", async () => {
    const car = await Cars.create({ modelo: "Ibiza" });
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10, coches: [car._id] });
    await Calles.collection.insertOne({ name: "Legacy", numAparcamientos: 3 });

    for (const args of [[], ["--apply"]]) {
      const res = await runScript(...args);
      expect(res).toEqual({
        code: 0,
        stderr: "",
        stdout: "No hay coches fantasma: no hay nada que limpiar.\n",
      });
    }
    expect(await storedCoches(calle)).toEqual([car._id.toString()]);
  });
});
