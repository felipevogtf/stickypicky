# Resultados del pegado

Probado el 24-12-2026 en Windows 11, con un PNG transparente y un GIF de dos cuadros. Nada se envió: se miró el cuadro de texto antes de enviar.

| App | PNG | GIF |
|---|---|---|
| WhatsApp (escritorio) | Abre el editor de imagen, con la transparencia. Llega como imagen, no como sticker | Abre el editor de imagen y queda **fijo**, en el primer cuadro |
| Slack (escritorio) | Adjunto, con la transparencia | Adjunto. Falta confirmar la animación al enviarlo |
| Discord | Sin probar | Sin probar |

El 28-12-2026 se repitió en WhatsApp con un GIF real de GIPHY elegido en el panel: también queda fijo. Un MP4 de 3 segundos copiado como archivo llega con
reproductor, como video, y WhatsApp no ofrece enviarlo como GIF.

En WhatsApp se probó con la app completa; en Slack, con `cargo run --example paste_probe -- png` (o `gif`) y `Ctrl + V`.

## Enter mantenido

Con una ventana de prueba detrás del panel:

| `Enter` apretado | `Enter` que llegan a la otra app | Resultado |
|---|---|---|
| 80 ms | 0 | Pega |
| 700 ms | 0 | Pega al soltar |
| 1500 ms | 0 | No pega; el panel sigue abierto y el sticker queda copiado |

## Rendimiento

8 aperturas de cada versión, desde la tecla hasta la ventana visible. Las 16 tomaron el foco. Mide cuándo Windows muestra la ventana, no cuándo termina de dibujarse cada imagen.

| | Antes de los GIF (`3b9a752`) | Con Inicio y GIF (`fe2b24d`) |
|---|---|---|
| Apertura, mediana y máximo | 11 y 13 ms | 11,1 y 12,7 ms |
| Abierto, de un núcleo | 0,62 % | 17,3 %, con 16 animados a la vista |
| Oculto, de un núcleo | 1,1 % | 0,4 % |
| Oculto, RAM privada | 84 MB | 29 MB |

Medido el 24-12-2026 en un PC de 24 hilos, durante 10 a 15 segundos por estado.
