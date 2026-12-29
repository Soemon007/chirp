import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { ChirpApi, NestView, UiState, Utterance } from '../shared/ipc';

const api: ChirpApi = {
  onState: (cb) => { ipcRenderer.on('chirp:state', (_e, s: UiState) => cb(s)); },
  onNest: (cb) => { ipcRenderer.on('chirp:nest', (_e, n: NestView) => cb(n)); },
  onSay: (cb) => { ipcRenderer.on('chirp:say', (_e, u: Utterance) => cb(u)); },
  send: (a) => ipcRenderer.send('chirp:action', a),
  dropFolder: (file) => ipcRenderer.send('chirp:action', { type: 'drop-folder', path: webUtils.getPathForFile(file) }),
  setInteractive: (on) => ipcRenderer.send('chirp:interactive', on),
  microphone: () => ipcRenderer.invoke('chirp:microphone'),
  drag: (dx) => ipcRenderer.send('chirp:drag', dx),
  frost: (at) => ipcRenderer.send('chirp:frost', at),
  ready: () => ipcRenderer.send('chirp:ready'),
};
contextBridge.exposeInMainWorld('chirp', api);
