# ✉️ Correo

La API envía tres correos con [Resend](https://resend.com): el de bienvenida, al dar de alta un usuario; el de recuperar contraseña, y el de cada notificación que manda un coordinador. Los dos primeros llevan un enlace de un solo uso que caduca a las 24 horas.

Las notificaciones llegan por correo a quien no lo haya desactivado en Ajustes; está activado por defecto. Se envían de una en una, a algo más de una por segundo, y consumen la cuota de Resend: un mensaje a todos cuenta como un correo por voluntario. Salen en español si el destinatario eligió ese idioma y, si no, en inglés.

Es opcional. Sin correo, las notificaciones siguen dentro de la aplicación, el coordinador entrega la contraseña inicial y «Forgot password» indica que hay que contactar con él.

## Variables

| Variable | Valor |
|---|---|
| `EMAIL_ENABLED` | `true` para enviar. Con cualquier otro valor no sale ningún correo, aunque haya clave |
| `RESEND_API_KEY` | Clave de la API, solo con permiso de envío (*Sending access*) |
| `EMAIL_FROM` | Dirección del remitente, de un dominio verificado en Resend |
| `FRONTEND_URL` | Dirección pública de la web, para los enlaces |

Si `EMAIL_ENABLED=true` y falta alguna, la API arranca sin correo y lo avisa en el registro.

Usa una clave distinta por entorno y deja `EMAIL_ENABLED` sin definir en desarrollo.

## Puesta en marcha

1. Crea la cuenta en Resend y añade tu dominio. Resend indica los registros DNS que hay que crear.
2. Deja desactivado el seguimiento de aperturas y clics del dominio (lo está por defecto): reescribiría los enlaces para restablecer la contraseña.
3. Crea la clave y define las variables.
4. Prueba con una cuenta cuyo correo sea `delivered@resend.dev`: simula una entrega correcta sin escribir a nadie. Consume cuota.

## Fallos

- Un fallo de correo nunca impide dar de alta ni pedir la recuperación: se envía después de responder.
- Los problemas temporales (sin respuesta, 429 o 5xx) se reintentan dos veces, sin duplicar el mensaje. Si la API se reinicia entre medias, ese correo se pierde.
- El registro muestra `Failed to send ... email` con el código de Resend y sin direcciones. `403 validation_error` suele indicar que el dominio no está verificado.
- Cada destinatario recibe como máximo 5 correos cada 15 minutos (`EMAIL_RATE_LIMIT_MAX`, `EMAIL_RATE_LIMIT_WINDOW_MINUTES`). Las notificaciones llevan su propia cuenta, para no bloquear la recuperación de contraseña.

Las pruebas automáticas (`NODE_ENV=test`) nunca envían.
