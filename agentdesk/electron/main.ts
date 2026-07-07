import { app, BrowserWindow } from 'electron';
import * as path from 'path';
import { initDb } from './db/sessions.db';
import { registerAgentIpc } from './ipc/agent.ipc';
import { registerFilesIpc } from './ipc/files.ipc';
import { registerSettingsIpc } from './ipc/settings.ipc';
import { registerLicenseIpc } from './ipc/license.ipc';
import { initUpdater } from './updater';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'AgentDesk',
    backgroundColor: '#0d1117',
    frame: true, // Standard windows controls
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Enable menu bar removal for a clean minimalist look
  mainWindow.removeMenu();

  // Determine development vs production loading
  if (app.isPackaged || process.env.NODE_ENV === 'production') {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  } else {
    mainWindow.loadURL('http://localhost:5173');
    // Open devtools in development
    mainWindow.webContents.openDevTools();
  }

  // Initialize Auto Updater
  initUpdater(mainWindow);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Ensure single instance lock
const additionalData = { myKey: 'agentdesk' };
const gotTheLock = app.requestSingleInstanceLock(additionalData);

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('ready', () => {
    // 1. Initialize SQLite Database
    initDb();

    // 2. Create UI window
    createWindow();

    // 3. Register IPC Communication handlers
    if (mainWindow) {
      registerAgentIpc(mainWindow);
      registerFilesIpc();
      registerSettingsIpc(mainWindow);
      registerLicenseIpc();
    }
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});
