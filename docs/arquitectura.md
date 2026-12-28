# Arquitectura

Tauri 2. Rust hace todo lo del sistema; Angular dibuja el panel. El panel nunca toca el disco, la red ni el portapapeles: pide las cosas por los
comandos de `src-tauri/src/commands.rs`.

| Carpeta | Responsabilidad | No puede usar |
|---|---|---|
| `src-tauri/src/domain` | Tipos, errores y reglas de pegado | Tauri, Windows, red, disco |
| `src-tauri/src/providers` | De dónde salen los stickers: carpeta local, KLIPY y GIPHY. `web.rs` es lo que comparten los dos últimos | Tauri, ventana, portapapeles |
| `src-tauri/src/storage` | Ajustes, favoritos y claves | Tauri |
| `src-tauri/src/platform` | Atajo, ventana, foco, portapapeles, pegado y bandeja | `providers`, `storage` |
| `src-tauri/src/commands.rs` | Une todo; es lo único visible para el panel | |
| `src/app/core` | Cliente de los comandos y tipos | `features` |
| `src/app/features/*` | Pantallas | Otra `feature`, `@tauri-apps/api` directo |

## Contrato

Los tipos están en `src/app/core/models.ts` y se serializan en camelCase. Los comandos fallan con `AppError { code, message }`.

| Comando | Argumentos | Devuelve |
|---|---|---|
| `list_local` | `query` | `Sticker[]` |
| `search_online` | `source`: `klipy` o `giphy` (stickers), `klipyGif` o `giphyGif`, `query` (vacío = tendencias), `page` desde 1, `perPage` de 8 a 50 | `StickerPage` |
| `list_favorites` | | `Favorites`: los locales y, por cada origen en línea con favoritos, los suyos o su error |
| `set_favorite` | `source`, `id`, `favorite` | |
| `use_sticker` | `source`, `id`, `mode`: `paste` o `copy` | |
| `get_settings` | | `Settings` |
| `set_shortcut` | `shortcut` | `Settings` |
| `choose_folder` | | `Settings` (sin cambios si se cancela) |
| `set_autostart` | `enabled` | `Settings` |
| `set_key` | `provider`: `klipy` o `giphy`, `key` (vacía = borrarla) | `Settings` |
| `set_provider` | `provider` | `Settings` |
| `hide_panel` | | |

Eventos de Rust al panel: `panel-shown` (volver a Inicio sin búsqueda, enfocar el buscador y recargar) y `open-settings`.

## Decisiones

- **`use_sticker` recibe un identificador, no una URL ni una ruta.** Así el panel no puede hacer que Rust descargue o abra cualquier cosa.
- **Orden al pegar:** copiar, ocultar el panel, devolver el foco, comprobarlo y recién entonces enviar `Ctrl + V`. Si el foco no volvió, el panel reaparece
  con el error `copiedOnly`, sin emitir `panel-shown` para no recargar. Igual si la app de destino corre como administrador, porque Windows descarta las
  teclas sin avisar. Nunca se envía `Enter`.
- **Un sticker solo se entrega en la misma apertura del panel en que se eligió.** Si mientras se descarga el panel se cierra, se vuelve a abrir o se elige
  otro, no se copia ni se pega nada. Gana siempre la última elección.
- **El foco no sale del panel con `Enter` o el clic apretados:** la repetición de `Enter` llegaría al chat y enviaría el mensaje. Se espera hasta 1 s; si
  siguen apretados, `copiedOnly` con el panel a la vista.
- **El atajo global necesita `Win` o `Alt`, o `Ctrl` con `Shift`.** `Ctrl` con una sola tecla rompería los atajos de todas las apps, incluido pegar.
- **Las imágenes fijas de más de 40 megapíxeles se rechazan** antes de decodificarlas, y se respeta la orientación EXIF.
- **Los ajustes y favoritos** son `settings.json` y `favorites.json` en la carpeta de configuración de la app. Se escriben de forma atómica; uno dañado se
  renombra a `.bak`. Si guardar falla, el comando falla y en memoria queda lo que hay en disco.
- **Imagen fija:** se copia como `PNG` y `CF_DIBV5`. **Animada:** como archivo (`CF_HDROP`), porque un mapa de bits no guarda cuadros.
- **KLIPY prohíbe guardar copias, reordenar, filtrar o mezclar sus resultados.** Los favoritos guardan solo su identificador, sus grillas van aparte y el
  archivo temporal para pegar un animado se borra solo. En Inicio cada catálogo tiene su sección y se pide con `perPage` 8, justo lo que se muestra: así no
  se recorta lo que KLIPY entrega. Reglas: https://docs.klipy.com/integration-requirements
- **GIPHY prohíbe además guardar sus respuestas.** El panel las olvida en cada apertura, y Rust solo conoce la última lista de cada catálogo, para pegar sin
  otra llamada. Sus favoritos se piden cada vez. Reglas: https://developers.giphy.com/docs/api/#best-practices
- **Un buscador a la vez.** Los dos prohíben mezclar resultados en la misma grilla, y pedir a ambos gastaría el doble de llamadas. `Settings.provider` es el que
  se usa: el elegido, salvo que solo el otro tenga clave.
- **Las claves** viven en el Administrador de credenciales de Windows. Van en la URL de cada API, así que ningún error ni log debe incluir la URL.
- **Con el panel oculto, WebView2 se pausa** y pasa a uso bajo de memoria (`platform/window.rs`). Si no, los animados seguirían gastando CPU.
