import { beforeAll, describe, expect, it, vi } from "vitest";
import { api, Calles, Cars, connected, loginAs, mongoose, User } from "./helpers.mjs";

beforeAll(connected);

const newCalleBody = { name: "Gran Vía", numAparcamientos: 10, positionMarker: [40.42, -3.7] };
const createCalle = (overrides = {}) => Calles.create({ ...newCalleBody, ...overrides });
const unknownId = () => new mongoose.Types.ObjectId().toString();

describe("authentication on /api/calle", () => {
  it("rejects requests without a token", async () => {
    const res = await api().get("/api/calle");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ errorMessage: "Token no valido o no hay token" });
  });
});

describe("GET /api/calle", () => {
  it("lists every street with its cars populated", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", color: "rojo", owner: user._id });
    await createCalle({ coches: [car._id] });

    const res = await api().get("/api/calle").set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ name: "Gran Vía", numAparcamientos: 10, numOcupados: 1, numLibres: 9 });
    expect(res.body[0].coches[0]).toMatchObject({ modelo: "Ibiza", matricula: "1234ABC" });
  });
});

describe("POST /api/calle", () => {
  it("lets an admin create a street", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const res = await api().post("/api/calle").set("Authorization", auth).send(newCalleBody);

    expect(res.status).toBe(201);
    expect(res.body).toBe("todo bien, creada la calle en la DB");
    const stored = await Calles.findOne();
    expect(stored).toMatchObject({ name: "Gran Vía", numAparcamientos: 10 });
    expect([...stored.positionMarker]).toEqual([40.42, -3.7]);
  });

  it("rejects a regular user with 403 and stores nothing", async () => {
    const { auth } = await loginAs();
    const res = await api().post("/api/calle").set("Authorization", auth).send(newCalleBody);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ errorMessage: "No eres Admin" });
    expect(await Calles.countDocuments()).toBe(0);
  });
});

describe("GET /api/calle/:calleId", () => {
  it("returns the street details", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();
    const res = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ _id: calle._id.toString(), name: "Gran Vía" });
  });

  it("answers 404 for an unknown id", async () => {
    const { auth } = await loginAs();
    const res = await api().get(`/api/calle/${unknownId()}`).set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
  });

  it("answers 404 for a malformed id", async () => {
    const { auth } = await loginAs();
    const res = await api().get("/api/calle/not-an-id").set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ errorMessage: "Recurso no encontrado" });
  });
});

describe("unknown street on admin routes", () => {
  it("PATCH answers 404 and creates nothing", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const res = await api().patch(`/api/calle/${unknownId()}`).set("Authorization", auth).send({ name: "Alcalá" });
    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
    expect(await Calles.countDocuments()).toBe(0);
  });

  it("DELETE answers 404 and keeps the other streets", async () => {
    const { auth } = await loginAs({ role: "admin" });
    await createCalle();
    const res = await api().delete(`/api/calle/${unknownId()}`).set("Authorization", auth);
    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
    expect(await Calles.countDocuments()).toBe(1);
  });

  it("a non-ObjectId value in the body is not turned into a 404", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();
    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ numAparcamientos: "muchos" });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "El número de aparcamientos debe ser un número entero mayor o igual que 0" });
    expect((await Calles.findById(calle._id)).numAparcamientos).toBe(10);
  });
});

describe("PATCH /api/calle/:calleId", () => {
  it("lets an admin update a street", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();
    const res = await api()
      .patch(`/api/calle/${calle._id}`)
      .set("Authorization", auth)
      .send({ name: "Alcalá", numAparcamientos: 5 });

    expect(res.status).toBe(200);
    expect(res.body).toBe("todo bien, documento actualizado");
    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ name: "Alcalá", numAparcamientos: 5, numOcupados: 0, numLibres: 5 });
  });

  it("ignores numOcupados and numLibres sent by the client", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();
    await api()
      .patch(`/api/calle/${calle._id}`)
      .set("Authorization", auth)
      .send({ name: "Alcalá", numAparcamientos: 5, numOcupados: 2, numLibres: 3 });

    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numAparcamientos: 5, numOcupados: 0, numLibres: 5 });
  });

  it("rejects a regular user and leaves the street unchanged", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();
    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ name: "Alcalá" });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ errorMessage: "No eres Admin" });
    expect((await Calles.findById(calle._id)).name).toBe("Gran Vía");
  });
});

