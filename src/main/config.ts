// Guarda y carga la configuración en `<datos de la app>/config.json`.

import fs from 'node:fs';
import path from 'node:path';
import { type DownloadConfig, defaultConfig } from '../shared/types.ts';

export class ConfigStore {
  private readonly file: string;
  private readonly downloadsDir: string;

  constructor(userDataDir: string, downloadsDir: string) {
    this.file = path.join(userDataDir, 'config.json');
    this.downloadsDir = downloadsDir;
  }

  load(): DownloadConfig {
    const defaults = defaultConfig(this.downloadsDir);
    let saved: Partial<DownloadConfig> = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      // Sin archivo o archivo dañado: se usan los valores por defecto.
    }
    return this.sanitize({ ...defaults, ...saved });
  }

  save(config: DownloadConfig): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.sanitize(config), null, 2));
    } catch {
      // No es crítico: la app sigue funcionando sin guardar.
    }
  }

  sanitize(config: DownloadConfig): DownloadConfig {
    const out = { ...defaultConfig(this.downloadsDir), ...config };
    if (!out.outputDir || !out.outputDir.trim()) out.outputDir = this.downloadsDir;
    return out;
  }
}
