import { beforeAll, describe, expect, it } from "vitest";
import { api, Calles, Cars, connected, loginAs, mongoose } from "./helpers.mjs";

beforeAll(connected);

const carBody = { modelo: "Ibiza", matricula: "1234ABC", color: "rojo" };

describe("authentication on /api/car", () => {
  it("rejects requests without a token", async () => {
    const res = await api().get("/api/car");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ errorMessage: "Token no valido o no hay token" });
  });
});

describe("POST /api/car", () => {
  it("creates a car owned by the logged-in user", async () => {
    const { user, auth } = await loginAs();
    const res = await api().post("/api/car").set("Authorization", auth).send(carBody);

    expect(res.status).toBe(201);
    expect(res.body).toBe("Coche creado en la BD");
    const stored = await Cars.findOne();
    expect(stored).toMatchObject(carBody);
    expect(stored.owner.toString()).toBe(user._id.toString());
  });
});

describe("GET /api/car", () => {
  it("lists only the logged-in user's cars", async () => {
    const { user, auth } = await loginAs({ username: "ana" });
    const { user: other } = await loginAs({ username: "luis" });
    await Cars.create({ ...carBody, owner: user._id });
    await Cars.create({ ...carBody, matricula: "9999ZZZ", owner: other._id });

    const res = await api().get("/api/car").set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body.map((c) => c.matricula)).toEqual(["1234ABC"]);
  });
});

describe("GET /api/car/:carId", () => {
  it("returns the car details", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const res = await api().get(`/api/car/${car._id}`).set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ _id: car._id.toString(), ...carBody });
  });

  it("answers 404 for an unknown id", async () => {
    const { auth } = await loginAs();
    const id = new mongoose.Types.ObjectId();
    const res = await api().get(`/api/car/${id}`).set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
  });

  it("answers 404 for a malformed id", async () => {
    const { auth } = await loginAs();
    const res = await api().get("/api/car/not-an-id").set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ errorMessage: "Recurso no encontrado" });
  });
});

describe("unknown car on PATCH and DELETE", () => {
  it("PATCH answers 404 and creates nothing", async () => {
    const { auth } = await loginAs();
    const id = new mongoose.Types.ObjectId();
    const res = await api().patch(`/api/car/${id}`).set("Authorization", auth).send(carBody);
    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect(await Cars.countDocuments()).toBe(0);
  });

  it("DELETE answers 404 and keeps the user's cars", async () => {
    const { user, auth } = await loginAs();
    await Cars.create({ ...carBody, owner: user._id });
    const id = new mongoose.Types.ObjectId();
    const res = await api().delete(`/api/car/${id}`).set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect(await Cars.countDocuments()).toBe(1);
  });
});

describe("PATCH /api/car/:carId", () => {
  it("updates the car", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const res = await api().patch(`/api/car/${car._id}`).set("Authorization", auth).send({ ...carBody, color: "azul" });

    expect(res.status).toBe(200);
    expect(res.body).toBe("Coche actualizado");
    expect((await Cars.findById(car._id)).color).toBe("azul");
  });
});