describe("DELETE /api/calle/:calleId", () => {
  it("lets an admin delete a street", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();
    const res = await api().delete(`/api/calle/${calle._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toBe("todo bien, documento borrado");
    expect(await Calles.countDocuments()).toBe(0);
  });

  it("rejects a regular user and keeps the street", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();
    const res = await api().delete(`/api/calle/${calle._id}`).set("Authorization", auth);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ errorMessage: "No eres Admin" });
    expect(await Calles.countDocuments()).toBe(1);
  });
});

describe("favoritos", () => {
  it("adds a favorite once, lists it and removes it", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    await createCalle({ name: "Otra" });

    const add = await api().post(`/api/calle/favoritos/${calle._id}`).set("Authorization", auth);
    await api().post(`/api/calle/favoritos/${calle._id}`).set("Authorization", auth);
    expect(add.status).toBe(200);
    expect(add.body).toEqual({ message: "Calle añadida a favoritos" });
    expect((await User.findById(user._id)).favoritos).toHaveLength(1);

    const list = await api().get("/api/calle/favoritos").set("Authorization", auth);
    expect(list.status).toBe(200);
    expect(list.body.map((c) => c.name)).toEqual(["Gran Vía"]);

    const del = await api().delete(`/api/calle/favoritos/${calle._id}`).set("Authorization", auth);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ message: "Calle eliminada de favoritos" });
    expect((await User.findById(user._id)).favoritos).toHaveLength(0);
  });
});

describe("parking cars on a street", () => {
  it("parks a car once and unparks it", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const path = `/api/calle/${calle._id}/coches/${car._id}`;

    const park = await api().post(path).set("Authorization", auth);
    await api().post(path).set("Authorization", auth);
    expect(park.status).toBe(200);
    expect(park.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(calle._id)).coches).toHaveLength(1);

    const unpark = await api().delete(path).set("Authorization", auth);
    expect(unpark.status).toBe(200);
    expect(unpark.body).toEqual({ message: "Coche quitado de la calle" });
    expect((await Calles.findById(calle._id)).coches).toHaveLength(0);
  });

  it("computes numOcupados and numLibres from the parked cars", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const path = `/api/calle/${calle._id}/coches/${car._id}`;
    const details = () => api().get(`/api/calle/${calle._id}`).set("Authorization", auth);

    await api().post(path).set("Authorization", auth);
    expect((await details()).body).toMatchObject({ numAparcamientos: 10, numOcupados: 1, numLibres: 9 });

    await api().delete(path).set("Authorization", auth);
    expect((await details()).body).toMatchObject({ numAparcamientos: 10, numOcupados: 0, numLibres: 10 });
  });

  it("uses a legacy stored numOcupados as the admin adjustment and ignores stored numLibres", async () => {
    const { auth } = await loginAs();
    const { insertedId } = await Calles.collection.insertOne({
      name: "Legacy", numAparcamientos: 4, numOcupados: 3, numLibres: 7, coches: [],
    });

    const res = await api().get(`/api/calle/${insertedId}`).set("Authorization", auth);
    expect(res.body).toMatchObject({ numAparcamientos: 4, ocupadosExternos: 3, numOcupados: 3, numLibres: 1 });
  });

  it("counts the admin adjustment as occupied spaces", async () => {
    const { user, auth } = await loginAs({ role: "admin" });
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle({ numAparcamientos: 10, coches: [car._id] });

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ ocupadosExternos: "3" });
    expect(res.status).toBe(200);

    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numAparcamientos: 10, ocupadosExternos: 3, numOcupados: 4, numLibres: 6 });
  });

  it("an explicit adjustment of 0 overrides a legacy stored numOcupados", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const { insertedId } = await Calles.collection.insertOne({
      name: "Legacy", numAparcamientos: 4, numOcupados: 3, coches: [],
    });

    await api().patch(`/api/calle/${insertedId}`).set("Authorization", auth).send({ ocupadosExternos: 0 });

    const details = await api().get(`/api/calle/${insertedId}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ ocupadosExternos: 0, numOcupados: 0, numLibres: 4 });
  });

  it.each([[-1], ["abc"], [1.5], [""], [null], [" "], [true], [[3]], ["1e1"]])("rejects the adjustment %j with 400 and changes nothing", async (value) => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle({ ocupadosExternos: 2 });

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ name: "Alcalá", ocupadosExternos: value });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "ocupadosExternos debe ser un número entero mayor o igual que 0" });
    expect(await Calles.findById(calle._id)).toMatchObject({ name: "Gran Vía", ocupadosExternos: 2 });
  });

  it.each([[-1], [1.5], ["2"]])("counts an invalid legacy numOcupados %j as 0 when reading and parking", async (legacy) => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "León", matricula: "1234ABC", owner: user._id });
    const { insertedId } = await Calles.collection.insertOne({
      name: "Legacy", numAparcamientos: 1, numOcupados: legacy, coches: [],
    });

    const details = await api().get(`/api/calle/${insertedId}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numOcupados: 0, numLibres: 1 });

    const park = await api().post(`/api/calle/${insertedId}/coches/${car._id}`).set("Authorization", auth);
    expect(park.status).toBe(200);
    const after = await api().get(`/api/calle/${insertedId}`).set("Authorization", auth);
    expect(after.body).toMatchObject({ numOcupados: 1, numLibres: 0 });
  });

  // S4 (fase 1): el total es solo la capacidad de la calle; aparcar ya no se bloquea
  it("parks even when the admin adjustment fills the street", async () => {
    const { user, auth } = await loginAs();
    const parked = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const car = await Cars.create({ modelo: "León", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle({ numAparcamientos: 2, ocupadosExternos: 1, coches: [parked._id] });

    const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(calle._id)).coches.map(String)).toEqual([parked._id.toString(), car._id.toString()]);
  });

  it("parks even when a legacy stored numOcupados fills the street", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "León", matricula: "1234ABC", owner: user._id });
    const { insertedId } = await Calles.collection.insertOne({
      name: "Legacy", numAparcamientos: 2, numOcupados: 2, coches: [],
    });

    const res = await api().post(`/api/calle/${insertedId}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect((await Calles.collection.findOne({ _id: insertedId })).coches.map(String)).toEqual([car._id.toString()]);
  });

  it("parks on a full street and the count shows it over capacity", async () => {
    const { user, auth } = await loginAs();
    const parked = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const car = await Cars.create({ modelo: "León", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle({ numAparcamientos: 1, coches: [parked._id] });

    const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(calle._id)).coches.map(String)).toEqual([parked._id.toString(), car._id.toString()]);
    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numAparcamientos: 1, numOcupados: 2, numLibres: 0 });
  });

  it("parks on a legacy street stored without a coches field", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const { insertedId } = await Calles.collection.insertOne({ name: "Legacy", numAparcamientos: 2 });

    const res = await api().post(`/api/calle/${insertedId}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(insertedId)).coches.map(String)).toEqual([car._id.toString()]);
  });

  it("parking a car already on a full street is a no-op, not a 409", async () => {
    const { user, auth } = await loginAs();
    const parked = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle({ numAparcamientos: 1, coches: [parked._id] });

    const res = await api().post(`/api/calle/${calle._id}/coches/${parked._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(calle._id)).coches).toHaveLength(1);
  });
});

