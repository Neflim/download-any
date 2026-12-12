# Download Any

App de escritorio para descargar videos y audios de YouTube, Twitter e Instagram (y cualquier sitio que soporte yt-dlp).
Hecha con **Electron + TypeScript**. Trae yt-dlp, ffmpeg, ffprobe y QuickJS empaquetados: no hace falta instalar nada más.

> La versión original en Rust + GPUI está en la rama `main`.

## Funciones

- Pegás el enlace y se detecta la plataforma sola.
- Video + audio, solo audio o solo video; calidad hasta 4K; MP4, MKV, WebM.
- Audio en MP3, M4A, Opus, FLAC o WAV.
- Portada, metadata, subtítulos (descargar o incrustar) y SponsorBlock.
- Playlists completas de YouTube a pedido (por defecto baja un solo video).
- Cookies de Firefox, Chrome, Chromium, Brave o Edge para contenido privado.
- Botón para actualizar yt-dlp sin reinstalar la app.
- Registro completo de lo que hace yt-dlp, con botón para copiarlo.

## Desarrollo

Requisitos: Node.js 22 o más nuevo.

```bash
npm install

# Bajar los binarios a vendor/bin/<plataforma>
./scripts/fetch-binaries.sh            # Linux / macOS
./scripts/fetch-binaries.ps1           # Windows (PowerShell)

npm start          # compila y abre la app
npm run check      # typecheck + tests
```

## Generar el instalador

```bash
npm run dist:win     # Windows: instalador (.exe) y .zip en release/
npm run dist:linux   # Linux: AppImage en release/
```

El workflow de GitHub Actions (`.github/workflows/release.yml`) hace lo mismo para Windows y Linux.
Cada push a la rama `electron` compila y publica un release automático (`electron-v<versión>-build.<n>`). También se puede lanzar a mano desde la pestaña Actions.

## Estructura

```
src/
  main/      proceso principal: ventana, binarios, yt-dlp
    args.ts      arma los argumentos de yt-dlp (código puro, con tests)
    ytdlp.ts     lanza yt-dlp, lee la salida, cancela, actualiza
    runtime.ts   ubica los binarios empaquetados
    config.ts    guarda la configuración
  preload/   puente seguro entre la interfaz y el proceso principal
  renderer/  interfaz (HTML, CSS y TypeScript sin frameworks)
  shared/    tipos y detección de plataforma
test/        tests con node:test
```

## Notas de Windows

- yt-dlp se lanza con `PYTHONIOENCODING=utf-8` y la salida se lee sin cortar nunca el pipe.
  Sin esto, los títulos con tildes o emojis hacían fallar la descarga con `[Errno 22] Invalid argument`.
- Cancelar usa `taskkill /T` para cerrar también el ffmpeg que esté corriendo.
- Las cookies de Chrome, Edge y Brave en Windows suelen no funcionar (cifrado de Chrome); Firefox sí.
- El ejecutable no está firmado: Windows SmartScreen va a mostrar un aviso la primera vez.

## Licencias y agradecimientos

Este proyecto empaqueta y utiliza software de terceros bajo sus respectivas licencias:

- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** — [The Unlicense](https://unlicense.org/) (dominio público). Motor para resolver y descargar medios.
- **[FFmpeg](https://ffmpeg.org/)** (builds compartidos de [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)) — **GNU GPL v3**. Une audio y video y convierte formatos.
- **[QuickJS-ng](https://github.com/quickjs-ng/quickjs)** — **MIT**. Runtime de JavaScript que usa yt-dlp para YouTube.
- **[Electron](https://www.electronjs.org/)** — **MIT**. Base de la app de escritorio.
