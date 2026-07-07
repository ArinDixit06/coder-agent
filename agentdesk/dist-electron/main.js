"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const path = __importStar(require("path"));
const sessions_db_1 = require("./db/sessions.db");
const agent_ipc_1 = require("./ipc/agent.ipc");
const files_ipc_1 = require("./ipc/files.ipc");
const settings_ipc_1 = require("./ipc/settings.ipc");
const license_ipc_1 = require("./ipc/license.ipc");
const updater_1 = require("./updater");
let mainWindow = null;
function createWindow() {
    mainWindow = new electron_1.BrowserWindow({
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
    if (electron_1.app.isPackaged || process.env.NODE_ENV === 'production') {
        mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    }
    else {
        mainWindow.loadURL('http://localhost:5173');
        // Open devtools in development
        mainWindow.webContents.openDevTools();
    }
    // Initialize Auto Updater
    (0, updater_1.initUpdater)(mainWindow);
    mainWindow.on('closed', () => {
        mainWindow = null;
    });
}
// Ensure single instance lock
const additionalData = { myKey: 'agentdesk' };
const gotTheLock = electron_1.app.requestSingleInstanceLock(additionalData);
if (!gotTheLock) {
    electron_1.app.quit();
}
else {
    electron_1.app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized())
                mainWindow.restore();
            mainWindow.focus();
        }
    });
    electron_1.app.on('ready', () => {
        // 1. Initialize SQLite Database
        (0, sessions_db_1.initDb)();
        // 2. Create UI window
        createWindow();
        // 3. Register IPC Communication handlers
        if (mainWindow) {
            (0, agent_ipc_1.registerAgentIpc)(mainWindow);
            (0, files_ipc_1.registerFilesIpc)();
            (0, settings_ipc_1.registerSettingsIpc)(mainWindow);
            (0, license_ipc_1.registerLicenseIpc)();
        }
    });
}
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        electron_1.app.quit();
    }
});
electron_1.app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});
