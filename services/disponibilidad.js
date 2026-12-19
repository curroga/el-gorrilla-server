// Niveles de disponibilidad de una calle (S6), calculados al leer a partir de
// sus eventos (ADR 0004). Funciones puras: no tocan la base de datos.
// Límites de abuso (S14): cada usuario cuenta una sola vez por calle en los
// niveles 1/1b y una sola llegada por día y hora local en la base histórica.
// Doc: docs/features/calles/disponibilidad.md

// Todas las constantes son HIPÓTESIS iniciales de la propuesta de producto (§3);
// se ajustarán con los datos reales del piloto.
const CONFIG = Object.freeze({
  // los días y las horas de la base histórica son los de Madrid (horario de verano incluido)
  zonaHoraria: "Europe/Madrid",
  // un hueco_libre o un huecos_vistos se muestra mientras tiene menos de estos minutos
  ventanaAvisosMin: 15,
  // semanas hacia atrás que entran en la base histórica
  semanasHistorico: 8,
  // llegadas mínimas en la franja para mostrar la base histórica
  llegadasMinimas: 3,
  // base > umbralNormalmente → "normalmente"; base < umbralDificil → "dificil"; si no, "a_veces"
  umbralNormalmente: 0.65,
  umbralDificil: 0.35,
  // base = (con_sitio + priorConSitio) / (llegadas + priorLlegadas): cuatro visitas imaginarias, dos con sitio
  priorConSitio: 2,
  priorLlegadas: 4
})

const MINUTO = 60 * 1000
const SEMANA = 7 * 24 * 60 * MINUTO
const FIN_DE_SEMANA = new Set(["Sat", "Sun"])

const formatos = new Map()
const formatoDe = (zonaHoraria) => {
  if (!formatos.has(zonaHoraria)) {
    formatos.set(zonaHoraria, new Intl.DateTimeFormat("en-US", {
      timeZone: zonaHoraria,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23"
    }))
  }
  return formatos.get(zonaHoraria)
}

// partes locales de una fecha en la zona horaria:
// - franja: tipo de día (laborable / fin de semana) y hora, para la base histórica
// - diaHora: día del calendario y hora, para contar una llegada por usuario y franja
const localDe = (ms, zonaHoraria) => {
  const partes = Object.fromEntries(formatoDe(zonaHoraria).formatToParts(new Date(ms)).map((p) => [p.type, p.value]))
  const hora = Number(partes.hour)
  return {
    franja: `${FIN_DE_SEMANA.has(partes.weekday) ? "fin_de_semana" : "laborable"}-${hora}`,
    diaHora: `${partes.year}-${partes.month}-${partes.day}-${hora}`
  }
}

const ES_LLEGADA = new Set(["aparcado", "habia_sitio", "no_habia_sitio"])

// Deja solo el último evento de cada usuario por clave (eventos ordenados por fecha).
// No se deduplican los eventos sin usuario (p. ej. una cámara futura) ni aquellos
// para los que claveDe devuelve null.
const ultimoPorUsuario = (eventos, claveDe) => {
  const claveCompleta = (e) => {
    const clave = e.usuario === null ? null : claveDe(e)
    return clave === null ? null : `${e.usuario}|${clave}`
  }
  const ultimo = new Map()
  eventos.forEach((e, i) => {
    const clave = claveCompleta(e)
    if (clave !== null) ultimo.set(clave, i)
  })
  return eventos.filter((e, i) => {
    const clave = claveCompleta(e)
    return clave === null || ultimo.get(clave) === i
  })
}

const ES_AVISO = new Set(["hueco_libre", "huecos_vistos"])

// Primer instante (excluido) de los eventos que pueden influir en el cálculo:
// los avisos (15 min) caben de sobra en la ventana de la base histórica.
const inicioVentanaEventos = (ahora, config = {}) => {
  const cfg = { ...CONFIG, ...config }
  return new Date(new Date(ahora).getTime() - cfg.semanasHistorico * SEMANA)
}

// orden temporal; a igual fecha, aparcado va antes que hueco_libre para que un
// aparcado solo consuma huecos estrictamente anteriores
const ordenEnMismaFecha = (tipo) => (tipo === "aparcado" ? 0 : 1)

