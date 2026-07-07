"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('agentdesk', {
    // Agent Control
    runAgent: (prompt, sessionId) => electron_1.ipcRenderer.invoke('agent:run', { prompt, sessionId }),
    stopAgent: (sessionId) => electron_1.ipcRenderer.invoke('agent:stop', { sessionId }),
    onAgentStep: (callback) => {
        const listener = (_e, step) => callback(step);
        electron_1.ipcRenderer.on('agent:step', listener);
        return () => {
            electron_1.ipcRenderer.removeListener('agent:step', listener);
        };
    },
    // Database Sessions & Steps
    listSessions: () => electron_1.ipcRenderer.invoke('sessions:list'),
    getSession: (id) => electron_1.ipcRenderer.invoke('sessions:get', { id }),
    deleteSession: (id) => electron_1.ipcRenderer.invoke('sessions:delete', { id }),
    getAgentSteps: (sessionId) => electron_1.ipcRenderer.invoke('sessions:getSteps', { sessionId }),
    // Database Files
    openFile: (filePath) => electron_1.ipcRenderer.invoke('files:open', { filePath }),
    revealFile: (filePath) => electron_1.ipcRenderer.invoke('files:reveal', { filePath }),
    getFilesBySession: (sessionId) => electron_1.ipcRenderer.invoke('files:getBySession', { sessionId }),
    listAllFiles: () => electron_1.ipcRenderer.invoke('files:listAll'),
    onNewFile: (callback) => {
        const listener = (_e, file) => callback(file);
        electron_1.ipcRenderer.on('files:new', listener);
        return () => {
            electron_1.ipcRenderer.removeListener('files:new', listener);
        };
    },
    // Settings & Keys
    setApiKey: (key) => electron_1.ipcRenderer.invoke('settings:setApiKey', { key }),
    getApiKey: () => electron_1.ipcRenderer.invoke('settings:getApiKey'),
    getOutputDir: () => electron_1.ipcRenderer.invoke('settings:getOutputDir'),
    setOutputDir: (dir) => electron_1.ipcRenderer.invoke('settings:setOutputDir', { dir }),
    // License Validation
    activateLicense: (licenseKey) => electron_1.ipcRenderer.invoke('license:activate', { licenseKey }),
    getLicenseStatus: () => electron_1.ipcRenderer.invoke('license:status'),
    startTrial: () => electron_1.ipcRenderer.invoke('license:startTrial'),
});
