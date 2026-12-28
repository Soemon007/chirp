import { contextBridge, ipcRenderer } from 'electron';
import type { DeskApi, DeskState } from '../video/desk-ipc';

const api: DeskApi = {
  send: (action) => ipcRenderer.invoke('video:action', action),
  subscribe: (callback) => { ipcRenderer.on('video:state', (_event, state: DeskState) => callback(state)); },
};
contextBridge.exposeInMainWorld('videoDesk', api);