// Base histórica de la franja de `ahora`, o null si hay menos de llegadasMinimas.
// Cada usuario cuenta como mucho una llegada por día y hora local: la última.
function calcularHistorico(eventos, ahoraMs, config) {
  const desde = inicioVentanaEventos(ahoraMs, config).getTime()
  const franja = localDe(ahoraMs, config.zonaHoraria).franja
  const enFranja = eventos
    .filter((e) => e.ms > desde && ES_LLEGADA.has(e.tipo))
    .map((e) => ({ ...e, ...localDe(e.ms, config.zonaHoraria) }))
    .filter((e) => e.franja === franja)
  let conSitio = 0
  let sinSitio = 0
  for (const { tipo } of ultimoPorUsuario(enFranja, (e) => e.diaHora)) {
    if (tipo === "no_habia_sitio") sinSitio++
    else conSitio++
  }
  const llegadas = conSitio + sinSitio
  if (llegadas < config.llegadasMinimas) return null
  const base = (conSitio + config.priorConSitio) / (llegadas + config.priorLlegadas)
  const categoria = base > config.umbralNormalmente ? "normalmente" : base < config.umbralDificil ? "dificil" : "a_veces"
  return { categoria, llegadas }
}

// hueco_libre más reciente sin consumir y dentro de la ventana, o null.
// Recorre en orden temporal: cada aparcado consume el hueco_libre pendiente más
// antiguo. Un hueco deja de estar pendiente cuando ya ha salido de la ventana.
function huecoAvisado(ordenados, ahoraMs, ventanaMs) {
  let pendientes = []
  for (const { tipo, ms } of ordenados) {
    if (tipo === "hueco_libre") pendientes.push(ms)
    else if (tipo === "aparcado") {
      pendientes = pendientes.filter((h) => ms - h < ventanaMs)
      pendientes.shift()
    }
  }
  const vigentes = pendientes.filter((h) => ahoraMs - h < ventanaMs)
  return vigentes.length ? vigentes[vigentes.length - 1] : null
}

/**
 * Disponibilidad de UNA calle a partir de sus eventos.
 * @param {Array<{tipo: string, valor?: string, usuario?: any, fecha: Date|string|number}>} eventos en
 *   cualquier orden; `usuario` (ObjectId o texto) activa la deduplicación por usuario (S14)
 * @param {Date|number} ahora
 * @param {Partial<typeof CONFIG>} [config] sustituye constantes de CONFIG
 * @returns {{disponibilidad: object, historico: {categoria: string, llegadas: number}|null}}
 */
function calcularDisponibilidad(eventos, ahora, config = {}) {
  const cfg = { ...CONFIG, ...config }
  const ahoraMs = new Date(ahora).getTime()
  const ventanaMs = cfg.ventanaAvisosMin * MINUTO

  // se ignoran fechas inválidas y eventos con fecha futura
  const ordenados = (eventos || [])
    .map((e) => ({
      tipo: e.tipo,
      valor: e.valor,
      usuario: e.usuario == null ? null : String(e.usuario),
      ms: new Date(e.fecha).getTime()
    }))
    .filter((e) => Number.isFinite(e.ms) && e.ms <= ahoraMs)
    .sort((a, b) => a.ms - b.ms || ordenEnMismaFecha(a.tipo) - ordenEnMismaFecha(b.tipo))

  const historico = calcularHistorico(ordenados, ahoraMs, cfg)
  const minutosDesde = (ms) => Math.floor((ahoraMs - ms) / MINUTO)

  // niveles 1 y 1b: de cada usuario solo cuenta su último hueco_libre y su último huecos_vistos
  const avisos = ultimoPorUsuario(ordenados, (e) => (ES_AVISO.has(e.tipo) ? e.tipo : null))
  const hueco = huecoAvisado(avisos, ahoraMs, ventanaMs)
  if (hueco !== null) {
    return { disponibilidad: { nivel: "1", tipo: "hueco_avisado", minutos: minutosDesde(hueco) }, historico }
  }

  const vistos = avisos.filter((e) => e.tipo === "huecos_vistos" && ahoraMs - e.ms < ventanaMs).pop()
  if (vistos) {
    return {
      disponibilidad: { nivel: "1b", tipo: "huecos_vistos", valor: vistos.valor, minutos: minutosDesde(vistos.ms) },
      historico
    }
  }

  if (historico) {
    return { disponibilidad: { nivel: "2", tipo: "historico", ...historico }, historico }
  }

  return { disponibilidad: { nivel: "3", tipo: "sin_datos" }, historico: null }
}

module.exports = { CONFIG, calcularDisponibilidad, inicioVentanaEventos }