describe("DELETE /api/car/:carId", () => {
  it("deletes the car", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const res = await api().delete(`/api/car/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toBe("Coche borrado");
    expect(await Cars.countDocuments()).toBe(0);
  });

  // A deleted car used to stay in calle.coches, so its space never became free.
  it("frees the space of a parked car", async () => {
    const { user, auth } = await loginAs();
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10 });
    const car = await Cars.create({ ...carBody, owner: user._id });
    await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth).expect(200);

    const res = await api().delete(`/api/car/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect((await Calles.findById(calle._id)).coches).toHaveLength(0);
    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numOcupados: 0, numLibres: 10, coches: [] });
  });

  it("leaves the other cars parked on the street", async () => {
    const { user, auth } = await loginAs();
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10 });
    const deleted = await Cars.create({ ...carBody, owner: user._id });
    const kept = await Cars.create({ ...carBody, matricula: "9999ZZZ", owner: user._id });
    for (const car of [deleted, kept]) {
      await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth).expect(200);
    }

    await api().delete(`/api/car/${deleted._id}`).set("Authorization", auth).expect(200);

    const coches = (await Calles.findById(calle._id)).coches.map(String);
    expect(coches).toEqual([kept._id.toString()]);
  });

  it("unparks the car from every street, including duplicates", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const other = new mongoose.Types.ObjectId();
    const a = await Calles.create({ name: "A", numAparcamientos: 10, coches: [car._id, other, car._id] });
    const b = await Calles.create({ name: "B", numAparcamientos: 10, coches: [car._id] });

    await api().delete(`/api/car/${car._id}`).set("Authorization", auth).expect(200);

    expect((await Calles.findById(a._id)).coches.map(String)).toEqual([other.toString()]);
    expect((await Calles.findById(b._id)).coches).toHaveLength(0);
  });

  it("leaves streets unchanged for an unknown car id", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const unknown = new mongoose.Types.ObjectId();
    const calle = await Calles.create({ name: "A", numAparcamientos: 10, coches: [car._id, unknown] });

    const res = await api().delete(`/api/car/${unknown}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect((await Calles.findById(calle._id)).coches.map(String)).toEqual([car._id.toString(), unknown.toString()]);
  });
});

// Only the owner may read, edit or delete a car by id. Operating on a car
// owned by someone else answers 404 and changes nothing (issue #3).
describe("ownership on /api/car/:carId", () => {
  it("does not let another user read a car they do not own", async () => {
    const { user: owner } = await loginAs({ username: "ana" });
    const { auth: intruder } = await loginAs({ username: "luis" });
    const car = await Cars.create({ ...carBody, owner: owner._id });

    const read = await api().get(`/api/car/${car._id}`).set("Authorization", intruder);
    expect(read.status).toBe(404);
    expect(read.body).toBe("Coche no encontrado");
  });

  it("does not let another user edit a car they do not own", async () => {
    const { user: owner } = await loginAs({ username: "ana" });
    const { auth: intruder } = await loginAs({ username: "luis" });
    const car = await Cars.create({ ...carBody, owner: owner._id });

    const edit = await api().patch(`/api/car/${car._id}`).set("Authorization", intruder).send({ color: "negro" });
    expect(edit.status).toBe(404);
    expect((await Cars.findById(car._id)).color).toBe("rojo");
  });

  it("does not let another user delete a car they do not own", async () => {
    const { user: owner } = await loginAs({ username: "ana" });
    const { auth: intruder } = await loginAs({ username: "luis" });
    const car = await Cars.create({ ...carBody, owner: owner._id });

    const del = await api().delete(`/api/car/${car._id}`).set("Authorization", intruder);
    expect(del.status).toBe(404);
    expect(await Cars.countDocuments()).toBe(1);
  });

  it("does not unpark a car when another user tries to delete it", async () => {
    const { user: owner, auth: ownerAuth } = await loginAs({ username: "ana" });
    const { auth: intruder } = await loginAs({ username: "luis" });
    const calle = await Calles.create({ name: "Gran Vía", numAparcamientos: 10 });
    const car = await Cars.create({ ...carBody, owner: owner._id });
    await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", ownerAuth).expect(200);

    const del = await api().delete(`/api/car/${car._id}`).set("Authorization", intruder);

    expect(del.status).toBe(404);
    expect((await Calles.findById(calle._id)).coches.map(String)).toEqual([car._id.toString()]);
  });
});

// S7: invalid car data answers 400 (not 500) and stores nothing.
describe("car validation (S7)", () => {
  it.each([
    ["a missing modelo", { modelo: undefined }, "El modelo es obligatorio"],
    ["an empty modelo", { modelo: "" }, "El modelo es obligatorio"],
    ["a missing matricula", { matricula: undefined }, "La matrícula es obligatoria"],
    ["an empty matricula", { matricula: "" }, "La matrícula es obligatoria"],
  ])("POST rejects %s with 400 and stores nothing", async (_case, override, errorMessage) => {
    const { auth } = await loginAs();
    const res = await api().post("/api/car").set("Authorization", auth).send({ ...carBody, ...override });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage });
    expect(await Cars.countDocuments()).toBe(0);
  });

  it.each([
    ["an empty matricula", { matricula: "" }, "La matrícula es obligatoria"],
    ["a null modelo", { modelo: null }, "El modelo es obligatorio"],
  ])("PATCH rejects %s with 400 and leaves the car unchanged", async (_case, body, errorMessage) => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });
    const before = await Cars.collection.findOne({ _id: car._id });

    const res = await api().patch(`/api/car/${car._id}`).set("Authorization", auth).send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage });
    expect(await Cars.collection.findOne({ _id: car._id })).toEqual(before);
  });

  it("PATCH leaves the omitted fields unchanged", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });

    const res = await api().patch(`/api/car/${car._id}`).set("Authorization", auth).send({ color: "azul" });

    expect(res.status).toBe(200);
    expect(res.body).toBe("Coche actualizado");
    expect(await Cars.findById(car._id)).toMatchObject({ modelo: "Ibiza", matricula: "1234ABC", color: "azul" });
  });
});

describe("invalid car data (S7)", () => {
  it("POST with an object as color answers a generic 400 and stores nothing", async () => {
    const { auth } = await loginAs();

    const res = await api().post("/api/car").set("Authorization", auth).send({ ...carBody, color: { a: 1 } });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "Formato de datos no válido" });
    expect(await Cars.countDocuments()).toBe(0);
  });

  // On edit a wrongly typed field without its own message is a bare CastError:
  // it keeps answering the generic 500 it answered before, and changes nothing.
  it("PATCH with an object as color keeps the generic 500 and changes nothing", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ ...carBody, owner: user._id });

    const res = await api().patch(`/api/car/${car._id}`).set("Authorization", auth).send({ color: { a: 1 } });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Internal server error. Check the server console" });
    expect((await Cars.findById(car._id)).color).toBe("rojo");
  });
});
