// Avisos de vecinos como eventos (S3, S4, S8): aparcar escribe `aparcado`, el
// dueño al liberar escribe `hueco_libre`, y POST /api/calle/:calleId/eventos
// acepta solo las respuestas de los vecinos. Los eventos se leen de la colección
// directamente porque todavía no hay ninguna ruta que los liste.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { api, Calles, Cars, connected, Eventos, loginAs, mongoose } from "./helpers.mjs";

beforeAll(connected);

const createCalle = (overrides = {}) =>
  Calles.create({ name: "Feria", numAparcamientos: 10, positionMarker: [37.4, -5.98], ...overrides });
const ownCar = (owner, modelo = "Ibiza") => Cars.create({ modelo, matricula: "1234ABC", owner });
const unknownId = () => new mongoose.Types.ObjectId().toString();
const eventos = () => mongoose.connection.collection("eventos");
const storedEvents = () => eventos().find().sort({ _id: 1 }).toArray();
const cochesOf = async (calle) => (await Calles.findById(calle._id)).coches.map(String);
const snapshot = async () => JSON.stringify(await Calles.find().sort({ _id: 1 }).lean());

const myCars = async (auth) => (await api().get("/api/car").set("Authorization", auth).expect(200)).body;

describe("aparcadoDesde (S9)", () => {
  it("keeps the arrival across edits, repeat parks and unrelated removals, resets on move and clears on departure", async () => {
    const arrivalTime = "2026-12-15T09:00:00.000Z";
    const moveTime = "2026-12-15T09:01:00.000Z";
    const fecha = Eventos.schema.path("fecha");
    const originalDefault = fecha.defaultValue;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(arrivalTime) });
    try {
      // The schema captured the real Date.now when helpers loaded the model.
      fecha.default(() => Date.now());
      const { user, auth } = await loginAs();
      const car = await ownCar(user._id);
      const a = await createCalle();
      const b = await createCalle({ name: "Relator" });
      const pathA = `/api/calle/${a._id}/coches/${car._id}`;
      const pathB = `/api/calle/${b._id}/coches/${car._id}`;
      await api().post(pathA).set("Authorization", auth).expect(200);
      const [{ aparcadoDesde }] = await myCars(auth);
      expect(aparcadoDesde).toBe((await storedEvents())[0].fecha.toISOString());
      expect(aparcadoDesde).toBe(arrivalTime);

      vi.setSystemTime(new Date(moveTime));
      await api().patch(`/api/car/${car._id}`).set("Authorization", auth)
        .send({ color: "azul", aparcadoDesde: "2000-01-01" }).expect(200);
      await api().post(pathA).set("Authorization", auth).expect(200);
      await api().delete(pathB).set("Authorization", auth).expect(200);
      expect((await myCars(auth))[0]).toMatchObject({ color: "azul", aparcadoDesde });

      await api().post(pathB).set("Authorization", auth).expect(200);
      const moved = (await myCars(auth))[0].aparcadoDesde;
      expect(moved).toBe((await storedEvents())[1].fecha.toISOString());
      expect(moved).toBe(moveTime);
      expect(Date.parse(moved)).toBeGreaterThan(Date.parse(aparcadoDesde));
      await api().delete(pathB).set("Authorization", auth).expect(200);
      expect((await myCars(auth))[0]).not.toHaveProperty("aparcadoDesde");
    } finally {
      vi.useRealTimers();
      fecha.default(originalDefault);
    }
  });

  it("does not infer legacy arrivals or expose another car's time; admin cleanup clears it", async () => {
    const { user, auth } = await loginAs();
    const { auth: admin } = await loginAs({ username: "admin", role: "admin" });
    const legacy = await ownCar(user._id);
    const car = await ownCar(user._id, "León");
    const calle = await createCalle({ coches: [legacy._id] });
    const path = `/api/calle/${calle._id}/coches/${car._id}`;
    await api().post(path).set("Authorization", auth).expect(200);
    await api().post(`/api/calle/${calle._id}/coches/${legacy._id}`).set("Authorization", auth).expect(200);
    const cars = await myCars(auth);
    expect(cars.find(c => c.modelo === "Ibiza")).not.toHaveProperty("aparcadoDesde");
    expect(cars.find(c => c.modelo === "León").aparcadoDesde).toEqual(expect.any(String));
    expect(await myCars(admin)).toEqual([]);
    await api().get(`/api/car/${car._id}`).set("Authorization", admin).expect(404, '"Coche no encontrado"');
    for (const url of ["/api/calle", `/api/calle/${calle._id}`, "/api/calle/publico"]) {
      const req = api().get(url);
      if (!url.endsWith("/publico")) req.set("Authorization", admin);
      expect((await req.expect(200)).text).not.toContain("aparcadoDesde");
    }
    await api().delete(path).set("Authorization", admin).expect(200);
    for (const own of await myCars(auth)) expect(own).not.toHaveProperty("aparcadoDesde");
  });

  it.each(["post", "delete"])("treats uppercase car IDs as the same car on %s", async (method) => {
    const { user, auth } = await loginAs();
    const carId = "abcdefabcdefabcdefabcdef";
    await Cars.create({ _id: carId, modelo: "Ibiza", matricula: "1234ABC", owner: user._id });
    const calle = await createCalle();
    const streetPath = `/api/calle/${calle._id}`;
    await api().post(`${streetPath}/coches/${carId}`).set("Authorization", auth).expect(200);
    const before = await myCars(auth);
    expect(before[0]).toHaveProperty("aparcadoDesde");

    const repeats = method === "post";
    await api()[method](`${streetPath}/coches/${carId.toUpperCase()}`).set("Authorization", auth)
      .expect(200, { message: repeats ? "Coche añadido a la calle" : "Coche quitado de la calle" });

    const { aparcadoDesde, ...withoutArrival } = before[0];
    const street = await api().get(streetPath).set("Authorization", auth).expect(200);
    expect({
      cars: await myCars(auth),
      streetCars: street.body.coches.map(car => car._id),
      types: (await storedEvents()).map(event => event.tipo),
    }).toEqual({
      cars: repeats ? before : [withoutArrival],
      streetCars: repeats ? [carId] : [],
      types: repeats ? ["aparcado"] : ["aparcado", "hueco_libre"],
    });
  });

  it("rolls back occupied street deletion when clearing arrival times fails", async () => {
    const { user, auth } = await loginAs({ role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const path = `/api/calle/${calle._id}`;
    await api().post(`${path}/coches/${car._id}`).set("Authorization", auth).expect(200);
    const carsBefore = await myCars(auth);
    expect(carsBefore[0]).toHaveProperty("aparcadoDesde");
    const streetBefore = (await api().get(path).set("Authorization", auth).expect(200)).body;
    const eventsBefore = await storedEvents();
    const spy = vi.spyOn(Cars, "updateMany").mockRejectedValueOnce(new Error("simulated arrival cleanup failure"));
    try {
      await api().delete(path).set("Authorization", auth)
        .expect(500, { message: "Internal server error. Check the server console" });
    } finally {
      spy.mockRestore();
    }
    expect(await myCars(auth)).toEqual(carsBefore);
    await api().get(path).set("Authorization", auth).expect(200, streetBefore);
    expect(await storedEvents()).toEqual(eventsBefore);
  });

  it("clears arrivals when an admin deletes the occupied street", async () => {
    const { user, auth } = await loginAs({ role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle();
    await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth).expect(200);
    expect((await myCars(auth))[0]).toHaveProperty("aparcadoDesde");
    await api().delete(`/api/calle/${calle._id}`).set("Authorization", auth).expect(200);
    expect((await myCars(auth))[0]).not.toHaveProperty("aparcadoDesde");
  });
});

describe("park writes an aparcado event (S3)", () => {
  it("stores one aparcado event with the user, fuente vecino and the current date", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const before = Date.now();

    const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    const [evento] = events;
    expect(evento).toMatchObject({ tipo: "aparcado", fuente: "vecino" });
    expect(evento.calle.toString()).toBe(calle._id.toString());
    expect(evento.usuario.toString()).toBe(user._id.toString());
    expect(evento.valor).toBeUndefined();
    expect(evento.fecha).toBeInstanceOf(Date);
    expect(evento.fecha.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(evento.fecha.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  });

  it("re-parking the same car in the same calle writes no second event and suppresses the survey", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const path = `/api/calle/${calle._id}/coches/${car._id}`;
    const origin = process.env.ORIGIN || "http://localhost:3000";

    const first = await api().post(path).set("Authorization", auth)
      .expect(200, { message: "Coche añadido a la calle" });
    await api().post(path).set({ Authorization: auth, Origin: origin })
      .expect(200, { message: "Coche añadido a la calle" })
      .expect("X-Preguntar-Huecos", "no")
      .expect("Access-Control-Allow-Origin", origin)
      .expect("Access-Control-Expose-Headers", "X-Preguntar-Huecos");
    expect(first.headers["x-preguntar-huecos"]).toBe("si");
    expect(await storedEvents()).toHaveLength(1);
    expect(await cochesOf(calle)).toEqual([car._id.toString()]);
  });

  it("moving a car from A to B writes one aparcado event for B", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });

    const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(await cochesOf(calleA)).toEqual([]);
    expect(await cochesOf(calleB)).toEqual([car._id.toString()]);
    const events = await storedEvents();
    expect(events.map((e) => [e.tipo, e.calle.toString()])).toEqual([["aparcado", calleB._id.toString()]]);
  });

  it("a rejected park writes no event and changes no calle", async () => {
    const { user: owner } = await loginAs({ username: "owner" });
    const { user, auth } = await loginAs({ username: "other" });
    const ajeno = await ownCar(owner._id);
    const propio = await ownCar(user._id, "León");
    const calle = await createCalle();
    const before = await snapshot();

    const responses = await Promise.all([
      api().post(`/api/calle/${calle._id}/coches/${ajeno._id}`).set("Authorization", auth),
      api().post(`/api/calle/${calle._id}/coches/${unknownId()}`).set("Authorization", auth),
      api().post(`/api/calle/${unknownId()}/coches/${propio._id}`).set("Authorization", auth),
      api().post(`/api/calle/${calle._id}/coches/not-an-id`).set("Authorization", auth),
    ]);

    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(responses.map((r) => r.body)).toEqual([
      "Coche no encontrado",
      "Coche no encontrado",
      "Calle no encontrada",
      { errorMessage: "Recurso no encontrado" },
    ]);
    for (const res of responses) {
      expect(res.headers["x-preguntar-huecos"]).toBeUndefined();
      expect(res.headers["access-control-expose-headers"]).toBeUndefined();
    }
    await api().post(`/api/calle/${calle._id}/coches/${propio._id}`)
      .expect(401, { errorMessage: "Token no valido o no hay token" })
      .expect((res) => {
        expect(res.headers["x-preguntar-huecos"]).toBeUndefined();
        expect(res.headers["access-control-expose-headers"]).toBeUndefined();
      });
    expect(await storedEvents()).toEqual([]);
    expect(await snapshot()).toBe(before);
  });

  it("a failed write while moving rolls the event back with the move", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });
    const spy = vi.spyOn(Calles, "updateMany").mockRejectedValueOnce(new Error("simulated write failure"));

    try {
      const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(await storedEvents()).toEqual([]);
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
    expect(await cochesOf(calleB)).toEqual([]);
    expect((await myCars(auth))[0]).not.toHaveProperty("aparcadoDesde");
  });
});

