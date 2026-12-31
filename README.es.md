<p align="center">
  <img src="docs/images/social-preview.png" alt="StickyPicky, panel de stickers y GIF para Windows 11 que se abre con Win + Shift + punto" width="820">
</p>

<h1 align="center">StickyPicky: panel rápido de stickers y GIF para Windows 11</h1>

<p align="center">
  Presiona <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd>, elige un sticker o un GIF y queda pegado en el chat donde estabas escribiendo.<br>
  Como el panel de emojis de Windows, pero con KLIPY, GIPHY y tu propia carpeta de stickers.
</p>

<p align="center">
  <a href="https://apps.microsoft.com/detail/9N45BBS1VML9">Microsoft Store</a> ·
  <a href="https://github.com/felipevogtf/stickypicky/releases">Descargar</a> ·
  <a href="#configuración">Configurar</a> ·
  <a href="#preguntas-frecuentes">Preguntas frecuentes</a> ·
  <a href="README.md">English</a>
</p>

## Qué hace

- **Se abre donde estés** con un atajo que puedes cambiar, junto al cursor.
- **Pega por ti** en la app que estabas usando. Nunca presiona `Enter`: nada se envía sin ti.
- **Stickers y GIF** de KLIPY apenas la instalas, con tendencias y búsqueda. GIPHY es opcional.
- **Tus propios stickers:** elige una carpeta con PNG, WebP, GIF o JPG, también con subcarpetas.
- **Creador de stickers:** arrastra o pega una imagen, quítale el fondo con un clic o recórtala a mano, y guárdala en tu carpeta. Todo ocurre en tu PC.
- **Favoritos**, búsqueda y pegado con el teclado y el modo claro u oscuro y el color de acento de Windows.
- **En español e inglés,** según el idioma de Windows o el que elijas.
- **Liviano:** muestra la ventana en unos 11 ms y oculto usa cerca del 0,4 % de un núcleo. Ver [las mediciones](docs/compatibility.md#performance).

<table>
  <tr>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png">
        <img src="docs/images/home-light.png" alt="Inicio de StickyPicky con tus stickers y stickers en línea" width="260">
      </picture><br>Inicio
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/gifs-dark.png">
        <img src="docs/images/gifs-light.png" alt="Pestaña de GIF con el selector KLIPY y GIPHY" width="260">
      </picture><br>GIF
    </td>
  </tr>
  <tr>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/maker-dark.png">
        <img src="docs/images/maker-light.png" alt="Creador de stickers con el fondo de la foto de un gato quitado" width="260">
      </picture><br>Creador de stickers
    </td>
    <td align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/settings-dark.png">
        <img src="docs/images/settings-light.png" alt="Ajustes con el atajo, la carpeta y el inicio con Windows" width="260">
      </picture><br>Ajustes
    </td>
  </tr>
</table>

<sub>Las capturas usan imágenes de ejemplo: [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) de Microsoft (MIT), fotos CC0 de [Wikimedia Commons](https://commons.wikimedia.org) y el gato del autor.</sub>

## Instalación

**Desde [Microsoft Store](https://apps.microsoft.com/detail/9N45BBS1VML9):** la firma Microsoft y Windows la mantiene al día.

**Desde GitHub:**

1. Abre [Releases](https://github.com/felipevogtf/stickypicky/releases) y descarga `StickyPicky_x.y.z_x64-setup.exe`.
2. Ejecútalo. Se instala solo para tu usuario, sin permisos de administrador.
3. El instalador no está firmado, así que Windows puede mostrar «Windows protegió su PC». Si confías en el proyecto, elige **Más información** y
   **Ejecutar de todas formas**. También puedes [compilarlo tú](#compilar).
4. La primera vez se abre el panel. Después, StickyPicky queda en la bandeja del sistema. Ábrelo con <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd>

Instala solo una de las dos. Si están ambas, solo puede haber una abierta a la vez y cada una tiene sus propios ajustes.

Para desinstalarlo, primero borra las claves que hayas agregado en **Ajustes > Claves de búsqueda** (**Borrar clave**), porque si no Windows las conserva. Luego ve a
**Configuración > Aplicaciones > Aplicaciones instaladas** y, si lo instalaste desde GitHub, marca la opción de borrar los datos de la app. La versión de Microsoft Store los borra sola.

## Configuración

Apenas la instalas funciona con KLIPY. Todo lo que sigue es opcional.

### Crea tus stickers

1. En **Ajustes**, elige **Tu carpeta de stickers**.
2. Abre la pestaña **Míos** y presiona **Crear**, o usa <kbd>Ctrl</kbd> + <kbd>V</kbd> en el panel con una imagen copiada.
3. Arrastra, pega o elige la imagen. Mientras estás ahí, el panel no se cierra al hacer clic en otra parte.
4. Recórtala con **Automático** (quita el fondo), **Lápiz** (dibujas el contorno) o **Marco** (un rectángulo).
5. Ponle un nombre y presiona **Guardar**. Queda como PNG transparente de hasta 512 píxeles por lado.

**Automático** funciona mejor con una figura clara. Con pelo fino o un fondo de color parecido, usa **Lápiz**. Las imágenes animadas quedan fijas.

### Usa tus propias claves

Una clave tuya agrega GIPHY, o reemplaza la de KLIPY que trae la app.

| | KLIPY | GIPHY |
|---|---|---|
| Dónde pedirla | [partner.klipy.com](https://partner.klipy.com) | [developers.giphy.com](https://developers.giphy.com) |
| Límite gratuito de una clave nueva | 100 llamadas por hora | 100 llamadas por hora |
| Reutiliza resultados por una hora | Sí | No, sus reglas lo prohíben: unas 50 aperturas por hora |

1. Crea una cuenta en el sitio y, dentro, una app. En GIPHY elige **API**, no SDK.
2. Copia la clave.
3. En StickyPicky abre **Ajustes** (el engranaje) y luego **Claves de búsqueda**, pégala en **Clave de KLIPY** o **Clave de GIPHY** y presiona **Guardar**.

Con una clave de GIPHY aparece un selector KLIPY / GIPHY en las pestañas Stickers y GIF.

### Otros ajustes

| Ajuste | Qué hace |
|---|---|
| Atajo para abrir | Presiona **Cambiar** y luego las teclas nuevas. Necesita `Win` o `Alt`, o `Ctrl` con `Shift` |
| Tu carpeta de stickers | Muestra tus imágenes en **Míos** y, si hay alguna, en Inicio |
| Iniciar con Windows | Abre StickyPicky en la bandeja al iniciar sesión |
| Idioma | **Automático** sigue a Windows: español si Windows está en español, inglés con cualquier otro idioma. También puedes fijar uno |

La versión que tienes está al final de Ajustes.

## Atajos de teclado

| Tecla | Qué hace |
|---|---|
| <kbd>Win</kbd> + <kbd>Shift</kbd> + <kbd>.</kbd> | Abre el panel |
| Flechas | Mueven la selección |
| <kbd>Enter</kbd> o clic | Pega |
| <kbd>Ctrl</kbd> + <kbd>Enter</kbd> | Solo copia |
| <kbd>Ctrl</kbd> + <kbd>D</kbd> | Agrega o quita de favoritos |
| <kbd>Ctrl</kbd> + <kbd>Tab</kbd> | Cambia de pestaña |
| <kbd>Esc</kbd> | Borra la búsqueda o cierra el panel |

## ¿Funciona con WhatsApp, Slack y Discord?

Las apps no ofrecen una forma oficial de pegar un sticker nativo: cada una lo recibe como imagen o archivo.

| App | Sticker fijo | Sticker animado o GIF |
|---|---|---|
| WhatsApp de escritorio | Llega como imagen | **Llega como imagen fija**, sin animación |
| Slack de escritorio | Se adjunta como imagen | Se adjunta como GIF y se mueve al enviarlo |
| Discord | Sin probar | Sin probar |

Visto en el cuadro de mensaje, antes de enviar, salvo la animación en Slack; los animados se probaron solo con GIF. Otras apps que aceptan imágenes pegadas también deberían funcionar. Más detalles, en inglés, en [docs/compatibility.md](docs/compatibility.md).

## Privacidad

- Sin cuenta, sin telemetría y sin servidor nuestro. Este es el resumen de la [política de privacidad](PRIVACY.es.md).
- **Desde el primer inicio**, la app le pide las tendencias a KLIPY, o a GIPHY si lo elegiste: al iniciar y al abrir el panel. Tus búsquedas van directo a ese buscador desde tu
  PC. Las vistas previas se cargan desde sus servidores y no quedan en el disco.
- **Lo que escribes en Inicio también se envía a ese buscador.** Para buscar solo en tu carpeta, usa la pestaña **Míos**.
- La pestaña Favoritos consulta a cada buscador del que tengas favoritos.
- Las imágenes que conviertes en stickers no salen de tu PC: el fondo lo quita un modelo pequeño que viene con la app.
- Las claves que agregas se guardan en el Administrador de credenciales de Windows, nunca en un archivo de texto.
- Los ajustes y favoritos quedan en tu PC. De un favorito de KLIPY o GIPHY se guarda solo su identificador.
- Para pegar un animado de KLIPY o GIPHY se crea un archivo temporal, que se borra después de unos 5 minutos, o al volver a abrir la app si la cierras antes.

## Preguntas frecuentes

**El atajo no hace nada.** Puede que otra app lo use. Abre StickyPicky desde la bandeja y elige otro en **Ajustes**.

**El sticker se copió, pero no se pegó.** Windows no permite que una app normal escriba en otra abierta como administrador. Presiona <kbd>Ctrl</kbd> + <kbd>V</kbd>.

**¿Por qué mi GIF no se mueve en WhatsApp?** WhatsApp para Windows convierte el GIF pegado en una imagen fija. StickyPicky no puede cambiarlo.

**Dice que la clave no es válida o que se alcanzó el límite.** Si agregaste una clave, revísala en el sitio del buscador. El límite se renueva con el tiempo. Si deja de funcionar la incluida, busca una versión nueva.

**¿Cómo la cierro del todo?** Clic derecho en el ícono de la bandeja y **Salir**.

**¿Reemplaza lo que tenía copiado?** Sí, pegar un sticker reemplaza el portapapeles.

**¿En qué idioma se busca?** Puedes escribir en cualquiera. A GIPHY se le indica que la búsqueda es en el idioma de la app.

**¿Funciona en Windows 10, macOS o Linux?** Está hecha y probada solo para Windows 11.

## Compilar

Necesitas Node 22, Rust estable y las Build Tools de C++ de Visual Studio. npm 10 falla al resolver las dependencias, así que instala con npm 11:

```powershell
git clone https://github.com/felipevogtf/stickypicky.git
cd stickypicky
npx npm@11 ci
npx tauri dev
```

El repositorio no trae la clave de KLIPY: agrega la tuya en la app, o define `STICKYPICKY_KLIPY_KEY` antes de compilar para incluirla.

`npx tauri build` deja el instalador en `src-tauri\target\release\bundle\nsis`. Después, `scripts\msix.ps1` crea el paquete para Microsoft Store en `bundle\msix` (necesita PowerShell 7.4 y el SDK de Windows), y `scripts\check.ps1` corre todas las revisiones (necesita PowerShell 7).
La estructura del código está explicada, en inglés, en [docs/architecture.md](docs/architecture.md). Los avisos de errores y los pull requests son bienvenidos.

## Licencia

[MIT](LICENSE) © Felipe Vogt.

StickyPicky es un proyecto independiente, sin relación con KLIPY, GIPHY, WhatsApp, Slack, Discord ni Microsoft. Los stickers y GIF son de sus dueños, y
se aplican las condiciones de cada buscador. El fondo se quita con [U²-Net](https://github.com/xuebinqin/U-2-Net) (Apache 2.0).
