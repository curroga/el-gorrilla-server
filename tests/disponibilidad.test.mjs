// Niveles de disponibilidad de una calle (S6) con las formas de respuesta de S7.
// Funciones puras: los eventos son objetos {tipo, valor, fecha} de UNA calle.
// Las fechas llevan el desfase de Madrid explícito (+01:00 invierno, +02:00 verano).
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { CONFIG, calcularDisponibilidad } = require("../services/disponibilidad");

const ev = (tipo, fecha, valor) => (valor === undefined ? { tipo, fecha: new Date(fecha) } : { tipo, valor, fecha: new Date(fecha) });
const at = (iso) => new Date(iso);
const MIN = 60 * 1000;
const minus = (iso, ms) => new Date(new Date(iso).getTime() - ms);

// n llegadas en la franja de las 10 de días laborables anteriores al martes 15/12/2026
const llegadas = ({ conSitio, sinSitio, tipoConSitio = "aparcado" }) => {
  const days = ["2026-12-14", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07"];
  const out = [];
  for (let i = 0; i < conSitio; i++) out.push(ev(tipoConSitio, `${days[i % days.length]}T10:${String(10 + i).padStart(2, "0")}:00+01:00`));
  for (let i = 0; i < sinSitio; i++) out.push(ev("no_habia_sitio", `${days[i % days.length]}T10:${String(40 + i).padStart(2, "0")}:00+01:00`));
  return out;
};

const TUESDAY_10 = "2026-12-15T10:00:00+01:00";

describe("config (S6 hypotheses)", () => {
  it("keeps every S6 constant in one object", () => {
    expect(CONFIG).toEqual({
      zonaHoraria: "Europe/Madrid",
      ventanaAvisosMin: 15,
      semanasHistorico: 8,
      llegadasMinimas: 3,
      umbralNormalmente: 0.65,
      umbralDificil: 0.35,
      priorConSitio: 2,
      priorLlegadas: 4,
    });
  });
});

describe("worked example (S6): calle Feria, martes 10:00", () => {
  // 6 aparcado + 3 habia_sitio = 9 con sitio, 3 no_habia_sitio → 12 llegadas
  const base = [
    ...llegadas({ conSitio: 6, sinSitio: 3 }),
    ev("habia_sitio", "2026-12-14T10:50:00+01:00"),
    ev("habia_sitio", "2026-12-11T10:51:00+01:00"),
    ev("habia_sitio", "2026-12-10T10:52:00+01:00"),
    // no cuentan como llegadas
    ev("hueco_libre", "2026-12-14T10:05:00+01:00"),
    ev("huecos_vistos", "2026-12-14T10:06:00+01:00", "varios"),
  ];
  const ana = ev("hueco_libre", "2026-12-15T10:02:00+01:00");
  const luis = ev("aparcado", "2026-12-15T10:06:00+01:00");

  it("9 de 12 llegadas → 69 % → normalmente (nivel 2)", () => {
    expect(calcularDisponibilidad(base, at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "2", tipo: "historico", categoria: "normalmente", llegadas: 12 },
      historico: { categoria: "normalmente", llegadas: 12 },
    });
  });

  it("Ana avisa a las 10:02 → nivel 1 hace 0 min, histórico sigue en la ficha", () => {
    expect(calcularDisponibilidad([ana, ...base], at("2026-12-15T10:02:00+01:00"))).toEqual({
      disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 0 },
      historico: { categoria: "normalmente", llegadas: 12 },
    });
  });

  it("Luis aparca a las 10:06 → hueco consumido, vuelve a nivel 2 (Luis cuenta como llegada: 13)", () => {
    expect(calcularDisponibilidad([luis, ...base, ana], at("2026-12-15T10:06:00+01:00"))).toEqual({
      disponibilidad: { nivel: "2", tipo: "historico", categoria: "normalmente", llegadas: 13 },
      historico: { categoria: "normalmente", llegadas: 13 },
    });
  });
});