describe("X-Preguntar-Huecos (S5)", () => {
  const MIN = 60 * 1000;
  const parked = { message: "Coche añadido a la calle" };

  it("suppresses the survey for a fresh report hidden by public level 1", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const fecha = Eventos.schema.path("fecha");
    const originalDefault = fecha.defaultValue;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T09:00:00Z") });
    try {
      fecha.default(() => Date.now());
      await Eventos.create([
        { calle: calle._id, tipo: "hueco_libre", fecha: new Date(Date.now() - 13 * MIN) },
        { calle: calle._id, tipo: "hueco_libre", fecha: new Date(Date.now() - 12 * MIN) },
        { calle: calle._id, tipo: "huecos_vistos", valor: "pocos", fecha: new Date(Date.now() - 2 * MIN) },
      ]);
      await api().get("/api/calle/publico").expect(200).expect((res) => {
        expect(res.body[0].disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 12 });
      });
      const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`)
        .set("Authorization", auth).expect(200, parked);
      await api().get("/api/calle/publico").set("Origin", process.env.ORIGIN || "http://localhost:3000")
        .expect(200, [{
          _id: calle._id.toString(), name: calle.name, positionMarker: calle.positionMarker,
          disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 12 }, historico: null,
        }]).expect((publico) => {
          expect(publico.headers["x-preguntar-huecos"]).toBeUndefined();
          expect(publico.headers["access-control-expose-headers"]).toBeUndefined();
        });
      expect(res.headers["x-preguntar-huecos"]).toBe("no");
    } finally {
      vi.useRealTimers();
      fecha.default(originalDefault);
    }
  });

  it.each([[10 * MIN - 1, "no"], [10 * MIN, "si"]])(
    "uses a strict ten-minute cutoff for hueco_libre (%i ms old)", async (age, hint) => {
      const { user, auth } = await loginAs();
      const car = await ownCar(user._id);
      const calle = await createCalle();
      const other = await createCalle({ name: "Relator" });
      vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T09:00:00Z") });
      try {
        await Eventos.create([
          { calle: calle._id, tipo: "hueco_libre", fecha: new Date(Date.now() - age) },
          { calle: other._id, tipo: "huecos_vistos", valor: "varios", fecha: new Date() },
        ]);
        await api().post(`/api/calle/${calle._id}/coches/${car._id}`)
          .set("Authorization", auth).expect(200, parked).expect("X-Preguntar-Huecos", hint);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("keeps the parking and suppresses the survey if checking reports fails", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const spy = vi.spyOn(Eventos, "exists").mockRejectedValueOnce(new Error("simulated report lookup failure"));
    try {
      const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`)
        .set("Authorization", auth).expect(200, parked);
      const street = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth).expect(200);
      expect(street.body.coches.map((c) => c._id)).toEqual([car._id.toString()]);
      expect((await myCars(auth))[0].aparcadoDesde).toEqual(expect.any(String));
      expect(res.headers["x-preguntar-huecos"]).toBe("no");
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("event writes fail or race safely (S3, S4)", () => {
  it("a failed aparcado write while moving A to B answers 500, stores nothing and keeps the car on A", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });
    const spy = vi.spyOn(Eventos, "create").mockRejectedValueOnce(new Error("simulated event write failure"));

    try {
      const res = await api().post(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(await storedEvents()).toEqual([]);
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
    expect(await cochesOf(calleB)).toEqual([]);
  });

  it("a failed hueco_libre write while the owner unparks answers 500, stores nothing and keeps the car parked", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });
    const spy = vi.spyOn(Eventos, "create").mockRejectedValueOnce(new Error("simulated event write failure"));

    try {
      const res = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);
      expect(res.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect(await storedEvents()).toEqual([]);
    expect(await cochesOf(calle)).toEqual([car._id.toString()]);
  });

  it("four parallel owner unparks of the same car all answer 200 and write exactly one hueco_libre", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });

    const responses = await Promise.all(
      Array.from({ length: 4 }, () => api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth)),
    );

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await cochesOf(calle)).toEqual([]);
    expect((await storedEvents()).map((e) => e.tipo)).toEqual(["hueco_libre"]);
  });

  it("four parallel parks of the same car on the same calle all answer 200 and write exactly one aparcado", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle();

    const responses = await Promise.all(
      Array.from({ length: 4 }, () => api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth)),
    );

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await cochesOf(calle)).toEqual([car._id.toString()]);
    expect((await storedEvents()).map((e) => e.tipo)).toEqual(["aparcado"]);
  });

  it("four different cars parked in parallel on a calle with one plaza all answer 200 and write four aparcado", async () => {
    const { user, auth } = await loginAs();
    const cars = await Promise.all(["Ibiza", "León", "Arona", "Ateca"].map((modelo) => ownCar(user._id, modelo)));
    const calle = await createCalle({ numAparcamientos: 1 });

    const responses = await Promise.all(
      cars.map((car) => api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth)),
    );

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect((await cochesOf(calle)).sort()).toEqual(cars.map((c) => c._id.toString()).sort());
    const events = await storedEvents();
    expect(events.map((e) => e.tipo)).toEqual(["aparcado", "aparcado", "aparcado", "aparcado"]);
    expect(events.every((e) => e.calle.toString() === calle._id.toString())).toBe(true);
  });
});

