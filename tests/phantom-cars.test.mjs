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

async function runScript(args = [], env = process.env) {
  // Without MONGODB_URI the script would fall back to the local Docker database:
  // refuse to run it unless it points at the in-memory test database.
  if (!env.MONGODB_URI?.includes("el-gorrilla-test") && !env.MONGODB_URI?.startsWith("mongodb://127.0.0.1:1/")) {
    throw new Error(`Refusing to run the script against ${env.MONGODB_URI}`);
  }
  try {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ["scripts/clean-phantom-cars.js", ...args],
      { cwd: serverRoot, env }
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

async function streetWithPhantom() {
  const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC" });
  const phantom = new mongoose.Types.ObjectId();
  const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10, coches: [car._id, phantom] });
  return { calle, car, phantom };
}

const storedCoches = async (calle) => (await Calles.findById(calle._id)).coches.map(String);
const rawStreets = async () => JSON.stringify(await Calles.collection.find({}).sort({ _id: 1 }).toArray());

describe("clean-phantom-cars script", () => {
  it("by default only reports the phantom cars and changes nothing", async () => {
    const { calle, car, phantom } = await streetWithPhantom();

    await Calles.collection.insertOne({ name: "Legacy", numAparcamientos: 3 });
    const before = await rawStreets();

    const res = await runScript();

    expect(await rawStreets()).toBe(before);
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

    const res = await runScript(["--apply"]);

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

  it("with --apply removes duplicated phantoms and a second run changes nothing", async () => {
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC" });
    const phantom = new mongoose.Types.ObjectId();
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10, coches: [phantom, car._id, phantom] });

    const first = await runScript(["--apply"]);
    const second = await runScript(["--apply"]);

    expect(first.stdout).toBe(
      `- Calle "Gran Vía" (${calle._id}): 2 coche(s) que ya no existe(n)\n` +
        "Quitados 2 coche(s) fantasma de 1 calle(s).\n"
    );
    expect(second.stdout).toBe("No hay coches fantasma: no hay nada que limpiar.\n");
    expect(await storedCoches(calle)).toEqual([car._id.toString()]);
  });

  // Values the app never stores, but a hand-edited database might.
  it("removes phantoms stored as strings or invalid values and keeps a real car stored as a string", async () => {
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC" });
    const phantom = new mongoose.Types.ObjectId().toString();
    const { insertedId } = await Calles.collection.insertOne({
      name: "Gran Vía",
      numAparcamientos: 10,
      coches: [car._id.toString(), phantom, "abc", null],
    });

    const res = await runScript(["--apply"]);

    expect(res).toEqual({
      code: 0,
      stderr: "",
      stdout:
        `- Calle "Gran Vía" (${insertedId}): 3 coche(s) que ya no existe(n)\n` +
        "Quitados 3 coche(s) fantasma de 1 calle(s).\n",
    });
    expect((await Calles.collection.findOne({ _id: insertedId })).coches).toEqual([car._id.toString()]);
  });

  it("keeps a real car stored as an uppercase hex string", async () => {
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC" });
    const upper = car._id.toString().toUpperCase();
    const { insertedId } = await Calles.collection.insertOne({ name: "Gran Vía", coches: [upper] });

    const res = await runScript(["--apply"]);

    expect(res.stdout).toBe("No hay coches fantasma: no hay nada que limpiar.\n");
    expect((await Calles.collection.findOne({ _id: insertedId })).coches).toEqual([upper]);
  });

  it("exits 1 and reports the error when the database is unreachable", async () => {
    const res = await runScript(["--apply"], {
      ...process.env,
      MONGODB_URI: "mongodb://127.0.0.1:1/unreachable?serverSelectionTimeoutMS=1000",
    });

    expect(res.code).toBe(1);
    expect(res.stdout).toBe("");
    expect(res.stderr).toMatch(/^Error limpiando coches fantasma: MongooseServerSelectionError/);
  }, 30000);

  it("says there is nothing to clean when every parked car exists", async () => {
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC" });
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10, coches: [car._id] });
    await Calles.collection.insertOne({ name: "Legacy", numAparcamientos: 3 });

    for (const args of [[], ["--apply"]]) {
      const res = await runScript(args);
      expect(res).toEqual({
        code: 0,
        stderr: "",
        stdout: "No hay coches fantasma: no hay nada que limpiar.\n",
      });
    }
    expect(await storedCoches(calle)).toEqual([car._id.toString()]);
  });
});