describe("base histórica thresholds (S6)", () => {
  const categoria = (conSitio, sinSitio) =>
    calcularDisponibilidad(llegadas({ conSitio, sinSitio }), at(TUESDAY_10)).historico;

  it("(12+2)/(16+4) = 0.70 → normalmente", () => {
    expect(categoria(12, 4)).toEqual({ categoria: "normalmente", llegadas: 16 });
  });
  it("exactly 0.65 ((11+2)/(16+4)) → a_veces", () => {
    expect(categoria(11, 5)).toEqual({ categoria: "a_veces", llegadas: 16 });
  });
  it("exactly 0.35 ((5+2)/(16+4)) → a_veces", () => {
    expect(categoria(5, 11)).toEqual({ categoria: "a_veces", llegadas: 16 });
  });
  it("(4+2)/(16+4) = 0.30 → dificil, shown as nivel 2", () => {
    expect(calcularDisponibilidad(llegadas({ conSitio: 4, sinSitio: 12 }), at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "2", tipo: "historico", categoria: "dificil", llegadas: 16 },
      historico: { categoria: "dificil", llegadas: 16 },
    });
  });
  it("habia_sitio counts as con sitio like aparcado", () => {
    expect(calcularDisponibilidad(llegadas({ conSitio: 12, sinSitio: 4, tipoConSitio: "habia_sitio" }), at(TUESDAY_10)).historico)
      .toEqual({ categoria: "normalmente", llegadas: 16 });
  });
  it("exactly 3 llegadas is enough", () => {
    expect(categoria(3, 0)).toEqual({ categoria: "normalmente", llegadas: 3 });
  });
  it("2 llegadas → historico null and nivel 3", () => {
    expect(calcularDisponibilidad(llegadas({ conSitio: 1, sinSitio: 1 }), at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "3", tipo: "sin_datos" },
      historico: null,
    });
  });
  it("2 llegadas with a recent hueco → nivel 1 and historico null", () => {
    const eventos = [...llegadas({ conSitio: 2, sinSitio: 0 }), ev("hueco_libre", "2026-12-15T09:55:00+01:00")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 5 },
      historico: null,
    });
  });
});

describe("window of the last 15 min: age < 15 min is inside (S6)", () => {
  it("hueco_libre 14:59 ago → nivel 1, minutos 14 (floor)", () => {
    const r = calcularDisponibilidad([{ tipo: "hueco_libre", fecha: minus(TUESDAY_10, 15 * MIN - 1000) }], at(TUESDAY_10));
    expect(r.disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 14 });
  });
  it.each([["15:00", 15 * MIN], ["15:01", 15 * MIN + 1000]])("hueco_libre %s ago → outside", (_, ms) => {
    expect(calcularDisponibilidad([{ tipo: "hueco_libre", fecha: minus(TUESDAY_10, ms) }], at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "3", tipo: "sin_datos" },
      historico: null,
    });
  });
  it("huecos_vistos 14:59 ago → nivel 1b, minutos 14", () => {
    const r = calcularDisponibilidad([{ tipo: "huecos_vistos", valor: "pocos", fecha: minus(TUESDAY_10, 15 * MIN - 1000) }], at(TUESDAY_10));
    expect(r.disponibilidad).toEqual({ nivel: "1b", tipo: "huecos_vistos", valor: "pocos", minutos: 14 });
  });
  it.each([["15:00", 15 * MIN], ["15:01", 15 * MIN + 1000]])("huecos_vistos %s ago → outside", (_, ms) => {
    const r = calcularDisponibilidad([{ tipo: "huecos_vistos", valor: "pocos", fecha: minus(TUESDAY_10, ms) }], at(TUESDAY_10));
    expect(r.disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
  });
});

