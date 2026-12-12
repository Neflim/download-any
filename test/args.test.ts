import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildYtdlpArgs, commandPreview, parseProgressLine, splitShellArgs } from '../src/main/args.ts';
import { detectPlatform, normalizeUrl } from '../src/shared/platform.ts';
import { type DownloadConfig, defaultConfig } from '../src/shared/types.ts';

const paths = { ffmpegDir: '/tmp/bundled-runtime/bin', qjsPath: '/tmp/bundled-runtime/qjs' };
const cfg = (over: Partial<DownloadConfig> = {}): DownloadConfig => ({ ...defaultConfig('/tmp/out'), ...over });

test('detecta plataformas automáticamente', () => {
  assert.equal(detectPlatform('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube');
  assert.equal(detectPlatform('https://youtu.be/dQw4w9WgXcQ'), 'youtube');
  assert.equal(detectPlatform('https://x.com/user/status/1234567890'), 'twitter');
  assert.equal(detectPlatform('https://twitter.com/user/status/1234567890'), 'twitter');
  assert.equal(detectPlatform('https://www.instagram.com/reel/Cxyz12345/'), 'instagram');
  assert.equal(detectPlatform('https://vimeo.com/123456'), 'other');
  assert.equal(detectPlatform('youtube.com/watch?v=abc'), 'youtube');
  assert.equal(detectPlatform(''), 'invalid');
  assert.equal(detectPlatform('hola'), 'invalid');
});

test('normaliza URLs y proxies de Twitter', () => {
  assert.equal(normalizeUrl('youtu.be/abc'), 'https://youtu.be/abc');
  assert.equal(normalizeUrl('https://fxtwitter.com/u/status/1'), 'https://x.com/u/status/1');
  assert.throws(() => normalizeUrl('   '), /Pegá un enlace/);
});

test('arma argumentos con ffmpeg y QuickJS empaquetados', () => {
  const args = buildYtdlpArgs('https://youtu.be/abc', cfg(), paths);
  assert.ok(args.includes('--ffmpeg-location'));
  assert.ok(args.includes('/tmp/bundled-runtime/bin'));
  assert.ok(args.includes('--no-js-runtimes'));
  assert.ok(args.includes('quickjs:/tmp/bundled-runtime/qjs'));
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--playlist-items'));
  assert.ok(args.includes('--embed-thumbnail'));
  assert.deepEqual(args.slice(args.indexOf('-P'), args.indexOf('-P') + 2), ['-P', '/tmp/out']);
  assert.equal(args.at(-1), 'https://youtu.be/abc');
});

test('rutas de Windows con letra de unidad', () => {
  const args = buildYtdlpArgs('https://youtu.be/abc', cfg(), {
    ffmpegDir: 'C:\\App\\bin\\ffmpeg-bundle\\bin',
    qjsPath: 'C:\\App\\bin\\qjs.exe',
  });
  assert.ok(args.includes('quickjs:C:\\App\\bin\\qjs.exe'));
});

test('selección de formato según modo, calidad y contenedor', () => {
  const at = (a: string[], flag: string) => a[a.indexOf(flag) + 1];

  const mp4 = buildYtdlpArgs('u.com/x', cfg({ quality: '720', videoContainer: 'mp4' }), paths);
  assert.equal(at(mp4, '-f'), 'bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best');
  assert.equal(at(mp4, '--merge-output-format'), 'mp4');

  const auto = buildYtdlpArgs('u.com/x', cfg({ quality: 'best', videoContainer: 'auto' }), paths);
  assert.equal(at(auto, '-f'), 'bestvideo+bestaudio/best');
  assert.ok(!auto.includes('--merge-output-format'));

  const vid = buildYtdlpArgs('u.com/x', cfg({ mode: 'video', quality: '1080', videoContainer: 'mkv' }), paths);
  assert.equal(at(vid, '-f'), 'bestvideo[height<=1080]/bestvideo');
  assert.equal(at(vid, '--remux-video'), 'mkv');

  const aud = buildYtdlpArgs('u.com/x', cfg({ mode: 'audio', audioFormat: 'flac', embedSubtitles: true }), paths);
  assert.equal(at(aud, '--audio-format'), 'flac');
  assert.ok(aud.includes('-x'));
  assert.ok(!aud.includes('--embed-subs'));
});

test('no incrusta portada en WebM ni en WAV', () => {
  assert.ok(!buildYtdlpArgs('u.com/x', cfg({ videoContainer: 'webm' }), paths).includes('--embed-thumbnail'));
  assert.ok(buildYtdlpArgs('u.com/x', cfg({ videoContainer: 'mkv' }), paths).includes('--embed-thumbnail'));
  assert.ok(!buildYtdlpArgs('u.com/x', cfg({ mode: 'audio', audioFormat: 'wav' }), paths).includes('--embed-thumbnail'));
});

test('la playlist completa solo se permite en YouTube', () => {
  const yt = buildYtdlpArgs('https://www.youtube.com/watch?v=abc&list=PL123', cfg({ noPlaylist: false }), paths);
  assert.ok(!yt.includes('--no-playlist'));
  assert.ok(!yt.includes('--playlist-items'));

  const tw = buildYtdlpArgs('https://twitter.com/user/status/1', cfg({ noPlaylist: false }), paths);
  assert.ok(tw.includes('--no-playlist'));
  assert.ok(tw.includes('--playlist-items'));
});

test('lee líneas de progreso', () => {
  assert.deepEqual(parseProgressLine('PROG| 42.5%| 3.20MiB/s|00:12| 50.00MiB'), {
    percent: 42.5,
    speed: '3.20MiB/s',
    eta: '00:12',
    total: '50.00MiB',
  });
  assert.equal(parseProgressLine('[download] algo'), null);
  assert.equal(parseProgressLine('PROG|N/A|||'), null);
  assert.equal(parseProgressLine('PROG|150%|||')?.percent, 100);
});

test('separa opciones extra con comillas', () => {
  assert.deepEqual(splitShellArgs('--retries 5 --user-agent "Mozilla/5.0 Test"'), [
    '--retries',
    '5',
    '--user-agent',
    'Mozilla/5.0 Test',
  ]);
  assert.deepEqual(splitShellArgs("  -o 'a b.%(ext)s'  "), ['-o', 'a b.%(ext)s']);
  assert.deepEqual(splitShellArgs(''), []);
});

test('la vista previa del comando pone comillas donde hace falta', () => {
  assert.equal(commandPreview(['-o', '%(title)s [%(id)s].%(ext)s']), 'yt-dlp -o "%(title)s [%(id)s].%(ext)s"');
});
