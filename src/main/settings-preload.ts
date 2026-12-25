import { contextBridge, ipcRenderer } from 'electron';
import type { SettingsApi, SettingsView } from '../shared/settings-ipc';

const api: SettingsApi = {
  onView: (cb) => { ipcRenderer.on('settings:view', (_e, v: SettingsView) => cb(v)); ipcRenderer.send('settings:action', { type: 'ready' }); },
  send: (a) => ipcRenderer.send('settings:action', a),
};
contextBridge.exposeInMainWorld('settings', api);
