// Detecta la plataforma solo para mostrar un indicador. Nunca se le pide al
// usuario que elija el sitio: yt-dlp resuelve el enlace por su cuenta.

export type Platform = 'youtube' | 'twitter' | 'instagram' | 'other' | 'invalid';

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: 'YouTube',
  twitter: 'Twitter',
  instagram: 'Instagram',
  other: 'Enlace válido',
  invalid: 'Enlace inválido',
};

function withScheme(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function hostOf(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const host = new URL(withScheme(trimmed)).hostname.toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}

const is = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function detectPlatform(raw: string): Platform {
  const host = hostOf(raw);
  if (!host) return 'invalid';
  if (host === 'youtu.be' || is(host, 'youtube.com') || is(host, 'youtube-nocookie.com')) {
    return 'youtube';
  }
  if (is(host, 'x.com') || is(host, 'twitter.com') || host === 'fxtwitter.com' || host === 'vxtwitter.com') {
    return 'twitter';
  }
  if (is(host, 'instagram.com') || host === 'instagr.am') return 'instagram';
  return host.includes('.') ? 'other' : 'invalid';
}

/** Agrega https:// si falta y pasa los proxies de Twitter (fx/vx) a x.com. */
export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Pegá un enlace de YouTube, Twitter o Instagram para descargar.');
  }
  let url: URL;
  try {
    url = new URL(withScheme(trimmed));
  } catch {
    throw new Error(`La URL no es válida: ${trimmed}`);
  }
  const host = url.hostname.toLowerCase();
  if (host === 'fxtwitter.com' || host === 'vxtwitter.com') url.hostname = 'x.com';
  return url.toString();
}