describe("parking ownership and moving (S3, S4)", () => {
  const cochesOf = async (calle) => (await Calles.findById(calle._id)).coches.map(String);

  it("rejects parking someone else's car with 404 and changes no street", async () => {
    const { user: owner } = await loginAs({ username: "owner" });
    const { auth } = await loginAs({ username: "other" });
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: owner._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });

    const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
    expect(await cochesOf(calleB)).toEqual([]);
  });

  it("rejects parking an unknown car id with 404 and changes nothing", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();

    const res = await api().post(`/api/calle/${calle._id}/coches/${unknownId()}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect(await cochesOf(calle)).toEqual([]);
  });

  it("rejects parking on an unknown street with 404 and leaves the car where it was", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });

    const res = await api().post(`/api/calle/${unknownId()}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
  });

  it("moves a car parked on A to B: it ends on B only and A frees its space", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });

    const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect(await cochesOf(calleA)).toEqual([]);
    expect(await cochesOf(calleB)).toEqual([car._id.toString()]);
    const detailsA = await api().get(`/api/calle/${calleA._id}`).set("Authorization", auth);
    expect(detailsA.status).toBe(200);
    expect(detailsA.body).toMatchObject({ numOcupados: 0, numLibres: 10 });
  });

  it("moves onto a full street (S4 fase 1): the car ends on B only", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const other = await Cars.create({ modelo: "León", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B", numAparcamientos: 1, coches: [other._id] });

    const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect(await cochesOf(calleA)).toEqual([]);
    expect(await cochesOf(calleB)).toEqual([other._id.toString(), car._id.toString()]);
  });
});

