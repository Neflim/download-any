// Interfaz: lee y guarda la configuración, y muestra el estado de las descargas.

import { PLATFORM_LABELS, detectPlatform } from '../shared/platform.ts';
import {
  AUDIO_FORMATS,
  CONTAINERS,
  COOKIE_BROWSERS,
  type DownloadAnyApi,
  type DownloadConfig,
  type DownloadEvent,
  MODES,
  type Option,
  type PresetDir,
  QUALITIES,
  type RuntimeState,
  type UpdateEvent,
} from '../shared/types.ts';

declare global {
  interface Window {
    api: DownloadAnyApi;
  }
}

const api = window.api;
const MAX_LOGS = 400;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta el elemento #${id}`);
  return el as T;
};
const input = (id: string) => $<HTMLInputElement>(id);

// ---- Estado ----
let config: DownloadConfig;
let runtime: RuntimeState = { status: 'preparing' };
let downloading = false;
let updating = false;
let logs: string[] = [];
let showLogs = false;
let lastOutputDir = '';

// ---- Grupos de botones (formato, calidad, etc.) ----
type GroupKey = 'mode' | 'quality' | 'videoContainer' | 'audioFormat' | 'cookiesBrowser';

function buildGroup<K extends GroupKey>(containerId: string, key: K, options: Option<DownloadConfig[K]>[]) {
  const el = $(containerId);
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = opt.label;
    btn.dataset.value = opt.value;
    btn.addEventListener('click', () => {
      if (downloading) return;
      config[key] = opt.value;
      persist();
      render();
    });
    el.appendChild(btn);
  }
}

function renderGroup(containerId: string, value: string) {
  for (const btn of $(containerId).querySelectorAll<HTMLButtonElement>('button')) {
    btn.classList.toggle('active', btn.dataset.value === value);
    btn.disabled = downloading;
  }
}

// ---- Campos de texto y casillas ----
const textFields: [string, 'outputDir' | 'outputTemplate' | 'subtitleLangs' | 'rateLimit' | 'extraArgs'][] = [
  ['output-dir', 'outputDir'],
  ['output-template', 'outputTemplate'],
  ['subtitle-langs', 'subtitleLangs'],
  ['rate-limit', 'rateLimit'],
  ['extra-args', 'extraArgs'],
];

const checkboxes: [string, 'embedThumbnail' | 'embedMetadata' | 'downloadSubtitles' | 'embedSubtitles' | 'sponsorblockRemove'][] = [
  ['embed-thumbnail', 'embedThumbnail'],
  ['embed-metadata', 'embedMetadata'],
  ['download-subs', 'downloadSubtitles'],
  ['embed-subs', 'embedSubtitles'],
  ['sponsorblock', 'sponsorblockRemove'],
];

let saveTimer: number | undefined;
function persist() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => api.saveConfig(config), 300);
}

function thumbnailSupported(): boolean {
  if (config.mode === 'audio') return config.audioFormat !== 'wav';
  return config.videoContainer !== 'webm';
}

// ---- Registro ----
function pushLog(line: string) {
  logs.push(line);
  if (logs.length > MAX_LOGS) logs = logs.slice(-MAX_LOGS);
  renderLogs();
}

function renderLogs() {
  $('logs-card').hidden = logs.length === 0;
  $('logs-toggle').textContent = showLogs ? `Ocultar registro (${logs.length}) ▲` : `Ver registro (${logs.length}) ▼`;
  const pre = $('logs');
  pre.hidden = !showLogs;
  if (showLogs) {
    const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
    pre.textContent = logs.join('\n');
    if (atBottom) pre.scrollTop = pre.scrollHeight;
  }
}

// ---- Avisos ----
function setStatus(kind: 'info' | 'ok' | 'err' | null, text = '') {
  const banner = $('status-banner');
  banner.hidden = kind === null;
  banner.className = `banner ${kind ?? ''}`;
  $('status-text').textContent = text;
  $('open-folder-btn').hidden = kind !== 'ok' || !lastOutputDir;
}

function setUpdateBanner(kind: 'info' | 'ok' | 'err' | null, text = '') {
  const banner = $('update-banner');
  banner.hidden = kind === null;
  banner.className = `banner ${kind ?? ''}`;
  $('update-text').textContent = text;
}

