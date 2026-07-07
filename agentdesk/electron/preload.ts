import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('agentdesk', {
  // Agent Control
  runAgent: (prompt: string, sessionId: string) =>
    ipcRenderer.invoke('agent:run', { prompt, sessionId }),

  stopAgent: (sessionId: string) =>
    ipcRenderer.invoke('agent:stop', { sessionId }),

  onAgentStep: (callback: (step: any) => void) => {
    const listener = (_e: any, step: any) => callback(step);
    ipcRenderer.on('agent:step', listener);
    return () => {
      ipcRenderer.removeListener('agent:step', listener);
    };
  },

  // Database Sessions & Steps
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  getSession: (id: string) => ipcRenderer.invoke('sessions:get', { id }),
  deleteSession: (id: string) => ipcRenderer.invoke('sessions:delete', { id }),
  getAgentSteps: (sessionId: string) => ipcRenderer.invoke('sessions:getSteps', { sessionId }),

  // Database Files
  openFile: (filePath: string) =>
    ipcRenderer.invoke('files:open', { filePath }),

  revealFile: (filePath: string) =>
    ipcRenderer.invoke('files:reveal', { filePath }),

  getFilesBySession: (sessionId: string) => 
    ipcRenderer.invoke('files:getBySession', { sessionId }),

  listAllFiles: () => ipcRenderer.invoke('files:listAll'),

  onNewFile: (callback: (file: any) => void) => {
    const listener = (_e: any, file: any) => callback(file);
    ipcRenderer.on('files:new', listener);
    return () => {
      ipcRenderer.removeListener('files:new', listener);
    };
  },

  // Settings & Keys
  setApiKey: (key: string) =>
    ipcRenderer.invoke('settings:setApiKey', { key }),

  getApiKey: () =>
    ipcRenderer.invoke('settings:getApiKey'),

  getOutputDir: () => ipcRenderer.invoke('settings:getOutputDir'),
  setOutputDir: (dir: string) => ipcRenderer.invoke('settings:setOutputDir', { dir }),

  // License Validation
  activateLicense: (licenseKey: string) =>
    ipcRenderer.invoke('license:activate', { licenseKey }),

  getLicenseStatus: () =>
    ipcRenderer.invoke('license:status'),

  startTrial: () =>
    ipcRenderer.invoke('license:startTrial'),
});