describe("unparking ownership (S5, S6)", () => {
  const cochesOf = async (calle) => (await Calles.findById(calle._id)).coches.map(String);

  it("rejects a user who does not own the car with 404 and leaves the street unchanged", async () => {
    const { user: owner } = await loginAs({ username: "owner" });
    const { auth } = await loginAs({ username: "other" });
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: owner._id });
    const calle = await createCalle({ coches: [car._id] });

    const res = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect(await cochesOf(calle)).toEqual([car._id.toString()]);
  });

  it("lets an admin unpark another user's car", async () => {
    const { user: owner } = await loginAs({ username: "owner" });
    const { auth } = await loginAs({ username: "admin", role: "admin" });
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: owner._id });
    const calle = await createCalle({ coches: [car._id] });

    const res = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche quitado de la calle" });
    expect(await cochesOf(calle)).toEqual([]);
  });

  it("lets an admin remove a phantom car id whose car no longer exists", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const phantom = unknownId();
    const calle = await createCalle({ coches: [phantom] });

    const res = await api().delete(`/api/calle/${calle._id}/coches/${phantom}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche quitado de la calle" });
    expect(await cochesOf(calle)).toEqual([]);
  });

  it("answers 404 when unparking from an unknown street and changes no street", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });

    const res = await api().delete(`/api/calle/${unknownId()}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
  });
});

// Regression probes from the independent verification of T2.
describe("park/unpark guards: malformed ids, admin and forged tokens", () => {
  const snapshot = async () => JSON.stringify(await Calles.find().sort({ _id: 1 }).lean());
  const ownCar = (owner, matricula = "1234ABC") => Cars.create({ modelo: "Ibiza", matricula, owner });

  it("answers 404 for a malformed car id on park and changes nothing", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();
    const before = await snapshot();

    const res = await api().post(`/api/calle/${calle._id}/coches/not-an-id`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ errorMessage: "Recurso no encontrado" });
    expect(await snapshot()).toBe(before);
  });

  it("does not let an admin park another user's car", async () => {
    const { user } = await loginAs();
    const { auth } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle();

    const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Coche no encontrado");
    expect((await Calles.findById(calle._id)).coches).toHaveLength(0);
  });

  it("ignores a role sent in the query or body and rejects a token signed with another secret", async () => {
    const { user } = await loginAs({ username: "ana" });
    const { auth: intruder } = await loginAs({ username: "luis" });
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });
    const before = await snapshot();
    const path = `/api/calle/${calle._id}/coches/${car._id}`;

    const viaBody = await api().delete(`${path}?role=admin`).set("Authorization", intruder).send({ role: "admin" });
    const forged = await api().delete(path).set("Authorization", `Bearer ${await forgedAdminToken()}`);

    expect(viaBody.status).toBe(404);
    expect(viaBody.body).toBe("Coche no encontrado");
    expect(forged.status).toBe(401);
    expect(forged.body).toEqual({ errorMessage: "Token no valido o no hay token" });
    expect(await snapshot()).toBe(before);
  });

  it("answers 404 when an admin unparks from an unknown street", async () => {
    const { auth } = await loginAs({ username: "admin1", role: "admin" });

    const res = await api().delete(`/api/calle/${unknownId()}/coches/${unknownId()}`).set("Authorization", auth);

    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
  });

  it("answers 404 for malformed ids on unpark, for users and admins, and changes nothing", async () => {
    const { user, auth } = await loginAs();
    const { auth: admin } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });
    const before = await snapshot();

    for (const who of [auth, admin]) {
      const badCar = await api().delete(`/api/calle/${calle._id}/coches/bad`).set("Authorization", who);
      const badStreet = await api().delete(`/api/calle/bad/coches/${car._id}`).set("Authorization", who);
      expect([badCar.status, badStreet.status]).toEqual([404, 404]);
      expect(badCar.body).toBe("Coche no encontrado");
      expect(badStreet.body).toEqual({ errorMessage: "Recurso no encontrado" });
    }
    expect(await snapshot()).toBe(before);
  });
});

