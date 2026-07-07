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
exports.registerSettingsIpc = registerSettingsIpc;
const electron_1 = require("electron");
const sessions_db_1 = require("../db/sessions.db");
const path = __importStar(require("path"));
function registerSettingsIpc(win) {
    // Set Gemini API Key (Encrypted)
    electron_1.ipcMain.handle('settings:setApiKey', async (_event, { key }) => {
        if (!key) {
            (0, sessions_db_1.saveSetting)('gemini_api_key_encrypted', '');
            return { success: true };
        }
        if (electron_1.safeStorage.isEncryptionAvailable()) {
            const encrypted = electron_1.safeStorage.encryptString(key);
            (0, sessions_db_1.saveSetting)('gemini_api_key_encrypted', encrypted.toString('hex'));
            return { success: true };
        }
        else {
            throw new Error('Encryption is not available on this system.');
        }
    });
    // Get Gemini API Key (Masked/Decrypted)
    electron_1.ipcMain.handle('settings:getApiKey', async () => {
        const encryptedKeyHex = (0, sessions_db_1.getSetting)('gemini_api_key_encrypted');
        if (!encryptedKeyHex)
            return '';
        if (electron_1.safeStorage.isEncryptionAvailable()) {
            try {
                const buffer = Buffer.from(encryptedKeyHex, 'hex');
                const key = electron_1.safeStorage.decryptString(buffer);
                // Return a masked version for safety, or full key for editing
                // Here we return full key so the user can see/edit it, or we can return masked.
                // Let's return full key so they can read/edit, but in UI we can mask it.
                return key;
            }
            catch (err) {
                console.error('Failed to decrypt API key', err);
                return '';
            }
        }
        return '';
    });
    // Get Output Directory Path
    electron_1.ipcMain.handle('settings:getOutputDir', async () => {
        let dir = (0, sessions_db_1.getSetting)('output_directory');
        if (!dir) {
            dir = path.join(electron_1.app.getPath('documents'), 'AgentDesk', 'outputs');
        }
        return dir;
    });
    // Pick Output Directory (Native Folder Dialog)
    electron_1.ipcMain.handle('settings:setOutputDir', async (_event, { dir }) => {
        if (dir) {
            (0, sessions_db_1.saveSetting)('output_directory', dir);
            return { dir };
        }
        const result = await electron_1.dialog.showOpenDialog(win, {
            properties: ['openDirectory', 'createDirectory']
        });
        if (!result.canceled && result.filePaths.length > 0) {
            const selectedDir = result.filePaths[0];
            (0, sessions_db_1.saveSetting)('output_directory', selectedDir);
            return { dir: selectedDir };
        }
        // If cancelled, return current setting
        let currentDir = (0, sessions_db_1.getSetting)('output_directory');
        if (!currentDir) {
            currentDir = path.join(electron_1.app.getPath('documents'), 'AgentDesk', 'outputs');
        }
        return { dir: currentDir };
    });
}
