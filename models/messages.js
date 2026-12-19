// Mensajes de validación compartidos por los modelos y el manejador de errores.

const NUM_APARCAMIENTOS_MSG = "El número de aparcamientos debe ser un número entero mayor o igual que 0"

// Eventos (avisos de vecinos)
const TIPO_EVENTO_MSG = "El tipo de evento no es válido"
const TIPO_EVENTO_VECINO_MSG = "El tipo de evento debe ser huecos_vistos, habia_sitio o no_habia_sitio"
const VALOR_REQUERIDO_MSG = "Indica cuántos huecos viste: ninguno, pocos o varios"
const VALOR_EVENTO_MSG = "El valor debe ser ninguno, pocos o varios"
const VALOR_SOLO_HUECOS_MSG = "Solo los eventos huecos_vistos llevan valor"
// mismo usuario, mismo tipo y misma calle en los últimos minutos (S14)
const AVISO_REPETIDO_MSG = "Ya has avisado hace poco en esta calle"

// Para un valor del tipo equivocado sin mensaje propio: nunca se envía el texto de
// Mongoose ("Cast to ... failed for value ..."), que está en inglés y repite la entrada
const FORMATO_NO_VALIDO_MSG = "Formato de datos no válido"

// Mensajes propios de conversión de tipo (opción `cast` de los esquemas). Solo
// estos se envían al cliente cuando un valor no se puede convertir.
const CUSTOM_CAST_MESSAGES = new Set([NUM_APARCAMIENTOS_MSG, VALOR_EVENTO_MSG])

module.exports = {
  NUM_APARCAMIENTOS_MSG,
  TIPO_EVENTO_MSG,
  TIPO_EVENTO_VECINO_MSG,
  VALOR_REQUERIDO_MSG,
  VALOR_EVENTO_MSG,
  VALOR_SOLO_HUECOS_MSG,
  AVISO_REPETIDO_MSG,
  FORMATO_NO_VALIDO_MSG,
  CUSTOM_CAST_MESSAGES
}
