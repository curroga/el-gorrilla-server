// GET /api/calle/publico (S7, S14): el mapa público, sin login. Solo devuelve
// {_id, name, positionMarker, disponibilidad, historico} de cada calle; nada de
// coches, dueños, usuarios, cuentas de plazas ni favoritos.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { api, Calles, Cars, connected, Eventos, loginAs, mongoose, User } from "./helpers.mjs";

const require = createRequire(import.meta.url);
const jwt = require("jsonwebtoken");
const { inicioVentanaEventos } = require("../services/disponibilidad");

beforeAll(connected);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const PATH = "/api/calle/publico";
const KEYS = ["_id", "disponibilidad", "historico", "name", "positionMarker"];
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
// martes 15/12/2026 10:00 en Madrid
const TUESDAY_10 = new Date("2026-12-15T10:00:00+01:00");

const createCalle = (overrides = {}) =>
  Calles.create({ name: "Feria", numAparcamientos: 10, positionMarker: [37.4, -5.98], ...overrides });
const unknownId = () => new mongoose.Types.ObjectId();
const insertEventos = (docs) =>
  mongoose.connection.collection("eventos").insertMany(docs.map((d) => ({ fuente: "vecino", ...d })));
const forgedToken = () => jwt.sign({ _id: unknownId().toString(), role: "admin" }, "not-the-secret", { algorithm: "HS256" });
const freezeAt = (date) => vi.useFakeTimers({ toFake: ["Date"], now: date });

// una calle con todo lo que NO debe salir: coches con matrícula y dueño, ajuste
// del admin, eventos con usuario y un usuario que la tiene en favoritos
async function sensitiveFixture() {
  const { user } = await loginAs({ username: "vecina" });
  const car = await Cars.create({ modelo: "Ibiza", matricula: "9999ZZZ", color: "Rojo", owner: user._id });
  const calle = await createCalle({ coches: [car._id], ocupadosExternos: 3 });
  await User.findByIdAndUpdate(user._id, { $addToSet: { favoritos: calle._id } });
  await insertEventos([{ calle: calle._id, tipo: "hueco_libre", usuario: user._id, fecha: new Date(Date.now() - 2 * MIN) }]);
  return { user, car, calle };
}

const expectOnlyPublicFields = (body, { user, car }) => {
  expect(Array.isArray(body)).toBe(true);
  expect(body.length).toBeGreaterThan(0);
  for (const item of body) expect(Object.keys(item).sort()).toEqual(KEYS);
  const text = JSON.stringify(body);
  for (const leak of [car._id.toString(), user._id.toString(), "9999ZZZ", "vecina", "coches", "owner", "usuario",
    "ocupadosExternos", "numAparcamientos", "numOcupados", "numLibres", "favoritos"]) {
    expect(text).not.toContain(leak);
  }
};