function setProgress(percent: number | null) {
  $('progress-wrap').hidden = percent === null;
  $('progress-bar').style.width = `${percent ?? 0}%`;
}

// ---- Render general ----
function render() {
  const isAudio = config.mode === 'audio';
  renderGroup('mode-group', config.mode);
  renderGroup('quality-group', config.quality);
  renderGroup('container-group', config.videoContainer);
  renderGroup('audio-group', config.audioFormat);
  renderGroup('cookies-group', config.cookiesBrowser);
  $('video-options').hidden = isAudio;
  $('audio-options').hidden = !isAudio;

  const thumbOk = thumbnailSupported();
  const thumb = input('embed-thumbnail');
  thumb.disabled = !thumbOk || downloading;
  thumb.closest('label')?.classList.toggle('disabled', !thumbOk);
  $('thumbnail-note').hidden = thumbOk;

  $('embed-subs-row').hidden = isAudio;
  $('subs-langs-row').hidden = !config.downloadSubtitles;

  for (const [id] of checkboxes) {
    if (id !== 'embed-thumbnail') input(id).disabled = downloading;
  }
  for (const [id] of textFields) input(id).disabled = downloading;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-preset], #choose-dir-btn')) {
    b.disabled = downloading;
  }

  // Indicador de plataforma y playlist
  const url = input('url').value;
  const platform = detectPlatform(url);
  const badge = $('platform-badge');
  badge.hidden = url.trim() === '';
  badge.textContent = PLATFORM_LABELS[platform];
  badge.classList.toggle('invalid', platform === 'invalid');
  $('playlist-row').hidden = platform !== 'youtube';
  input('playlist').disabled = downloading;

  // Botones principales
  const ready = runtime.status === 'ready';
  $('download-btn').hidden = downloading;
  $<HTMLButtonElement>('download-btn').disabled = updating;
  $('cancel-btn').hidden = !downloading;
  $<HTMLButtonElement>('update-btn').disabled = !ready || downloading || updating;
  $('update-btn').textContent = updating ? 'Actualizando...' : 'Actualizar';
  input('url').disabled = downloading;
  $<HTMLButtonElement>('paste-btn').disabled = downloading;

  const rb = $('runtime-badge');
  if (runtime.status === 'preparing') {
    rb.className = 'badge badge-warn';
    rb.textContent = 'Iniciando...';
    rb.title = '';
  } else if (runtime.status === 'ready') {
    rb.className = 'badge badge-ok';
    rb.textContent = '● Listo';
    rb.title = `yt-dlp ${runtime.ytdlpVersion}`;
  } else {
    rb.className = 'badge badge-err';
    rb.textContent = '● Error al iniciar';
    rb.title = runtime.error;
  }
}

function fillInputs() {
  for (const [id, key] of textFields) input(id).value = config[key];
  for (const [id, key] of checkboxes) input(id).checked = config[key];
  input('playlist').checked = false;
}

// ---- Acciones ----
async function startDownload() {
  if (downloading || updating) return;
  const url = input('url').value.trim();
  if (!url) {
    setStatus('err', 'Pegá un enlace antes de descargar.');
    return;
  }
  if (runtime.status === 'preparing') {
    setStatus('err', 'Esperá un momento, la aplicación se está iniciando...');
    return;
  }
  if (runtime.status === 'failed') {
    setStatus('err', runtime.error);
    return;
  }

  const runConfig: DownloadConfig = {
    ...config,
    noPlaylist: !(detectPlatform(url) === 'youtube' && input('playlist').checked),
  };
  downloading = true;
  logs = [];
  showLogs = false;
  lastOutputDir = '';
  renderLogs();
  setProgress(0);
  setStatus('info', 'Iniciando descarga...');
  render();
  await api.startDownload(url, runConfig);
}

