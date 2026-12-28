# Pegatina

Panel de stickers para Windows. `Win + Shift + .` lo abre junto al cursor; eliges uno y se pega en la app donde estabas. Nunca envía el mensaje.

Es un prototipo: Windows 11, sin instalador firmado ni actualizaciones.

## Uso

| Tecla | Qué hace |
|---|---|
| Flechas | Mueven la selección |
| `Enter` o clic | Pega |
| `Ctrl + Enter` | Solo copia |
| `Ctrl + D` | Agrega o quita de favoritos |
| `Ctrl + Tab` | Cambia de pestaña |
| `Esc` | Borra la búsqueda; si está vacía, cierra |

- **Inicio:** dos filas de tus stickers (si elegiste una carpeta), de stickers y de GIF. «Ver más» abre su pestaña con la misma búsqueda.
- **Míos:** elige tu carpeta en la pestaña o en Ajustes. Lee PNG, WebP, GIF y JPG, también en subcarpetas.
- **Stickers y GIF:** necesitan una clave gratuita de https://partner.klipy.com o de https://developers.giphy.com, que se guarda en el Administrador de
  credenciales de Windows. Con las dos claves, el selector KLIPY / GIPHY elige dónde buscar. Cada clave gratuita permite 100 llamadas por hora y cada
  apertura gasta hasta 2: KLIPY reutiliza lo pedido durante una hora; GIPHY no lo permite, así que alcanza para unas 50 aperturas por hora.
- Vive en la bandeja del sistema. Para cerrarla del todo: clic derecho en el ícono, **Salir**.

## Límites conocidos

- No hay forma oficial de pegar un sticker nativo: cada app lo recibe como imagen o archivo. Ver [docs/pegado.md](docs/pegado.md).
- En WhatsApp, los animados quedan fijos.
- Con «reducir movimiento» activado en Windows, los stickers animados se siguen moviendo en el panel.
- Pegar reemplaza lo que había en el portapapeles.
- En programas abiertos como administrador, el sticker solo queda copiado.
- Un animado de KLIPY o GIPHY copiado sin pegar deja de estar disponible a los 5 minutos.
- Antes de publicar la app, hay que confirmar con KLIPY y GIPHY el uso del archivo temporal que permite pegar animados. GIPHY pide además su logo oficial y aprobar la app.

## Desarrollo

Necesita Node 22, Rust estable y las Build Tools de C++ de Visual Studio. npm 10 falla al resolver las dependencias; usa npm 11 para instalar:

```powershell
npx npm@11 install
npx tauri dev
```

| Comando | Para qué |
|---|---|
| `npm start` | Solo el panel, en el navegador y con datos de ejemplo. Acepta `?state=nokey`, `onekey`, `offline`, `empty` y `nofolder` |
| `scripts\check.ps1` | Formato, lint, pruebas y build |
| `npx tauri build --no-bundle` | Ejecutable en `src-tauri\target\release\pegatina.exe` |

Con `PEGATINA_TRACE=1`, la versión de desarrollo escribe cuánto tardó en abrirse el panel.

La estructura y las decisiones están en [docs/arquitectura.md](docs/arquitectura.md).
