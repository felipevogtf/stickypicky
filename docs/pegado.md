# Resultados del pegado

Probado el 24-12-2026 en Windows 11, con un PNG transparente y un GIF de dos cuadros. Nada se envió: se miró el cuadro de texto antes de enviar.

| App | PNG | GIF |
|---|---|---|
| WhatsApp (escritorio) | Abre el editor de imagen, con la transparencia. Llega como imagen, no como sticker | Abre el editor de imagen y queda **fijo**, en el primer cuadro |
| Slack (escritorio) | Adjunto, con la transparencia | Adjunto. Falta confirmar la animación al enviarlo |
| Discord | Sin probar | Sin probar |

En WhatsApp se probó con la app completa; en Slack, con `cargo run --example paste_probe -- png` (o `gif`) y `Ctrl + V`.

## Enter mantenido

Con una ventana de prueba detrás del panel:

| `Enter` apretado | `Enter` que llegan a la otra app | Resultado |
|---|---|---|
| 80 ms | 0 | Pega |
| 700 ms | 0 | Pega al soltar |
| 1500 ms | 0 | No pega; el panel sigue abierto y el sticker queda copiado |

## Tiempo de apertura

20 aperturas de la versión final, desde la tecla hasta la ventana visible: mediana de 15,5 ms y máximo de 18 ms. Las 20 tomaron el foco.
Mide cuándo Windows muestra la ventana, no cuándo termina de dibujarse cada imagen.
