import { contextBridge, ipcRenderer } from 'electron';
import type { SettingsApi, SettingsView } from '../shared/settings-ipc';

const api: SettingsApi = {
  onView: (cb) => {
    ipcRenderer.on('settings:view', (_e, v: SettingsView) => cb(v));
    // The window waits for this before it shows itself.
    ipcRenderer.once('settings:view', () => ipcRenderer.send('settings:action', { type: 'filled' }));
    ipcRenderer.send('settings:action', { type: 'ready' });
  },
  send: (a) => ipcRenderer.send('settings:action', a),
};
contextBridge.exposeInMainWorld('settings', api);
