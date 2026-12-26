import { contextBridge, ipcRenderer } from 'electron';
import type { StudioApi, StudioJob } from '../shared/studio';

const api: StudioApi = {
  onJob: (cb) => { ipcRenderer.on('studio:job', (_e, job: StudioJob) => cb(job)); },
  tell: (news) => ipcRenderer.send('studio:news', news),
};
contextBridge.exposeInMainWorld('studio', api);
