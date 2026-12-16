// Mensajes de validación compartidos por los modelos y el manejador de errores.

const NUM_APARCAMIENTOS_MSG = "El número de aparcamientos debe ser un número entero mayor o igual que 0"

// Para un valor del tipo equivocado sin mensaje propio: nunca se envía el texto de
// Mongoose ("Cast to ... failed for value ..."), que está en inglés y repite la entrada
const FORMATO_NO_VALIDO_MSG = "Formato de datos no válido"

// Mensajes propios de conversión de tipo (opción `cast` de los esquemas). Solo
// estos se envían al cliente cuando un valor no se puede convertir.
const CUSTOM_CAST_MESSAGES = new Set([NUM_APARCAMIENTOS_MSG])

module.exports = {
  NUM_APARCAMIENTOS_MSG,
  FORMATO_NO_VALIDO_MSG,
  CUSTOM_CAST_MESSAGES
}
