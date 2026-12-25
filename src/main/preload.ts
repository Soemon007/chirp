import { contextBridge, ipcRenderer } from 'electron';
import type { ChirpApi, UiState } from '../shared/ipc';

const api: ChirpApi = {
  onState: (cb) => { ipcRenderer.on('chirp:state', (_e, s: UiState) => cb(s)); },
  send: (a) => ipcRenderer.send('chirp:action', a),
  setInteractive: (on) => ipcRenderer.send('chirp:interactive', on),
  ready: () => ipcRenderer.send('chirp:ready'),
};
contextBridge.exposeInMainWorld('chirp', api);