// Races between parks, moves and car deletes (S10). Each case repeats the race
// several times so the interleaving that used to break it is likely to happen.
describe("park/move/delete races (S10)", () => {
  const ITERATIONS = 20;
  const streetsWith = async (carId) => (await Calles.find({ coches: carId })).map((c) => c.name);

  // even iterations start with the car on A (a move), odd ones with it unparked
  it("two simultaneous parks or moves of the same car leave it on exactly one street", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A" });
    const calleB = await createCalle({ name: "B" });
    const calleC = await createCalle({ name: "C" });

    for (let i = 0; i < ITERATIONS; i++) {
      await Calles.updateMany({}, { $set: { coches: [] } });
      if (i % 2 === 0) await Calles.updateOne({ _id: calleA._id }, { $set: { coches: [car._id] } });

      const [toB, toC] = await Promise.all([
        api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth),
        api().post(`/api/calle/${calleC._id}/coches/${car._id}`).set("Authorization", auth),
      ]);

      expect([toB.status, toC.status]).toEqual([200, 200]);
      expect([toB.body, toC.body]).toEqual([{ message: "Coche añadido a la calle" }, { message: "Coche añadido a la calle" }]);
      const where = await streetsWith(car._id);
      expect(where).toHaveLength(1);
      expect(["B", "C"]).toContain(where[0]);
    }
  }, 30000);

  it("a failed write while moving rolls the whole move back", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });
    const spy = vi.spyOn(Calles, "updateMany").mockRejectedValueOnce(new Error("simulated write failure"));

    try {
      const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({ message: "Internal server error. Check the server console" });
    } finally {
      spy.mockRestore();
    }
    expect((await Calles.findById(calleA._id)).coches.map(String)).toEqual([car._id.toString()]);
    expect((await Calles.findById(calleB._id)).coches).toEqual([]);
  });

  it("deleting a car while it is being parked never leaves its id on a street", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();

    for (let i = 0; i < ITERATIONS; i++) {
      const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });

      // start the park a little later each time (0-3 ms) to walk it across the delete's steps
      const del = api().delete(`/api/car/${car._id}`).set("Authorization", auth).then((r) => r);
      await new Promise((resolve) => setTimeout(resolve, i % 4));
      const [park, delRes] = await Promise.all([
        api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth),
        del,
      ]);

      expect(delRes.status).toBe(200);
      expect(delRes.body).toBe("Coche borrado");
      expect([200, 404]).toContain(park.status);
      if (park.status === 404) expect(park.body).toBe("Coche no encontrado");
      expect(await Cars.exists({ _id: car._id })).toBeNull();
      expect(await streetsWith(car._id)).toEqual([]);
    }
  }, 30000);

  it("the internal lock written by parking is not sent to clients and does not touch updatedAt", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle();
    const before = await api().get(`/api/car/${car._id}`).set("Authorization", auth);

    await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth).expect(200);

    const after = await api().get(`/api/car/${car._id}`).set("Authorization", auth);
    expect(after.status).toBe(200);
    expect(after.body).toEqual(before.body);
    const list = await api().get("/api/car").set("Authorization", auth);
    expect(list.status).toBe(200);
    const { aparcadoDesde } = list.body[0];
    expect(aparcadoDesde).toEqual(expect.any(String));
    expect(new Date(aparcadoDesde).toISOString()).toBe(aparcadoDesde);
    expect(list.body).toEqual([{ ...before.body, aparcadoDesde }]);
    const street = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(street.body.coches).toEqual([before.body]);
  });

  it("four parallel parks on the last free space all succeed (S4 fase 1)", async () => {
    const { user, auth } = await loginAs();
    const parked = await Promise.all([1, 2, 3].map((n) => Cars.create({ modelo: `P${n}`, matricula: "1234ABC", owner: user._id })));
    const calle = await createCalle({ numAparcamientos: 4, coches: parked.map((c) => c._id) });
    const cars = await Promise.all([1, 2, 3, 4].map((n) => Cars.create({ modelo: `N${n}`, matricula: "1234ABC", owner: user._id })));

    const responses = await Promise.all(
      cars.map((car) => api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth))
    );

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    for (const r of responses) expect(r.body).toEqual({ message: "Coche añadido a la calle" });
    expect((await Calles.findById(calle._id)).coches).toHaveLength(7);
  }, 30000);

  // Regression probes from the independent verification of T6.
  it("a server-rejected pull while moving rolls the whole move back", async () => {
    const { user, auth } = await loginAs();
    const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });
    const db = mongoose.connection.db;
    // the database itself rejects any write to street A, so the pull fails
    await db.command({ collMod: "calles", validator: { $expr: { $ne: ["$name", "A"] } }, validationLevel: "strict", validationAction: "error" });
    let res;
    try {
      res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);
    } finally {
      await db.command({ collMod: "calles", validator: {}, validationLevel: "off" });
    }

    expect(res.status).toBe(500);
    expect((await Calles.collection.findOne({ _id: calleA._id })).coches.map(String)).toEqual([car._id.toString()]);
    expect((await Calles.collection.findOne({ _id: calleB._id })).coches).toEqual([]);
    expect((await Cars.collection.findOne({ _id: car._id })).parkVersion).toBeUndefined();
  });

  it("deleting a car while it is being moved never leaves its id on a street", async () => {
    const { user, auth } = await loginAs();
    const calleA = await createCalle({ name: "A" });
    const calleB = await createCalle({ name: "B" });
    for (let i = 0; i < ITERATIONS; i++) {
      const car = await Cars.create({ modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
      await Calles.updateOne({ _id: calleA._id }, { $set: { coches: [car._id] } });
      const [move, del] = await Promise.all([
        api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth),
        api().delete(`/api/car/${car._id}`).set("Authorization", auth),
      ]);
      expect(del.status).toBe(200);
      expect([200, 404]).toContain(move.status);
      expect(await streetsWith(car._id)).toEqual([]);
    }
  }, 30000);

  it("a move and a new park racing for the last space both succeed (S4 fase 1)", async () => {
    const { user, auth } = await loginAs();
    const moving = await Cars.create({ modelo: "M", matricula: "1234ABC", owner: user._id });
    const fresh = await Cars.create({ modelo: "F", matricula: "1234ABC", owner: user._id });
    const calleA = await createCalle({ name: "A", coches: [moving._id] });
    const calleB = await createCalle({ name: "B", numAparcamientos: 1 });

    const res = await Promise.all(
      [moving, fresh].map((c) => api().post(`/api/calle/${calleB._id}/coches/${c._id}`).set("Authorization", auth))
    );

    expect(res.map((r) => r.status)).toEqual([200, 200]);
    const onB = (await Calles.findById(calleB._id)).coches.map(String);
    expect(onB.sort()).toEqual([moving._id.toString(), fresh._id.toString()].sort());
    expect((await Calles.findById(calleA._id)).coches).toEqual([]);
  });
});

