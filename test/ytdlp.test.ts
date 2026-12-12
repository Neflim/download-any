// Prueba el lector de salida con un "yt-dlp" falso que imita el bug de Windows:
// manda una línea que no es UTF-8 válido y sigue escribiendo después.

import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Runtime } from '../src/main/runtime.ts';
import { startDownload } from '../src/main/ytdlp.ts';
import { type DownloadEvent, defaultConfig } from '../src/shared/types.ts';

const skip = process.platform === 'win32' ? 'usa un script con shebang' : false;

function fakeYtdlp(dir: string, body: string): string {
  const file = path.join(dir, 'yt-dlp');
  writeFileSync(file, `#!${process.execPath}\n${body}`);
  chmodSync(file, 0o755);
  return file;
}

function runtimeWith(ytdlpPath: string, dir: string): Runtime {
  return { ytdlpPath, ffmpegDir: dir, ffmpegPath: '', ffprobePath: '', qjsPath: null, bundleDir: dir };
}

test('no corta el pipe ante bytes que no son UTF-8 y lee hasta el final', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'da-test-'));
  const ytdlp = fakeYtdlp(
    dir,
    `
const out = (s) => process.stdout.write(s);
out('linea 1\\n');
// "Canción" en cp1252, como lo manda yt-dlp en Windows por un pipe
out(Buffer.from([0x43, 0x61, 0x6e, 0x63, 0x69, 0xf3, 0x6e, 0x0a]));
setTimeout(() => {
  out('PROG| 50.0%|1.00MiB/s|00:01|10MiB\\n');
  out('[download] linea final\\n');
  process.stderr.write('aviso por stderr\\n');
  process.exit(0);
}, 200);
`,
  );

  const events: DownloadEvent[] = [];
  const handle = startDownload(runtimeWith(ytdlp, dir), 'https://youtu.be/abc', defaultConfig(dir), (ev) =>
    events.push(ev),
  );
  await handle.done;

  const logs = events.flatMap((e) => (e.type === 'log' ? [e.line] : []));
  assert.ok(logs.includes('linea 1'));
  assert.ok(logs.some((l) => l.startsWith('Canci') && l.endsWith('n')), 'la línea inválida llega con reemplazo');
  assert.ok(logs.includes('[download] linea final'), 'sigue leyendo después de la línea inválida');
  assert.ok(logs.includes('aviso por stderr'));
  assert.ok(events.some((e) => e.type === 'progress' && e.percent === 50));
  const fin = events.at(-1);
  assert.equal(fin?.type, 'finished');
  assert.equal(fin?.type === 'finished' && fin.success, true);
});

test('pasa UTF-8 forzado a yt-dlp', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'da-test-'));
  const ytdlp = fakeYtdlp(dir, `console.log('ENC=' + process.env.PYTHONIOENCODING + ',' + process.env.PYTHONUTF8);`);
  const events: DownloadEvent[] = [];
  await startDownload(runtimeWith(ytdlp, dir), 'https://youtu.be/abc', defaultConfig(dir), (ev) => events.push(ev))
    .done;
  assert.ok(events.some((e) => e.type === 'log' && e.line === 'ENC=utf-8,1'));
});

test('cancelar mata el proceso y avisa', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'da-test-'));
  const ytdlp = fakeYtdlp(dir, `console.log('arranco'); setInterval(() => {}, 1000);`);
  const events: DownloadEvent[] = [];
  const handle = startDownload(runtimeWith(ytdlp, dir), 'https://youtu.be/abc', defaultConfig(dir), (ev) => {
    events.push(ev);
    if (ev.type === 'log' && ev.line === 'arranco') handle.cancel();
  });
  await handle.done;
  const fin = events.at(-1);
  assert.equal(fin?.type === 'finished' && fin.message, 'Descarga cancelada.');
});

test('error claro si yt-dlp falla', { skip }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'da-test-'));
  const ytdlp = fakeYtdlp(dir, `console.error('ERROR: algo salió mal'); process.exit(1);`);
  const events: DownloadEvent[] = [];
  await startDownload(runtimeWith(ytdlp, dir), 'https://youtu.be/abc', defaultConfig(dir), (ev) => events.push(ev))
    .done;
  const fin = events.at(-1);
  assert.equal(fin?.type === 'finished' && fin.success, false);
  assert.ok(events.some((e) => e.type === 'log' && e.line === 'ERROR: algo salió mal'));
});