describe("GET /api/calle/publico access (S7)", () => {
  it("answers 200 without a token with only the public fields", async () => {
    const fixture = await sensitiveFixture();

    const res = await api().get(PATH);

    expect(res.status).toBe(200);
    expectOnlyPublicFields(res.body, fixture);
    expect(res.body).toEqual([
      {
        _id: fixture.calle._id.toString(),
        name: "Feria",
        positionMarker: [37.4, -5.98],
        disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 2 },
        historico: null,
      },
    ]);
  });

  it.each([
    ["a token signed with another secret", () => `Bearer ${forgedToken()}`],
    ["a malformed token", () => "Bearer not-a-token"],
    ["a valid token", null],
  ])("ignores %s and returns the same public fields", async (_case, header) => {
    const fixture = await sensitiveFixture();
    const auth = header ? header() : (await loginAs({ username: "otro" })).auth;

    const res = await api().get(PATH).set("Authorization", auth);

    expect(res.status).toBe(200);
    expectOnlyPublicFields(res.body, fixture);
    expect(res.body.map((c) => c.disponibilidad)).toEqual([{ nivel: "1", tipo: "hueco_avisado", minutos: 2 }]);
  });

  it("returns an empty list when there are no calles", async () => {
    const res = await api().get(PATH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("does not collide with GET /api/calle/:calleId, which still needs a token", async () => {
    const calle = await createCalle();

    const detail = await api().get(`/api/calle/${calle._id}`);

    expect(detail.status).toBe(401);
    expect(detail.body).toEqual({ errorMessage: "Token no valido o no hay token" });
  });

  it("a calle without positionMarker still has the exact key set", async () => {
    await Calles.collection.insertOne({ name: "Sin marcador", numAparcamientos: 4 });

    const res = await api().get(PATH);

    expect(res.body).toEqual([
      { _id: expect.any(String), name: "Sin marcador", positionMarker: [], disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null },
    ]);
  });
});

describe("GET /api/calle/publico availability (S6, S7, S14)", () => {
  it("computes every level per calle with Madrid slots", async () => {
    freezeAt(TUESDAY_10);
    const [feria, relator, sanLuis, parras] = await Promise.all(
      ["Feria", "Relator", "San Luis", "Parras"].map((name) => createCalle({ name })),
    );
    const [ana, eva, luis] = [unknownId(), unknownId(), unknownId()];
    const now = TUESDAY_10.getTime();
    await insertEventos([
      // Feria: base histórica (3 laborables a las 10) y un hueco de hace 4 min
      { calle: feria._id, tipo: "aparcado", usuario: ana, fecha: new Date("2026-12-14T10:10:00+01:00") },
      { calle: feria._id, tipo: "habia_sitio", usuario: eva, fecha: new Date("2026-12-11T10:20:00+01:00") },
      { calle: feria._id, tipo: "no_habia_sitio", usuario: luis, fecha: new Date("2026-12-10T10:30:00+01:00") },
      { calle: feria._id, tipo: "hueco_libre", usuario: ana, fecha: new Date(now - 4 * MIN) },
      // Relator: huecos_vistos de hace 1 min
      { calle: relator._id, tipo: "huecos_vistos", valor: "varios", usuario: eva, fecha: new Date(now - MIN) },
      // San Luis: solo base histórica
      { calle: sanLuis._id, tipo: "aparcado", usuario: ana, fecha: new Date("2026-12-14T10:10:00+01:00") },
      { calle: sanLuis._id, tipo: "aparcado", usuario: eva, fecha: new Date("2026-12-11T10:20:00+01:00") },
      { calle: sanLuis._id, tipo: "aparcado", usuario: luis, fecha: new Date("2026-12-10T10:30:00+01:00") },
    ]);

    const res = await api().get(PATH);

    expect(res.status).toBe(200);
    const byName = Object.fromEntries(res.body.map((c) => [c.name, { disponibilidad: c.disponibilidad, historico: c.historico }]));
    expect(byName).toEqual({
      Feria: { disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 4 }, historico: { categoria: "a_veces", llegadas: 3 } },
      Relator: { disponibilidad: { nivel: "1b", tipo: "huecos_vistos", valor: "varios", minutos: 1 }, historico: null },
      "San Luis": {
        disponibilidad: { nivel: "2", tipo: "historico", categoria: "normalmente", llegadas: 3 },
        historico: { categoria: "normalmente", llegadas: 3 },
      },
      Parras: { disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null },
    });
    expect(res.body.map((c) => c._id).sort()).toEqual([feria, relator, sanLuis, parras].map((c) => c._id.toString()).sort());
  });

  it("one usuario repeating events cannot steer the calle (dedup per usuario)", async () => {
    freezeAt(TUESDAY_10);
    const calle = await createCalle();
    const ana = unknownId();
    const now = TUESDAY_10.getTime();
    await insertEventos([
      // tres no_habia_sitio de Ana en la misma franja cuentan como una llegada
      { calle: calle._id, tipo: "no_habia_sitio", usuario: ana, fecha: new Date("2026-12-14T10:05:00+01:00") },
      { calle: calle._id, tipo: "no_habia_sitio", usuario: ana, fecha: new Date("2026-12-14T10:25:00+01:00") },
      { calle: calle._id, tipo: "no_habia_sitio", usuario: ana, fecha: new Date("2026-12-14T10:45:00+01:00") },
      // dos huecos de Ana: solo cuenta el último, y lo consume un aparcado
      { calle: calle._id, tipo: "hueco_libre", usuario: ana, fecha: new Date(now - 10 * MIN) },
      { calle: calle._id, tipo: "hueco_libre", usuario: ana, fecha: new Date(now - 5 * MIN) },
      { calle: calle._id, tipo: "aparcado", usuario: unknownId(), fecha: new Date(now - 2 * MIN) },
    ]);

    const res = await api().get(PATH);

    expect(res.body).toEqual([
      { _id: calle._id.toString(), name: "Feria", positionMarker: [37.4, -5.98], disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null },
    ]);
  });

  it("ignores events of calles that no longer exist", async () => {
    const calle = await createCalle();
    await insertEventos([{ calle: unknownId(), tipo: "hueco_libre", usuario: unknownId(), fecha: new Date(Date.now() - MIN) }]);

    const res = await api().get(PATH);

    expect(res.body).toEqual([
      { _id: calle._id.toString(), name: "Feria", positionMarker: [37.4, -5.98], disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null },
    ]);
  });
});

describe("GET /api/calle/publico reads events in one bounded query (R4-001)", () => {
  it("one lean, projected query over the existing calles within the last 8 weeks", async () => {
    freezeAt(TUESDAY_10);
    const calles = await Promise.all(["Feria", "Relator", "San Luis"].map((name) => createCalle({ name })));
    const findEventos = vi.spyOn(Eventos, "find");
    const findCalles = vi.spyOn(Calles, "find");

    const res = await api().get(PATH);

    expect(res.status).toBe(200);
    expect(findEventos).toHaveBeenCalledTimes(1);
    const query = findEventos.mock.results[0].value;
    const filter = query.getFilter();
    expect(filter.calle.$in.map(String).sort()).toEqual(calles.map((c) => c._id.toString()).sort());
    expect(filter.fecha).toEqual({ $gt: inicioVentanaEventos(TUESDAY_10), $lte: TUESDAY_10 });
    expect(Object.keys(filter).sort()).toEqual(["calle", "fecha"]);
    expect(query.mongooseOptions().lean).toBeTruthy();
    expect(query.projection()).toEqual({ _id: 0, calle: 1, tipo: 1, valor: 1, usuario: 1, fecha: 1 });

    expect(findCalles).toHaveBeenCalledTimes(1);
    const callesQuery = findCalles.mock.results[0].value;
    expect(callesQuery.mongooseOptions().lean).toBeTruthy();
    expect(callesQuery.projection()).toEqual({ name: 1, positionMarker: 1 });
  });

  it("the event query is served by the {calle, fecha} index", async () => {
    const calle = await createCalle();
    const explain = await Eventos.find({ calle: { $in: [calle._id] }, fecha: { $gt: inicioVentanaEventos(new Date()), $lte: new Date() } })
      .explain("queryPlanner");
    const plan = JSON.stringify(explain);
    expect(plan).toContain("IXSCAN");
    expect(plan).toContain("calle_1_fecha_-1");
  });
});