async function forgedAdminToken() {
  const { createRequire } = await import("node:module");
  const jwt = createRequire(import.meta.url)("jsonwebtoken");
  return jwt.sign({ _id: unknownId(), role: "admin" }, "not-the-secret", { algorithm: "HS256" });
}

// S7: invalid street data answers 400 (not 500) and stores nothing.
describe("street validation (S7)", () => {
  const NUM_MSG = "El número de aparcamientos debe ser un número entero mayor o igual que 0";

  it.each([
    ["a missing name", { name: undefined }, "El nombre de la calle es obligatorio"],
    ["an empty name", { name: "" }, "El nombre de la calle es obligatorio"],
    ["a missing numAparcamientos", { numAparcamientos: undefined }, "El número de aparcamientos es obligatorio"],
    ["a negative numAparcamientos", { numAparcamientos: -1 }, NUM_MSG],
    ["a non-integer numAparcamientos", { numAparcamientos: 1.5 }, NUM_MSG],
    ["a non-numeric numAparcamientos", { numAparcamientos: "muchos" }, NUM_MSG],
  ])("POST rejects %s with 400 and stores nothing", async (_case, override, errorMessage) => {
    const { auth } = await loginAs({ role: "admin" });
    const res = await api().post("/api/calle").set("Authorization", auth).send({ ...newCalleBody, ...override });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage });
    expect(await Calles.countDocuments()).toBe(0);
  });

  it("POST accepts 0 spaces and a numeric string from a form", async () => {
    const { auth } = await loginAs({ role: "admin" });
    await api().post("/api/calle").set("Authorization", auth).send({ ...newCalleBody, numAparcamientos: 0 }).expect(201);
    await api().post("/api/calle").set("Authorization", auth).send({ ...newCalleBody, name: "Alcalá", numAparcamientos: "7" }).expect(201);
    expect((await Calles.find().sort({ name: 1 })).map((c) => c.numAparcamientos)).toEqual([7, 0]);
  });

  it.each([
    ["a negative numAparcamientos", { numAparcamientos: -1 }, NUM_MSG],
    ["a non-integer numAparcamientos", { numAparcamientos: 2.5 }, NUM_MSG],
    ["an empty name", { name: "" }, "El nombre de la calle es obligatorio"],
    ["a null numAparcamientos", { numAparcamientos: null }, "El número de aparcamientos es obligatorio"],
  ])("PATCH rejects %s with 400 and leaves the street unchanged", async (_case, body, errorMessage) => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();
    const before = await Calles.collection.findOne({ _id: calle._id });

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage });
    expect(await Calles.collection.findOne({ _id: calle._id })).toEqual(before);
  });

  it("PATCH leaves the omitted fields unchanged", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const calle = await createCalle();

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ name: "Alcalá" });

    expect(res.status).toBe(200);
    expect(res.body).toBe("todo bien, documento actualizado");
    const stored = await Calles.findById(calle._id);
    expect(stored).toMatchObject({ name: "Alcalá", numAparcamientos: 10 });
    expect([...stored.positionMarker]).toEqual([40.42, -3.7]);
  });
});

