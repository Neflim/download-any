// Ubica los binarios empaquetados (yt-dlp, ffmpeg, ffprobe, QuickJS) sin depender del PATH.
//
// - App instalada: electron-builder los copia a `<resources>/bin` (ver electron-builder.yml).
// - Desarrollo (`npm start`): se usan desde `vendor/bin/<target>`, que llenan
//   los scripts `scripts/fetch-binaries.*`.
//
// yt-dlp se copia a la carpeta de datos del usuario porque `yt-dlp -U` se
// reemplaza a sí mismo y la carpeta de instalación puede no tener permisos de escritura.

import { createHash } from 'node:crypto';
import { constants as fsc, createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface Runtime {
  ytdlpPath: string;
  ffmpegDir: string;
  ffmpegPath: string;
  ffprobePath: string;
  qjsPath: string | null;
  bundleDir: string;
}

const isWindows = process.platform === 'win32';
export const EXE = isWindows ? '.exe' : '';

/** Subcarpeta de vendor/bin que corresponde a esta plataforma. */
export function binaryTarget(platform = process.platform, arch = process.arch): string {
  if (platform === 'win32') return 'windows-x86_64';
  if (platform === 'darwin') return 'macos-universal';
  return arch === 'arm64' ? 'linux-aarch64' : 'linux-x86_64';
}

export function bundleDirFor(opts: { isPackaged: boolean; resourcesPath: string; appPath: string }): string {
  return opts.isPackaged
    ? path.join(opts.resourcesPath, 'bin')
    : path.join(opts.appPath, 'vendor', 'bin', binaryTarget());
}

async function exists(p: string): Promise<boolean> {
  try {
    const st = await fs.stat(p);
    return st.isFile() && st.size > 1024;
  } catch {
    return false;
  }
}

function sha256(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

async function ensureExecutable(file: string): Promise<void> {
  if (isWindows) return;
  try {
    await fs.access(file, fsc.X_OK);
  } catch {
    await fs.chmod(file, 0o755);
  }
}

const MISSING_HELP =
  'Faltan los binarios empaquetados (yt-dlp, ffmpeg y ffprobe). ' +
  'Ejecutá `./scripts/fetch-binaries.sh` (Linux/macOS) o `scripts\\fetch-binaries.ps1` (Windows) ' +
  'y volvé a compilar.';

export async function prepareRuntime(bundleDir: string, userDataDir: string): Promise<Runtime> {
  const bundledYtdlp = path.join(bundleDir, `yt-dlp${EXE}`);
  const ffmpegDir = path.join(bundleDir, 'ffmpeg-bundle', 'bin');
  const ffmpegPath = path.join(ffmpegDir, `ffmpeg${EXE}`);
  const ffprobePath = path.join(ffmpegDir, `ffprobe${EXE}`);
  const qjsCandidate = path.join(bundleDir, `qjs${EXE}`);

  for (const f of [bundledYtdlp, ffmpegPath, ffprobePath]) {
    if (!(await exists(f))) throw new Error(`${MISSING_HELP}\nNo se encontró: ${f}`);
  }
  const qjsPath = (await exists(qjsCandidate)) ? qjsCandidate : null;

  for (const f of [ffmpegPath, ffprobePath, qjsPath]) {
    if (f) await ensureExecutable(f);
  }

  const ytdlpDir = path.join(userDataDir, 'runtime', 'ytdlp');
  await fs.mkdir(ytdlpDir, { recursive: true });
  const ytdlpPath = path.join(ytdlpDir, `yt-dlp${EXE}`);
  const hashFile = path.join(ytdlpDir, 'bundled.hash');
  const selfUpdatedMarker = path.join(ytdlpDir, '.self-updated');

  await removeStaleOld(ytdlpPath);

  const bundledHash = await sha256(bundledYtdlp);
  const recordedHash = await fs.readFile(hashFile, 'utf8').then((s) => s.trim(), () => null);
  const selfUpdated = await fs.access(selfUpdatedMarker).then(() => true, () => false);

  // Se vuelve a copiar si falta, o si la app trae un yt-dlp distinto y el
  // usuario no lo actualizó por su cuenta (así no se pisa una versión más nueva).
  const needsCopy = !(await exists(ytdlpPath)) || (recordedHash !== bundledHash && !selfUpdated);
  if (needsCopy) {
    const tmp = `${ytdlpPath}.${process.pid}.tmp`;
    await fs.copyFile(bundledYtdlp, tmp);
    await fs.rm(ytdlpPath, { force: true });
    await fs.rename(tmp, ytdlpPath);
    await fs.writeFile(hashFile, bundledHash);
  }
  await ensureExecutable(ytdlpPath);

  return { ytdlpPath, ffmpegDir, ffmpegPath, ffprobePath, qjsPath, bundleDir };
}

/** En Windows, `yt-dlp -U` deja `yt-dlp.exe.old`; se borra si se puede. */
export async function removeStaleOld(ytdlpPath: string): Promise<void> {
  await fs.rm(`${ytdlpPath}.old`, { force: true }).catch(() => {});
}

export async function markSelfUpdated(runtime: Runtime): Promise<void> {
  await fs.writeFile(path.join(path.dirname(runtime.ytdlpPath), '.self-updated'), '1').catch(() => {});
}
