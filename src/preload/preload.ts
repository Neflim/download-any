// Puente seguro entre la interfaz y el proceso principal: la página no tiene
// acceso a Node, solo a estas funciones.

import { contextBridge, ipcRenderer } from 'electron';
import type { DownloadAnyApi } from '../shared/types.ts';

const api: DownloadAnyApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  getRuntime: () => ipcRenderer.invoke('runtime:get'),
  onRuntime: (cb) => {
    ipcRenderer.on('runtime', (_e, state) => cb(state));
  },
  startDownload: (url, config) => ipcRenderer.invoke('download:start', url, config),
  cancelDownload: () => ipcRenderer.invoke('download:cancel'),
  onDownload: (cb) => {
    ipcRenderer.on('download', (_e, ev) => cb(ev));
  },
  updateYtdlp: () => ipcRenderer.invoke('ytdlp:update'),
  onUpdate: (cb) => {
    ipcRenderer.on('update', (_e, ev) => cb(ev));
  },
  presetDir: (which) => ipcRenderer.invoke('dir:preset', which),
  chooseDir: (current) => ipcRenderer.invoke('dir:choose', current),
  openDir: (dir) => ipcRenderer.invoke('dir:open', dir),
  readClipboard: () => ipcRenderer.invoke('clipboard:read'),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard:write', text),
};

contextBridge.exposeInMainWorld('api', api);