describe("street validation with several invalid fields (S7)", () => {
  it("POST joins every message in field order", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const res = await api().post("/api/calle").set("Authorization", auth).send({ positionMarker: [1, 2] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      errorMessage: "El nombre de la calle es obligatorio. El número de aparcamientos es obligatorio",
    });
    expect(await Calles.countDocuments()).toBe(0);
  });
});

describe("invalid street data (S7)", () => {
  it("PATCH with a valid name and an invalid numAparcamientos changes nothing", async () => {
    const { auth } = await loginAs({ username: "adm", role: "admin" });
    const calle = await Calles.create({ name: "C", numAparcamientos: 3, positionMarker: [1, 2] });

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ name: "NEW", numAparcamientos: -3 });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "El número de aparcamientos debe ser un número entero mayor o igual que 0" });
    const after = await Calles.collection.findOne({ _id: calle._id });
    expect([after.name, after.numAparcamientos, after.positionMarker]).toEqual(["C", 3, [1, 2]]);
  });

  // a value of the wrong type in a field without its own message must not echo
  // Mongoose's English "Cast to ..." text (which repeats the client's input)
  it("POST with a wrongly typed positionMarker answers a generic 400 and stores nothing", async () => {
    const { auth } = await loginAs({ username: "adm", role: "admin" });

    const res = await api().post("/api/calle").set("Authorization", auth).send({ name: "P", numAparcamientos: 1, positionMarker: ["abc"] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "Formato de datos no válido" });
    expect(await Calles.countDocuments()).toBe(0);
  });

  it("POST with a wrong type and a missing field reports the field and the generic format error", async () => {
    const { auth } = await loginAs({ username: "adm", role: "admin" });

    const res = await api().post("/api/calle").set("Authorization", auth).send({ numAparcamientos: 1, positionMarker: ["abc"] });

    expect(res.status).toBe(400);
    expect(res.body.errorMessage.split(". ").sort()).toEqual(["El nombre de la calle es obligatorio", "Formato de datos no válido"]);
    expect(await Calles.countDocuments()).toBe(0);
  });

  it("PATCH with a wrongly typed positionMarker answers a generic 400 and changes nothing", async () => {
    const { auth } = await loginAs({ username: "adm", role: "admin" });
    const calle = await Calles.create({ name: "C", numAparcamientos: 3, positionMarker: [1, 2] });

    const res = await api().patch(`/api/calle/${calle._id}`).set("Authorization", auth).send({ positionMarker: ["x"] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "Formato de datos no válido" });
    expect((await Calles.collection.findOne({ _id: calle._id })).positionMarker).toEqual([1, 2]);
  });

  it.each(["post", "delete"])("%s favoritos with a malformed street id answers a generic 400 and changes nothing", async (method) => {
    const { user, auth } = await loginAs();

    const res = await api()[method]("/api/calle/favoritos/not-an-id").set("Authorization", auth);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "Formato de datos no válido" });
    expect((await User.collection.findOne({ _id: user._id })).favoritos).toEqual([]);
  });
});

// Express 5 forwards a rejected async handler to the central error handler
// (the routes have no try/catch of their own): it must answer the generic 500.
describe("async handler failures", () => {
  it("GET favoritos with a valid token for a deleted user answers the generic 500", async () => {
    const { user, auth } = await loginAs();
    await User.deleteOne({ _id: user._id });

    const res = await api().get("/api/calle/favoritos").set("Authorization", auth);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Internal server error. Check the server console" });
  });
});
