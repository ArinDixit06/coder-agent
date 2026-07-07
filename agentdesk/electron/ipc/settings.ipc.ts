import { ipcMain, safeStorage, dialog, app, BrowserWindow } from 'electron';
import { getSetting, saveSetting } from '../db/sessions.db';
import * as path from 'path';

export function registerSettingsIpc(win: BrowserWindow) {
  // Set Gemini API Key (Encrypted)
  ipcMain.handle('settings:setApiKey', async (_event, { key }) => {
    if (!key) {
      saveSetting('gemini_api_key_encrypted', '');
      return { success: true };
    }

    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(key);
      saveSetting('gemini_api_key_encrypted', encrypted.toString('hex'));
      return { success: true };
    } else {
      throw new Error('Encryption is not available on this system.');
    }
  });

  // Get Gemini API Key (Masked/Decrypted)
  ipcMain.handle('settings:getApiKey', async () => {
    const encryptedKeyHex = getSetting('gemini_api_key_encrypted');
    if (!encryptedKeyHex) return '';

    if (safeStorage.isEncryptionAvailable()) {
      try {
        const buffer = Buffer.from(encryptedKeyHex, 'hex');
        const key = safeStorage.decryptString(buffer);
        // Return a masked version for safety, or full key for editing
        // Here we return full key so the user can see/edit it, or we can return masked.
        // Let's return full key so they can read/edit, but in UI we can mask it.
        return key;
      } catch (err) {
        console.error('Failed to decrypt API key', err);
        return '';
      }
    }
    return '';
  });

  // Get Output Directory Path
  ipcMain.handle('settings:getOutputDir', async () => {
    let dir = getSetting('output_directory');
    if (!dir) {
      dir = path.join(app.getPath('documents'), 'AgentDesk', 'outputs');
    }
    return dir;
  });

  // Pick Output Directory (Native Folder Dialog)
  ipcMain.handle('settings:setOutputDir', async (_event, { dir }) => {
    if (dir) {
      saveSetting('output_directory', dir);
      return { dir };
    }

    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory']
    });

    if (!result.canceled && result.filePaths.length > 0) {
      const selectedDir = result.filePaths[0];
      saveSetting('output_directory', selectedDir);
      return { dir: selectedDir };
    }

    // If cancelled, return current setting
    let currentDir = getSetting('output_directory');
    if (!currentDir) {
      currentDir = path.join(app.getPath('documents'), 'AgentDesk', 'outputs');
    }
    return { dir: currentDir };
  });
}
