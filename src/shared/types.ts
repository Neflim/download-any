// Tipos y opciones compartidos entre el proceso principal y la interfaz.

export type DownloadMode = 'video_audio' | 'audio' | 'video';
export type VideoQuality = 'best' | '2160' | '1440' | '1080' | '720' | '480';
export type VideoContainer = 'auto' | 'mp4' | 'mkv' | 'webm';
export type AudioFormat = 'mp3' | 'm4a' | 'opus' | 'flac' | 'wav';
export type CookiesBrowser = 'none' | 'firefox' | 'chrome' | 'chromium' | 'brave' | 'edge';

export interface DownloadConfig {
  mode: DownloadMode;
  quality: VideoQuality;
  videoContainer: VideoContainer;
  audioFormat: AudioFormat;
  outputDir: string;
  outputTemplate: string;
  downloadSubtitles: boolean;
  embedSubtitles: boolean;
  subtitleLangs: string;
  embedThumbnail: boolean;
  embedMetadata: boolean;
  /** true = baja solo un video aunque el enlace sea de una playlist. */
  noPlaylist: boolean;
  sponsorblockRemove: boolean;
  cookiesBrowser: CookiesBrowser;
  rateLimit: string;
  extraArgs: string;
}

export interface Option<T extends string> {
  value: T;
  label: string;
}

export const MODES: Option<DownloadMode>[] = [
  { value: 'video_audio', label: 'Video + Audio' },
  { value: 'audio', label: 'Solo Audio' },
  { value: 'video', label: 'Solo Video' },
];

export const QUALITIES: Option<VideoQuality>[] = [
  { value: 'best', label: 'Máxima' },
  { value: '2160', label: '4K (2160p)' },
  { value: '1440', label: '2K (1440p)' },
  { value: '1080', label: '1080p' },
  { value: '720', label: '720p' },
  { value: '480', label: '480p' },
];

export const CONTAINERS: Option<VideoContainer>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'mp4', label: 'MP4' },
  { value: 'mkv', label: 'MKV' },
  { value: 'webm', label: 'WebM' },
];

export const AUDIO_FORMATS: Option<AudioFormat>[] = [
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A' },
  { value: 'opus', label: 'Opus' },
  { value: 'flac', label: 'FLAC' },
  { value: 'wav', label: 'WAV' },
];

export const COOKIE_BROWSERS: Option<CookiesBrowser>[] = [
  { value: 'none', label: 'Ninguno' },
  { value: 'firefox', label: 'Firefox' },
  { value: 'chrome', label: 'Chrome' },
  { value: 'chromium', label: 'Chromium' },
  { value: 'brave', label: 'Brave' },
  { value: 'edge', label: 'Edge' },
];

export function defaultConfig(downloadsDir: string): DownloadConfig {
  return {
    mode: 'video_audio',
    quality: '1080',
    videoContainer: 'mp4',
    audioFormat: 'mp3',
    outputDir: downloadsDir,
    outputTemplate: '%(title)s [%(id)s].%(ext)s',
    downloadSubtitles: false,
    embedSubtitles: false,
    subtitleLangs: 'es,en',
    embedThumbnail: true,
    embedMetadata: true,
    noPlaylist: true,
    sponsorblockRemove: false,
    cookiesBrowser: 'none',
    rateLimit: '',
    extraArgs: '',
  };
}

export type RuntimeState =
  | { status: 'preparing' }
  | { status: 'ready'; ytdlpVersion: string }
  | { status: 'failed'; error: string };

export type DownloadEvent =
  | { type: 'started'; command: string }
  | { type: 'progress'; percent: number; speed: string; eta: string; total: string }
  | { type: 'log'; line: string }
  | { type: 'finished'; success: boolean; message: string; outputDir?: string };

export type UpdateEvent =
  | { type: 'log'; line: string }
  | { type: 'finished'; success: boolean; message: string; version?: string };

export type PresetDir = 'downloads' | 'videos' | 'music';

/** API que el preload expone a la interfaz como `window.api`. */
export interface DownloadAnyApi {
  getConfig(): Promise<DownloadConfig>;
  saveConfig(config: DownloadConfig): Promise<void>;
  getRuntime(): Promise<RuntimeState>;
  onRuntime(cb: (state: RuntimeState) => void): void;
  startDownload(url: string, config: DownloadConfig): Promise<void>;
  cancelDownload(): Promise<void>;
  onDownload(cb: (ev: DownloadEvent) => void): void;
  updateYtdlp(): Promise<void>;
  onUpdate(cb: (ev: UpdateEvent) => void): void;
  presetDir(which: PresetDir): Promise<string>;
  chooseDir(current: string): Promise<string | null>;
  openDir(dir: string): Promise<void>;
  readClipboard(): Promise<string>;
  writeClipboard(text: string): Promise<void>;
}
