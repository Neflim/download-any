// Arma los argumentos de yt-dlp y lee sus líneas de progreso.
// Es código puro (sin Electron), así se puede testear con `node --test`.

import { detectPlatform } from '../shared/platform.ts';
import type { DownloadConfig } from '../shared/types.ts';

export const PROGRESS_TEMPLATE =
  'download:PROG|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress._total_bytes_estimate_str)s';

/** yt-dlp no puede incrustar portada en WebM ni en WAV. */
export function supportsThumbnailEmbedding(config: DownloadConfig): boolean {
  if (config.mode === 'audio') return config.audioFormat !== 'wav';
  return config.videoContainer !== 'webm';
}

function formatSelector(config: DownloadConfig): string {
  const h = config.quality === 'best' ? null : Number(config.quality);

  if (config.mode === 'video') {
    return h ? `bestvideo[height<=${h}]/bestvideo` : 'bestvideo';
  }
  // video + audio
  if (config.videoContainer === 'mp4') {
    return h
      ? `bestvideo[height<=${h}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${h}]+bestaudio/best[height<=${h}]/best`
      : 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best';
  }
  return h ? `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]/best` : 'bestvideo+bestaudio/best';
}

export interface ArgsPaths {
  /** Carpeta que contiene ffmpeg y ffprobe. */
  ffmpegDir: string;
  /** Ruta a qjs (QuickJS) para resolver YouTube, si está empaquetado. */
  qjsPath?: string | null;
}

export function buildYtdlpArgs(url: string, config: DownloadConfig, paths: ArgsPaths): string[] {
  const args = [
    '--newline',
    '--progress',
    '--progress-template',
    PROGRESS_TEMPLATE,
    '--ffmpeg-location',
    paths.ffmpegDir,
  ];

  if (paths.qjsPath) {
    args.push('--no-js-runtimes', '--js-runtimes', `quickjs:${paths.qjsPath}`);
  }

  args.push('-P', config.outputDir.trim());
  const template = config.outputTemplate.trim();
  if (template) args.push('-o', template);

  if (config.mode === 'audio') {
    args.push('-f', 'bestaudio/best', '-x', '--audio-format', config.audioFormat, '--audio-quality', '0');
  } else {
    args.push('-f', formatSelector(config));
    if (config.videoContainer !== 'auto') {
      args.push(config.mode === 'video' ? '--remux-video' : '--merge-output-format', config.videoContainer);
    }
  }

  // Por defecto baja un solo video: evita que un tweet citado o un carrusel de
  // Instagram bajen de más. Las playlists solo se permiten en YouTube y a pedido.
  const allowPlaylist = !config.noPlaylist && detectPlatform(url) === 'youtube';
  if (!allowPlaylist) args.push('--no-playlist', '--playlist-items', '1');

  if (config.downloadSubtitles) {
    args.push('--write-subs', '--write-auto-subs');
    const langs = config.subtitleLangs.trim();
    if (langs) args.push('--sub-langs', langs);
  }
  if (config.embedSubtitles && config.mode !== 'audio') args.push('--embed-subs');
  if (config.embedThumbnail && supportsThumbnailEmbedding(config)) args.push('--embed-thumbnail');
  if (config.embedMetadata) args.push('--embed-metadata');
  if (config.sponsorblockRemove) args.push('--sponsorblock-remove', 'sponsor');
  if (config.cookiesBrowser !== 'none') args.push('--cookies-from-browser', config.cookiesBrowser);

  const rate = config.rateLimit.trim();
  if (rate) args.push('--limit-rate', rate);

  args.push(...splitShellArgs(config.extraArgs));
  args.push(url);
  return args;
}

/** Separa opciones extra respetando comillas simples y dobles. */
export function splitShellArgs(input: string): string[] {
  const out: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  for (const ch of input) {
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (/\s/.test(ch) && !inSingle && !inDouble) {
      if (current) {
        out.push(current);
        current = '';
      }
    } else current += ch;
  }
  if (current) out.push(current);
  return out;
}

export interface Progress {
  percent: number;
  speed: string;
  eta: string;
  total: string;
}

/** Lee una línea `PROG|porcentaje|velocidad|eta|total` de nuestro --progress-template. */
export function parseProgressLine(line: string): Progress | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('PROG|')) return null;
  const [pctRaw = '', speed = '', eta = '', total = ''] = trimmed.slice(5).split('|');
  const percent = Number.parseFloat(pctRaw.trim().replace(/%$/, '').trim());
  if (Number.isNaN(percent)) return null;
  return {
    percent: Math.min(100, Math.max(0, percent)),
    speed: speed.trim(),
    eta: eta.trim(),
    total: total.trim(),
  };
}

/** Comando legible para el registro, con comillas donde hacen falta. */
export function commandPreview(args: string[]): string {
  const quote = (a: string) => (/[\s"'|&<>()]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  return ['yt-dlp', ...args.map(quote)].join(' ');
}