describe("hueco_libre consumption (S6)", () => {
  it("two huecos and one aparcado → one left, the most recent shown", () => {
    const eventos = [
      ev("aparcado", "2026-12-15T09:58:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:50:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:55:00+01:00"),
    ];
    // the aparcado consumes the oldest (09:50); 09:55 remains
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
  });
  it("aparcado 09:52 consumes the 09:50 hueco; the later 09:55 hueco stays", () => {
    const eventos = [
      ev("hueco_libre", "2026-12-15T09:50:00+01:00"),
      ev("aparcado", "2026-12-15T09:52:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:55:00+01:00"),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
  });
  it("two huecos and two aparcados → none left", () => {
    const eventos = [
      ev("hueco_libre", "2026-12-15T09:50:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:55:00+01:00"),
      ev("aparcado", "2026-12-15T09:56:00+01:00"),
      ev("aparcado", "2026-12-15T09:57:00+01:00"),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
  });
  it("an aparcado before a hueco does not consume it", () => {
    const eventos = [ev("hueco_libre", "2026-12-15T09:55:00+01:00"), ev("aparcado", "2026-12-15T09:54:00+01:00")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
  });
  it("an aparcado at the same instant as a hueco does not consume it", () => {
    const eventos = [ev("aparcado", "2026-12-15T09:55:00+01:00"), ev("hueco_libre", "2026-12-15T09:55:00+01:00")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
  });
  it("an expired hueco (≥ 15 min old when the aparcado happens) is not pending: the aparcado consumes the recent one", () => {
    const eventos = [
      ev("hueco_libre", "2026-12-15T09:30:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:50:00+01:00"),
      ev("aparcado", "2026-12-15T09:52:00+01:00"),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
  });
  it("a hueco still pending when the aparcado happens is consumed even if it is now outside the window", () => {
    const eventos = [
      ev("hueco_libre", "2026-12-15T09:40:00+01:00"),
      ev("aparcado", "2026-12-15T09:50:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:51:00+01:00"),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 9 });
  });
});

describe("nivel 1b: huecos_vistos (S6)", () => {
  it.each(["ninguno", "pocos", "varios"])("valor %s", (valor) => {
    expect(calcularDisponibilidad([ev("huecos_vistos", "2026-12-15T09:57:30+01:00", valor)], at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1b", tipo: "huecos_vistos", valor, minutos: 2 },
      historico: null,
    });
  });
  it("the most recent huecos_vistos wins", () => {
    const eventos = [ev("huecos_vistos", "2026-12-15T09:58:00+01:00", "ninguno"), ev("huecos_vistos", "2026-12-15T09:50:00+01:00", "varios")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1b", tipo: "huecos_vistos", valor: "ninguno", minutos: 2 });
  });
});

describe("priority 1 > 1b > 2 > 3 (S6)", () => {
  const historico = llegadas({ conSitio: 9, sinSitio: 3 });
  const hueco = ev("hueco_libre", "2026-12-15T09:52:00+01:00");
  const vistos = ev("huecos_vistos", "2026-12-15T09:58:00+01:00", "varios");

  it("hueco + huecos_vistos + histórico → nivel 1", () => {
    expect(calcularDisponibilidad([vistos, hueco, ...historico], at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 8 },
      historico: { categoria: "normalmente", llegadas: 12 },
    });
  });
  it("huecos_vistos + histórico → nivel 1b with histórico", () => {
    expect(calcularDisponibilidad([vistos, ...historico], at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1b", tipo: "huecos_vistos", valor: "varios", minutos: 2 },
      historico: { categoria: "normalmente", llegadas: 12 },
    });
  });
  it("consumed hueco + huecos_vistos → nivel 1b", () => {
    const aparcado = ev("aparcado", "2026-12-15T09:59:00+01:00");
    expect(calcularDisponibilidad([vistos, hueco, aparcado], at(TUESDAY_10)).disponibilidad)
      .toEqual({ nivel: "1b", tipo: "huecos_vistos", valor: "varios", minutos: 2 });
  });
});

describe("day type and hour in Europe/Madrid (S6)", () => {
  const SATURDAY_10 = "2026-12-19T10:30:00+01:00";

  it("weekday events do not count on a Saturday; Saturday and Sunday count together", () => {
    const eventos = [
      ...llegadas({ conSitio: 9, sinSitio: 3 }), // weekdays
      ev("aparcado", "2026-12-12T10:05:00+01:00"), // Saturday
      ev("aparcado", "2026-12-13T10:15:00+01:00"), // Sunday
      ev("no_habia_sitio", "2026-12-06T10:59:00+01:00"), // Sunday
    ];
    expect(calcularDisponibilidad(eventos, at(SATURDAY_10)).historico).toEqual({ categoria: "a_veces", llegadas: 3 });
  });
  it("weekend events do not count on a weekday", () => {
    const eventos = [ev("aparcado", "2026-12-12T10:05:00+01:00"), ev("aparcado", "2026-12-13T10:15:00+01:00"), ev("aparcado", "2026-12-06T10:20:00+01:00")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toBeNull();
  });
  it("only the 10 h slot counts (10:00:00–10:59:59 in; 09:59 and 11:00 out)", () => {
    const eventos = [
      ev("no_habia_sitio", "2026-12-14T09:59:00+01:00"),
      ev("no_habia_sitio", "2026-12-14T11:00:00+01:00"),
      ev("aparcado", "2026-12-11T10:00:00+01:00"),
      ev("aparcado", "2026-12-10T10:59:59+01:00"),
      ev("aparcado", "2026-12-09T10:30:00+01:00"),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
  });
  it("uses the Madrid local day: Sunday 23:30 UTC is Monday 00:30 in Madrid (laborable)", () => {
    const eventos = [ev("aparcado", "2026-12-13T23:30:00Z"), ev("aparcado", "2026-12-06T23:40:00Z"), ev("aparcado", "2026-11-29T23:50:00Z")];
    expect(calcularDisponibilidad(eventos, at("2026-12-15T00:10:00+01:00")).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
    expect(calcularDisponibilidad(eventos, at("2026-12-13T00:10:00+01:00")).historico).toBeNull();
  });
  it("March DST change (29/03/2026): after the change 08:30 UTC is 10:30 CEST and matches 09:30 UTC (10:30 CET) the week before", () => {
    const ahora = at("2026-03-29T10:30:00+02:00"); // Sunday, after the change
    const cet10 = [ev("aparcado", "2026-03-22T10:05:00+01:00"), ev("aparcado", "2026-03-21T10:15:00+01:00"), ev("no_habia_sitio", "2026-03-15T10:55:00+01:00")];
    const sameUtcHour = [ev("aparcado", "2026-03-22T08:05:00Z"), ev("aparcado", "2026-03-21T08:15:00Z"), ev("aparcado", "2026-03-15T08:55:00Z")];
    expect(calcularDisponibilidad(cet10, ahora).historico).toEqual({ categoria: "a_veces", llegadas: 3 });
    expect(calcularDisponibilidad(sameUtcHour, ahora).historico).toBeNull();
  });
  it("March DST change day itself: events on the same Sunday before 02:00 CET and after 03:00 CEST get their own local hour", () => {
    const eventos = [ev("aparcado", "2026-03-29T01:10:00+01:00"), ev("aparcado", "2026-03-29T01:20:00+01:00"), ev("aparcado", "2026-03-29T01:30:00+01:00")];
    // 03:xx CEST is 01:xx UTC, but the slot is 03 h local, not 01 h
    expect(calcularDisponibilidad(eventos, at("2026-03-29T03:45:00+02:00")).historico).toBeNull();
    expect(calcularDisponibilidad(eventos, at("2026-03-29T01:45:00+01:00")).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
  });
  it("October DST change (25/10/2026): Monday 10:15 CET matches Monday 10:15 CEST the week before", () => {
    const ahora = at("2026-10-26T10:15:00+01:00");
    const cest10 = [ev("aparcado", "2026-10-19T10:15:00+02:00"), ev("aparcado", "2026-10-20T10:20:00+02:00"), ev("aparcado", "2026-10-23T10:25:00+02:00")];
    const sameUtcHour = [ev("aparcado", "2026-10-19T09:15:00Z"), ev("aparcado", "2026-10-20T09:20:00Z"), ev("aparcado", "2026-10-23T09:25:00Z")];
    expect(calcularDisponibilidad(cest10, ahora).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
    expect(calcularDisponibilidad(sameUtcHour, ahora).historico).toBeNull();
  });
});

describe("time limits (S6)", () => {
  it("events older than 8 weeks are ignored", () => {
    const recent = [ev("aparcado", "2026-12-14T10:10:00+01:00"), ev("aparcado", "2026-12-11T10:10:00+01:00")];
    const old = ev("aparcado", "2026-10-19T10:10:00+02:00"); // Monday, 8 weeks and 1 day before
    expect(calcularDisponibilidad([...recent, old], at(TUESDAY_10)).historico).toBeNull();
    const inside = ev("aparcado", "2026-10-21T10:10:00+02:00"); // Wednesday, within 8 weeks
    expect(calcularDisponibilidad([...recent, inside], at(TUESDAY_10)).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
  });
  it("future events are ignored: no nivel 1, no consumption, no llegadas", () => {
    const eventos = [
      ev("hueco_libre", "2026-12-15T10:01:00+01:00"),
      ev("huecos_vistos", "2026-12-15T10:01:00+01:00", "varios"),
      ev("aparcado", "2026-12-15T10:20:00+01:00"),
      ev("habia_sitio", "2026-12-15T10:30:00+01:00"),
      ev("hueco_libre", "2026-12-15T09:55:00+01:00"),
      ...llegadas({ conSitio: 1, sinSitio: 1 }),
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 5 },
      historico: null,
    });
  });
  it("empty input → nivel 3 and historico null", () => {
    expect(calcularDisponibilidad([], at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "3", tipo: "sin_datos" },
      historico: null,
    });
  });
  it("accepts a partial config override (window of 5 min)", () => {
    const eventos = [ev("hueco_libre", "2026-12-15T09:54:00+01:00")];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10), { ventanaAvisosMin: 5 }).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
  });
});

describe("fecha formats (advisory R3-001)", () => {
  it("accepts fecha as an ISO string", () => {
    expect(calcularDisponibilidad([{ tipo: "hueco_libre", fecha: "2026-12-15T09:55:00+01:00" }], at(TUESDAY_10)).disponibilidad)
      .toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
  });
  it("accepts fecha as epoch milliseconds", () => {
    const ms = new Date("2026-12-15T09:57:00+01:00").getTime();
    expect(calcularDisponibilidad([{ tipo: "huecos_vistos", valor: "varios", fecha: ms }], at(TUESDAY_10)).disponibilidad)
      .toEqual({ nivel: "1b", tipo: "huecos_vistos", valor: "varios", minutos: 3 });
  });
  it("ignores an event whose fecha cannot be parsed (no nivel 1, no consumption, no llegada)", () => {
    const eventos = [
      { tipo: "hueco_libre", fecha: "2026-12-15T09:55:00+01:00" },
      { tipo: "aparcado", fecha: "no es una fecha" },
      { tipo: "hueco_libre", fecha: "ayer" },
      ...llegadas({ conSitio: 2, sinSitio: 0 }),
      { tipo: "habia_sitio", fecha: "2026-13-45T10:10:00+01:00" },
    ];
    expect(calcularDisponibilidad(eventos, at(TUESDAY_10))).toEqual({
      disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: 5 },
      historico: null,
    });
  });
});

describe("one usuario cannot control a calle (S14)", () => {
  const de = (usuario, tipo, fecha, valor) => ({ ...ev(tipo, fecha, valor), usuario });

  describe("nivel 1: only the latest hueco_libre of each usuario counts", () => {
    it("two huecos from the same usuario and one aparcado → none left", () => {
      const eventos = [
        de("ana", "hueco_libre", "2026-12-15T09:50:00+01:00"),
        de("ana", "hueco_libre", "2026-12-15T09:55:00+01:00"),
        de("luis", "aparcado", "2026-12-15T09:57:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
    });
    it("the latest hueco of the usuario is the one shown", () => {
      const eventos = [de("ana", "hueco_libre", "2026-12-15T09:50:00+01:00"), de("ana", "hueco_libre", "2026-12-15T09:56:00+01:00")];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 4 });
    });
    it("huecos from two different usuarios and one aparcado → one left", () => {
      const eventos = [
        de("ana", "hueco_libre", "2026-12-15T09:50:00+01:00"),
        de("eva", "hueco_libre", "2026-12-15T09:55:00+01:00"),
        de("luis", "aparcado", "2026-12-15T09:57:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
    });
    it("park/unpark cycling by one usuario leaves at most one hueco", () => {
      const eventos = [
        de("ana", "hueco_libre", "2026-12-15T09:50:00+01:00"),
        de("ana", "aparcado", "2026-12-15T09:51:00+01:00"),
        de("ana", "hueco_libre", "2026-12-15T09:52:00+01:00"),
        de("ana", "aparcado", "2026-12-15T09:53:00+01:00"),
        de("ana", "hueco_libre", "2026-12-15T09:54:00+01:00"),
        de("luis", "aparcado", "2026-12-15T09:58:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
    });
    it("usuario ids are compared as text (ObjectId-like values)", () => {
      const id = (s) => ({ toString: () => s });
      const eventos = [
        de(id("a1"), "hueco_libre", "2026-12-15T09:50:00+01:00"),
        de(id("a1"), "hueco_libre", "2026-12-15T09:55:00+01:00"),
        de(id("l1"), "aparcado", "2026-12-15T09:57:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "3", tipo: "sin_datos" });
    });
    it("events without usuario (e.g. a future cámara) are not deduplicated", () => {
      const eventos = [
        ev("hueco_libre", "2026-12-15T09:50:00+01:00"),
        ev("hueco_libre", "2026-12-15T09:55:00+01:00"),
        de("luis", "aparcado", "2026-12-15T09:57:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1", tipo: "hueco_avisado", minutos: 5 });
    });
  });

  describe("nivel 1b: only the latest huecos_vistos of each usuario counts", () => {
    it("the usuario's latest answer replaces their earlier one", () => {
      const eventos = [de("ana", "huecos_vistos", "2026-12-15T09:58:00+01:00", "ninguno"), de("ana", "huecos_vistos", "2026-12-15T09:50:00+01:00", "varios")];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).disponibilidad).toEqual({ nivel: "1b", tipo: "huecos_vistos", valor: "ninguno", minutos: 2 });
    });
  });

  describe("base histórica: at most one llegada per usuario per local day and hour", () => {
    it("three no_habia_sitio from one usuario in the same slot count once", () => {
      const eventos = [
        de("ana", "no_habia_sitio", "2026-12-14T10:05:00+01:00"),
        de("ana", "no_habia_sitio", "2026-12-14T10:25:00+01:00"),
        de("ana", "no_habia_sitio", "2026-12-14T10:45:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10))).toEqual({ disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null });
    });
    it("the usuario's latest event in the slot is the one that counts", () => {
      const eventos = [
        de("ana", "aparcado", "2026-12-14T10:10:00+01:00"),
        de("ana", "no_habia_sitio", "2026-12-14T10:40:00+01:00"),
        de("eva", "habia_sitio", "2026-12-14T10:20:00+01:00"),
        de("luis", "habia_sitio", "2026-12-11T10:20:00+01:00"),
      ];
      // (2 + 2) / (3 + 4) = 0.57 → a_veces; if the earlier aparcado counted it would be normalmente
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toEqual({ categoria: "a_veces", llegadas: 3 });
    });
    it("the same usuario on three different days counts three times", () => {
      const eventos = [
        de("ana", "aparcado", "2026-12-14T10:10:00+01:00"),
        de("ana", "aparcado", "2026-12-11T10:10:00+01:00"),
        de("ana", "aparcado", "2026-12-10T10:10:00+01:00"),
      ];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
    });
    it("different usuarios in the same slot each count", () => {
      const eventos = ["ana", "eva", "luis"].map((u) => de(u, "aparcado", "2026-12-14T10:10:00+01:00"));
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
    });
    it("events without usuario in the same slot are not deduplicated", () => {
      const eventos = [ev("aparcado", "2026-12-14T10:05:00+01:00"), ev("aparcado", "2026-12-14T10:25:00+01:00"), ev("aparcado", "2026-12-14T10:45:00+01:00")];
      expect(calcularDisponibilidad(eventos, at(TUESDAY_10)).historico).toEqual({ categoria: "normalmente", llegadas: 3 });
    });
  });
});

describe("inicioVentanaEventos (R4-001)", () => {
  it("is ahora minus semanasHistorico weeks", () => {
    const { inicioVentanaEventos } = require("../services/disponibilidad");
    expect(inicioVentanaEventos(at(TUESDAY_10))).toEqual(new Date(at(TUESDAY_10).getTime() - 8 * 7 * 24 * 60 * MIN));
    expect(inicioVentanaEventos(at(TUESDAY_10), { semanasHistorico: 1 })).toEqual(new Date(at(TUESDAY_10).getTime() - 7 * 24 * 60 * MIN));
  });
});