describe("park no longer blocks on a full count (S4)", () => {
  it("parks on a calle whose count is full and writes the event", async () => {
    const { user, auth } = await loginAs();
    const parked = await ownCar(user._id);
    const car = await ownCar(user._id, "León");
    const calle = await createCalle({ numAparcamientos: 1, coches: [parked._id] });

    const res = await api().post(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche añadido a la calle" });
    expect(await cochesOf(calle)).toEqual([parked._id.toString(), car._id.toString()]);
    expect((await storedEvents()).map((e) => e.tipo)).toEqual(["aparcado"]);
    const details = await api().get(`/api/calle/${calle._id}`).set("Authorization", auth);
    expect(details.body).toMatchObject({ numAparcamientos: 1, numOcupados: 2, numLibres: 0 });
  });
});

describe("unpark writes hueco_libre only for the owner (S3)", () => {
  it("the owner unparking a parked car stores one hueco_libre event", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });

    const res = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche quitado de la calle" });
    expect(await cochesOf(calle)).toEqual([]);
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ tipo: "hueco_libre", fuente: "vecino" });
    expect(events[0].calle.toString()).toBe(calle._id.toString());
    expect(events[0].usuario.toString()).toBe(user._id.toString());
    expect(events[0].valor).toBeUndefined();
    expect(events[0].fecha).toBeInstanceOf(Date);
  });

  it("an admin who owns the car writes hueco_libre too", async () => {
    const { user, auth } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle({ coches: [car._id] });

    await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth).expect(200);

    const events = await storedEvents();
    expect(events.map((e) => [e.tipo, e.usuario.toString()])).toEqual([["hueco_libre", user._id.toString()]]);
  });

  it("the owner unparking a car that was not in that calle writes nothing", async () => {
    const { user, auth } = await loginAs();
    const car = await ownCar(user._id);
    const calleA = await createCalle({ name: "A", coches: [car._id] });
    const calleB = await createCalle({ name: "B" });

    const res = await api().delete(`/api/calle/${calleB._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche quitado de la calle" });
    expect(await storedEvents()).toEqual([]);
    expect(await cochesOf(calleA)).toEqual([car._id.toString()]);
  });

  it("soloPropietario rejects an admin who is not the owner, but lets the owner report departure (S9)", async () => {
    const { user, auth: owner } = await loginAs({ username: "owner" });
    const { auth: admin } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const streetPath = `/api/calle/${calle._id}`;
    const parkPath = `${streetPath}/coches/${car._id}`;
    const leavePath = `${parkPath}?soloPropietario=1`;
    await api().post(parkPath).set("Authorization", owner).expect(200);
    const streetBefore = (await api().get(streetPath).set("Authorization", owner).expect(200)).body;
    const carsBefore = await myCars(owner);
    const eventsBefore = await storedEvents();

    await api().delete(leavePath).set("Authorization", admin).expect(404, '"Coche no encontrado"');
    await api().get(streetPath).set("Authorization", owner).expect(200, streetBefore);
    expect(await myCars(owner)).toEqual(carsBefore);
    expect(await storedEvents()).toEqual(eventsBefore);

    await api().delete(leavePath).set("Authorization", owner).expect(200, { message: "Coche quitado de la calle" });
    const streetAfter = await api().get(streetPath).set("Authorization", owner).expect(200);
    expect(streetAfter.body.coches).toEqual([]);
    expect((await myCars(owner))[0]).not.toHaveProperty("aparcadoDesde");
    const eventsAfter = await storedEvents();
    expect(eventsAfter).toHaveLength(2);
    expect(eventsAfter).toContainEqual(eventsBefore[0]);
    expect(eventsAfter.find((event) => event.tipo === "hueco_libre")).toMatchObject({
      calle: calle._id, usuario: user._id, fuente: "vecino",
    });
  });

  it.each([
    ["repeated", "soloPropietario=1&soloPropietario=1"],
    ["empty", "soloPropietario="],
    ["other value", "soloPropietario=true"],
  ])("soloPropietario %s still rejects a non-owner admin without changes (S9)", async (_caso, query) => {
    const { user, auth: owner } = await loginAs({ username: "owner" });
    const { auth: admin } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(user._id);
    const calle = await createCalle();
    const streetPath = `/api/calle/${calle._id}`;
    const parkPath = `${streetPath}/coches/${car._id}`;
    await api().post(parkPath).set("Authorization", owner).expect(200);
    const streetBefore = (await api().get(streetPath).set("Authorization", owner).expect(200)).body;
    const carsBefore = await myCars(owner);
    const eventsBefore = await storedEvents();

    await api().delete(`${parkPath}?${query}`).set("Authorization", admin).expect(404, '"Coche no encontrado"');

    await api().get(streetPath).set("Authorization", owner).expect(200, streetBefore);
    expect(await myCars(owner)).toEqual(carsBefore);
    expect(await storedEvents()).toEqual(eventsBefore);
  });

  it("an admin removing another user's car is cleanup and writes nothing", async () => {
    const { user: owner } = await loginAs({ username: "owner" });
    const { auth } = await loginAs({ username: "admin1", role: "admin" });
    const car = await ownCar(owner._id);
    const calle = await createCalle({ coches: [car._id] });

    const res = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: "Coche quitado de la calle" });
    expect(await cochesOf(calle)).toEqual([]);
    expect(await storedEvents()).toEqual([]);
  });

  it("an admin removing a phantom car id writes nothing", async () => {
    const { auth } = await loginAs({ role: "admin" });
    const phantom = unknownId();
    const calle = await createCalle({ coches: [phantom] });

    await api().delete(`/api/calle/${calle._id}/coches/${phantom}`).set("Authorization", auth).expect(200);

    expect(await cochesOf(calle)).toEqual([]);
    expect(await storedEvents()).toEqual([]);
  });

  it("a rejected unpark writes no event and changes no calle", async () => {
    const { user: owner, auth: ownerAuth } = await loginAs({ username: "owner" });
    const { auth } = await loginAs({ username: "other" });
    const car = await ownCar(owner._id);
    const calle = await createCalle({ coches: [car._id] });
    const before = await snapshot();

    const notOwner = await api().delete(`/api/calle/${calle._id}/coches/${car._id}`).set("Authorization", auth);
    const unknownStreet = await api().delete(`/api/calle/${unknownId()}/coches/${car._id}`).set("Authorization", ownerAuth);

    expect([notOwner.status, unknownStreet.status]).toEqual([404, 404]);
    expect(notOwner.body).toBe("Coche no encontrado");
    expect(unknownStreet.body).toBe("Calle no encontrada");
    expect(await storedEvents()).toEqual([]);
    expect(await snapshot()).toBe(before);
  });
});

describe("POST /api/calle/:calleId/eventos (S8)", () => {
  const path = (calle) => `/api/calle/${calle._id ?? calle}/eventos`;
  const created = (calle, fields) => ({
    _id: expect.any(String),
    calle: calle._id.toString(),
    fuente: "vecino",
    fecha: expect.any(String),
    ...fields,
  });

  it.each(["ninguno", "pocos", "varios"])("stores huecos_vistos with valor %s and answers 201", async (valor) => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    const before = Date.now();

    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(created(calle, { tipo: "huecos_vistos", valor }));
    expect(new Date(res.body.fecha).getTime()).toBeGreaterThanOrEqual(before - 1000);
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ tipo: "huecos_vistos", valor, fuente: "vecino" });
    expect(events[0]._id.toString()).toBe(res.body._id);
    expect(events[0].calle.toString()).toBe(calle._id.toString());
    expect(events[0].usuario.toString()).toBe(user._id.toString());
  });

  it.each(["habia_sitio", "no_habia_sitio"])("stores %s without valor and answers 201", async (tipo) => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();

    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(created(calle, { tipo }));
    const events = await storedEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ tipo, fuente: "vecino" });
    expect(events[0].valor).toBeUndefined();
    expect(events[0].usuario.toString()).toBe(user._id.toString());
  });

  it("ignores usuario, fuente, fecha and calle sent by the client", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    const other = await createCalle({ name: "Relator" });

    const res = await api().post(path(calle)).set("Authorization", auth).send({
      tipo: "habia_sitio",
      usuario: unknownId(),
      fuente: "camara",
      fecha: "2020-01-01T00:00:00.000Z",
      calle: other._id.toString(),
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual(created(calle, { tipo: "habia_sitio" }));
    expect(res.body.fecha).not.toBe("2020-01-01T00:00:00.000Z");
    const [evento] = await storedEvents();
    expect(evento.usuario.toString()).toBe(user._id.toString());
    expect(evento.calle.toString()).toBe(calle._id.toString());
    expect(evento.fuente).toBe("vecino");
  });

  const TIPO_MSG = "El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio";
  const VALOR_MSG = "El valor debe ser ninguno, pocos o varios";

  it.each([
    ["tipo aparcado", { tipo: "aparcado" }, TIPO_MSG],
    ["tipo hueco_libre", { tipo: "hueco_libre" }, TIPO_MSG],
    ["tipo recuento", { tipo: "recuento", valor: 3 }, TIPO_MSG],
    ["an unknown tipo", { tipo: "otro" }, TIPO_MSG],
    ["a missing tipo", {}, TIPO_MSG],
    ["a tipo that is not a string", { tipo: ["habia_sitio"] }, TIPO_MSG],
    ["huecos_vistos without valor", { tipo: "huecos_vistos" }, "Indica cuántos huecos viste: ninguno, pocos o varios"],
    ["huecos_vistos with an empty valor", { tipo: "huecos_vistos", valor: "" }, "Indica cuántos huecos viste: ninguno, pocos o varios"],
    ["huecos_vistos with an unknown valor", { tipo: "huecos_vistos", valor: "muchos" }, VALOR_MSG],
    ["huecos_vistos with a valor that is not a string", { tipo: "huecos_vistos", valor: { n: 2 } }, VALOR_MSG],
    ["habia_sitio with a valor", { tipo: "habia_sitio", valor: "pocos" }, "Solo los eventos huecos_vistos llevan valor"],
    ["no_habia_sitio with a valor", { tipo: "no_habia_sitio", valor: "ninguno" }, "Solo los eventos huecos_vistos llevan valor"],
    ["habia_sitio with a null valor", { tipo: "habia_sitio", valor: null }, "Solo los eventos huecos_vistos llevan valor"],
    ["habia_sitio with an empty valor", { tipo: "habia_sitio", valor: "" }, "Solo los eventos huecos_vistos llevan valor"],
  ])("rejects %s with 400, stores nothing and leaves the calle unchanged", async (_case, body, errorMessage) => {
    const { auth } = await loginAs();
    const calle = await createCalle();
    const before = await snapshot();

    const res = await api().post(path(calle)).set("Authorization", auth).send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage });
    expect(await storedEvents()).toEqual([]);
    expect(await snapshot()).toBe(before);
  });

  it("answers 404 for an unknown calle and stores nothing", async () => {
    const { auth } = await loginAs();
    await createCalle();

    const res = await api().post(path(unknownId())).set("Authorization", auth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(404);
    expect(res.body).toBe("Calle no encontrada");
    expect(await storedEvents()).toEqual([]);
  });

  it("answers 404 for a malformed calle id and stores nothing", async () => {
    const { auth } = await loginAs();

    const res = await api().post(path("not-an-id")).set("Authorization", auth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ errorMessage: "Recurso no encontrado" });
    expect(await storedEvents()).toEqual([]);
  });

  it("answers 401 without a token and stores nothing", async () => {
    const calle = await createCalle();

    const res = await api().post(path(calle)).send({ tipo: "huecos_vistos", valor: "pocos" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ errorMessage: "Token no valido o no hay token" });
    expect(await storedEvents()).toEqual([]);
  });
});

describe("POST /api/calle/:calleId/eventos throttle (S14)", () => {
  const path = (calle) => `/api/calle/${calle._id}/eventos`;
  const THROTTLE = { errorMessage: "Ya has avisado hace poco en esta calle" };
  const MIN = 60 * 1000;
  const insertAgo = (calle, usuario, tipo, ms, valor) =>
    eventos().insertOne({ calle: calle._id, usuario, tipo, fuente: "vecino", fecha: new Date(Date.now() - ms), ...(valor ? { valor } : {}) });

  it("the same usuario sending the same tipo twice answers 429 the second time and stores nothing", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();

    await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor: "pocos" }).expect(201);
    const before = await snapshot();
    const again = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor: "varios" });

    expect(again.status).toBe(429);
    expect(again.body).toEqual(THROTTLE);
    const events = await storedEvents();
    expect(events.map((e) => [e.tipo, e.valor])).toEqual([["huecos_vistos", "pocos"]]);
    expect(await snapshot()).toBe(before);
  });

  it.each(["habia_sitio", "no_habia_sitio"])("throttles %s sent 9 min ago by the same usuario", async (tipo) => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    await insertAgo(calle, user._id, tipo, 9 * MIN);

    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo });

    expect(res.status).toBe(429);
    expect(res.body).toEqual(THROTTLE);
    expect(await storedEvents()).toHaveLength(1);
  });

  it("accepts the same tipo again after 10 min", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    await insertAgo(calle, user._id, "habia_sitio", 11 * MIN);

    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(201);
    expect(await storedEvents()).toHaveLength(2);
  });

  it("another usuario is not affected", async () => {
    const { user: ana } = await loginAs({ username: "ana" });
    const { user: luis, auth: luisAuth } = await loginAs({ username: "luis" });
    const calle = await createCalle();
    await insertAgo(calle, ana._id, "habia_sitio", 1 * MIN);

    const res = await api().post(path(calle)).set("Authorization", luisAuth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(201);
    const events = await storedEvents();
    expect(events.map((e) => e.usuario.toString())).toEqual([ana._id.toString(), luis._id.toString()]);
  });

  it("another tipo from the same usuario is not affected", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();

    await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor: "pocos" }).expect(201);
    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "no_habia_sitio" });

    expect(res.status).toBe(201);
    expect((await storedEvents()).map((e) => e.tipo)).toEqual(["huecos_vistos", "no_habia_sitio"]);
  });

  it("the same tipo on another calle is not affected", async () => {
    const { auth } = await loginAs();
    const feria = await createCalle();
    const relator = await createCalle({ name: "Relator" });

    await api().post(path(feria)).set("Authorization", auth).send({ tipo: "habia_sitio" }).expect(201);
    const res = await api().post(path(relator)).set("Authorization", auth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(201);
    expect(await storedEvents()).toHaveLength(2);
  });

  it("an aparcado or hueco_libre from park/unpark does not throttle the neighbour answers", async () => {
    const { user, auth } = await loginAs();
    const calle = await createCalle();
    await insertAgo(calle, user._id, "aparcado", 1 * MIN);
    await insertAgo(calle, user._id, "hueco_libre", 1 * MIN);

    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "habia_sitio" });

    expect(res.status).toBe(201);
  });

  it("an invalid request is still a 400, not a 429", async () => {
    const { auth } = await loginAs();
    const calle = await createCalle();

    await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor: "pocos" }).expect(201);
    const res = await api().post(path(calle)).set("Authorization", auth).send({ tipo: "huecos_vistos", valor: "muchos" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ errorMessage: "El valor debe ser ninguno, pocos o varios" });
    expect(await storedEvents()).toHaveLength(1);
  });
});
