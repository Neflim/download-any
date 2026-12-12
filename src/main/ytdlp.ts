// Lanza yt-dlp, lee su salida línea por línea y permite cancelar.

import { type ChildProcess, execFile, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import readline from 'node:readline';
import type { Readable } from 'node:stream';
import { buildYtdlpArgs, commandPreview, parseProgressLine } from './args.ts';
import { normalizeUrl } from '../shared/platform.ts';
import type { DownloadConfig, DownloadEvent, UpdateEvent } from '../shared/types.ts';
import { markSelfUpdated, removeStaleOld, type Runtime } from './runtime.ts';

const isWindows = process.platform === 'win32';

/**
 * yt-dlp es un programa de Python: si su salida es un pipe en Windows escribe
 * en cp1252 y no en UTF-8. Se fuerza UTF-8 para que tildes y emojis no rompan nada.
 */
function childEnv(): NodeJS.ProcessEnv {
  return { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
}

/**
 * Lee un stream hasta el final. readline + utf8 reemplaza bytes inválidos en
 * vez de cortar, así el pipe nunca se cierra antes de tiempo (eso hacía fallar
 * a yt-dlp con "[Errno 22] Invalid argument" en Windows).
 */
function eachLine(stream: Readable | null, onLine: (line: string) => void): Promise<void> {
  if (!stream) return Promise.resolve();
  stream.setEncoding('utf8');
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (trimmed) onLine(trimmed);
  });
  return new Promise((resolve) => rl.once('close', resolve));
}

function exitCode(child: ChildProcess): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolve) => {
    child.once('error', () => resolve({ code: null, signal: null }));
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
}

/** Mata yt-dlp y también el ffmpeg que esté corriendo debajo. */
function killTree(child: ChildProcess): void {
  if (child.pid == null || child.exitCode !== null) return;
  if (isWindows) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    try {
      // En Linux/macOS se lanza en su propio grupo de procesos (detached).
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

export interface DownloadHandle {
  cancel(): void;
  done: Promise<void>;
}

export function startDownload(
  runtime: Runtime,
  rawUrl: string,
  config: DownloadConfig,
  emit: (ev: DownloadEvent) => void,
): DownloadHandle {
  let child: ChildProcess | null = null;
  let cancelled = false;

  const done = (async () => {
    let url: string;
    try {
      url = normalizeUrl(rawUrl);
      await fs.mkdir(config.outputDir.trim(), { recursive: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      emit({
        type: 'finished',
        success: false,
        message: msg.startsWith('La URL') || msg.startsWith('Pegá')
          ? msg
          : `No se pudo crear la carpeta de descargas (${config.outputDir}): ${msg}`,
      });
      return;
    }

    const args = buildYtdlpArgs(url, config, { ffmpegDir: runtime.ffmpegDir, qjsPath: runtime.qjsPath });
    emit({ type: 'started', command: commandPreview(args) });
    if (cancelled) {
      emit({ type: 'finished', success: false, message: 'Descarga cancelada.' });
      return;
    }

    try {
      child = spawn(runtime.ytdlpPath, args, {
        env: childEnv(),
        windowsHide: true,
        detached: !isWindows,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      emit({ type: 'finished', success: false, message: `No se pudo ejecutar yt-dlp: ${String(err)}` });
      return;
    }

    let spawnError: Error | null = null;
    child.once('error', (err) => {
      spawnError = err;
    });

    const closed = exitCode(child);
    await Promise.all([
      eachLine(child.stdout, (line) => {
        const p = parseProgressLine(line);
        emit(p ? { type: 'progress', ...p } : { type: 'log', line });
      }),
      eachLine(child.stderr, (line) => emit({ type: 'log', line })),
    ]);
    const { code } = await closed;

    if (cancelled) {
      emit({ type: 'finished', success: false, message: 'Descarga cancelada.' });
    } else if (spawnError) {
      emit({
        type: 'finished',
        success: false,
        message: `No se pudo ejecutar yt-dlp: ${(spawnError as Error).message}`,
      });
    } else if (code === 0) {
      emit({ type: 'finished', success: true, message: '¡Descarga completada!', outputDir: config.outputDir.trim() });
    } else {
      emit({
        type: 'finished',
        success: false,
        message: 'No se pudo completar la descarga. Abrí el registro para ver el detalle.',
      });
    }
  })();

  return {
    cancel() {
      cancelled = true;
      if (child) killTree(child);
    },
    done,
  };
}

export function queryVersion(runtime: Runtime): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      runtime.ytdlpPath,
      ['--version'],
      { env: childEnv(), windowsHide: true, timeout: 30_000 },
      (_err, stdout) => resolve(String(stdout ?? '').trim() || 'desconocida'),
    );
  });
}

/** Corre `yt-dlp -U` y avisa el resultado. */
export async function runUpdate(runtime: Runtime, emit: (ev: UpdateEvent) => void): Promise<void> {
  await removeStaleOld(runtime.ytdlpPath);
  emit({ type: 'log', line: 'Buscando actualizaciones...' });

  const collected: string[] = [];
  const child = spawn(runtime.ytdlpPath, ['-U'], {
    env: childEnv(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const onLine = (line: string) => {
    collected.push(line);
    emit({ type: 'log', line });
  };
  const closed = exitCode(child);
  await Promise.all([eachLine(child.stdout, onLine), eachLine(child.stderr, onLine)]);
  const { code } = await closed;
  const text = collected.join('\n').toLowerCase();

  if (code === 0) {
    await removeStaleOld(runtime.ytdlpPath);
    await markSelfUpdated(runtime);
    const version = await queryVersion(runtime);
    const message = text.includes('is up to date')
      ? 'Ya tenés la última versión disponible.'
      : `Actualización completada (${version}).`;
    emit({ type: 'finished', success: true, message, version });
    return;
  }

  const permission = ['permission denied', 'access is denied', 'acceso denegado', 'errno 13', 'winerror 5'].some(
    (s) => text.includes(s),
  );
  emit({
    type: 'finished',
    success: false,
    message: permission
      ? 'No se pudo actualizar por falta de permisos en la carpeta de datos de la app.'
      : 'No se pudo actualizar. Abrí el registro para ver el detalle.',
  });
}