function onDownload(ev: DownloadEvent) {
  switch (ev.type) {
    case 'started':
      pushLog(`$ ${ev.command}`);
      break;
    case 'progress': {
      setProgress(ev.percent);
      const extra = [ev.speed, ev.eta && `ETA ${ev.eta}`, ev.total].filter(Boolean).join(' · ');
      setStatus('info', `Descargando... ${ev.percent.toFixed(1)}%${extra ? ` · ${extra}` : ''}`);
      break;
    }
    case 'log':
      pushLog(ev.line);
      break;
    case 'finished':
      downloading = false;
      lastOutputDir = ev.success ? (ev.outputDir ?? '') : '';
      if (ev.success) setProgress(100);
      else setProgress(null);
      setStatus(ev.success ? 'ok' : 'err', ev.message);
      render();
      break;
  }
}

async function startUpdate() {
  if (updating || downloading || runtime.status !== 'ready') return;
  updating = true;
  logs = [];
  showLogs = false;
  renderLogs();
  setUpdateBanner('info', 'Buscando actualizaciones...');
  render();
  await api.updateYtdlp();
}

function onUpdate(ev: UpdateEvent) {
  if (ev.type === 'log') {
    pushLog(ev.line);
    return;
  }
  updating = false;
  setUpdateBanner(ev.success ? 'ok' : 'err', ev.message);
  render();
}

// ---- Inicio ----
async function init() {
  config = await api.getConfig();

  buildGroup('mode-group', 'mode', MODES);
  buildGroup('quality-group', 'quality', QUALITIES);
  buildGroup('container-group', 'videoContainer', CONTAINERS);
  buildGroup('audio-group', 'audioFormat', AUDIO_FORMATS);
  buildGroup('cookies-group', 'cookiesBrowser', COOKIE_BROWSERS);

  for (const [id, key] of textFields) {
    input(id).addEventListener('input', () => {
      config[key] = input(id).value;
      persist();
    });
  }
  for (const [id, key] of checkboxes) {
    input(id).addEventListener('change', () => {
      config[key] = input(id).checked;
      persist();
      render();
    });
  }

  const url = input('url');
  url.addEventListener('input', render);
  url.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startDownload();
  });
  $('paste-btn').addEventListener('click', async () => {
    url.value = (await api.readClipboard()).trim();
    render();
    url.focus();
  });
  $('download-btn').addEventListener('click', startDownload);
  $('cancel-btn').addEventListener('click', () => {
    pushLog('Cancelando descarga...');
    api.cancelDownload();
  });
  $('update-btn').addEventListener('click', startUpdate);
  $('open-folder-btn').addEventListener('click', () => lastOutputDir && api.openDir(lastOutputDir));

  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
    btn.addEventListener('click', async () => {
      config.outputDir = await api.presetDir(btn.dataset.preset as PresetDir);
      input('output-dir').value = config.outputDir;
      persist();
    });
  }
  $('choose-dir-btn').addEventListener('click', async () => {
    const dir = await api.chooseDir(config.outputDir);
    if (dir) {
      config.outputDir = dir;
      input('output-dir').value = dir;
      persist();
    }
  });

  $('advanced-toggle').addEventListener('click', () => {
    const adv = $('advanced');
    adv.hidden = !adv.hidden;
    $('advanced-toggle').textContent = adv.hidden ? 'Más opciones ▼' : 'Menos opciones ▲';
  });
  $('logs-toggle').addEventListener('click', () => {
    showLogs = !showLogs;
    renderLogs();
  });
  $('copy-logs-btn').addEventListener('click', async () => {
    if (!logs.length) return;
    await api.writeClipboard(logs.join('\n'));
    const btn = $('copy-logs-btn');
    btn.textContent = 'Copiado ✓';
    window.setTimeout(() => (btn.textContent = 'Copiar registro'), 2000);
  });
  $('clear-logs-btn').addEventListener('click', () => {
    logs = [];
    showLogs = false;
    renderLogs();
  });
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
    btn.addEventListener('click', () => {
      $(btn.dataset.close ?? '').hidden = true;
    });
  }

  api.onDownload(onDownload);
  api.onUpdate(onUpdate);
  api.onRuntime((state) => {
    runtime = state;
    render();
  });
  // Por si el estado llegó antes de suscribirse.
  const current = await api.getRuntime();
  if (runtime.status === 'preparing') runtime = current;

  fillInputs();
  render();
  renderLogs();
  url.focus();
}

init();
