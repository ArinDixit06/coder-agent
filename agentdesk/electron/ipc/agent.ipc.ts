import { ipcMain, BrowserWindow, safeStorage } from 'electron';
import { runAgentSession, stopAgentSession } from '../agent/runner';
import { getSetting, createSession, listSessions, getSession, deleteSession, getAgentSteps, updateSessionStatus } from '../db/sessions.db';
import * as path from 'path';
import { app } from 'electron';

export function registerAgentIpc(win: BrowserWindow) {
  // Run Agent
  ipcMain.handle('agent:run', async (_event, { prompt, sessionId }) => {
    // 1. Retrieve API key
    let apiKey = '';
    const encryptedKeyHex = getSetting('gemini_api_key_encrypted');
    if (encryptedKeyHex && safeStorage.isEncryptionAvailable()) {
      try {
        const buffer = Buffer.from(encryptedKeyHex, 'hex');
        apiKey = safeStorage.decryptString(buffer);
      } catch (err) {
        console.error('Failed to decrypt API Key', err);
      }
    }

    if (!apiKey) {
      throw new Error('Gemini API Key is not set. Please set it in Settings.');
    }

    // 2. Resolve Output Directory
    let outputDir = getSetting('output_directory');
    if (!outputDir) {
      // Default: Documents/AgentDesk/outputs
      outputDir = path.join(app.getPath('documents'), 'AgentDesk', 'outputs');
    }

    // 3. Create or update Session Record in SQLite
    const existingSession = getSession(sessionId);
    if (existingSession) {
      updateSessionStatus(sessionId, 'running');
    } else {
      createSession(sessionId, prompt);
    }

    // 4. Run the session asynchronously in background
    runAgentSession(sessionId, prompt, apiKey, outputDir, win);

    return { status: 'running', sessionId };
  });

  // Stop Agent
  ipcMain.handle('agent:stop', async (_event, { sessionId }) => {
    const stopped = stopAgentSession(sessionId);
    return { stopped };
  });

  // Sessions CRUD handlers
  ipcMain.handle('sessions:list', async () => {
    return listSessions();
  });

  ipcMain.handle('sessions:get', async (_event, { id }) => {
    return getSession(id);
  });

  ipcMain.handle('sessions:delete', async (_event, { id }) => {
    deleteSession(id);
    return { success: true };
  });

  ipcMain.handle('sessions:getSteps', async (_event, { sessionId }) => {
    return getAgentSteps(sessionId);
  });
}
