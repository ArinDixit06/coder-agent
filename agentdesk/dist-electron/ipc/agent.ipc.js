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
exports.registerAgentIpc = registerAgentIpc;
const electron_1 = require("electron");
const runner_1 = require("../agent/runner");
const sessions_db_1 = require("../db/sessions.db");
const path = __importStar(require("path"));
const electron_2 = require("electron");
function registerAgentIpc(win) {
    // Run Agent
    electron_1.ipcMain.handle('agent:run', async (_event, { prompt, sessionId }) => {
        // 1. Retrieve API key
        let apiKey = '';
        const encryptedKeyHex = (0, sessions_db_1.getSetting)('gemini_api_key_encrypted');
        if (encryptedKeyHex && electron_1.safeStorage.isEncryptionAvailable()) {
            try {
                const buffer = Buffer.from(encryptedKeyHex, 'hex');
                apiKey = electron_1.safeStorage.decryptString(buffer);
            }
            catch (err) {
                console.error('Failed to decrypt API Key', err);
            }
        }
        if (!apiKey) {
            throw new Error('Gemini API Key is not set. Please set it in Settings.');
        }
        // 2. Resolve Output Directory
        let outputDir = (0, sessions_db_1.getSetting)('output_directory');
        if (!outputDir) {
            // Default: Documents/AgentDesk/outputs
            outputDir = path.join(electron_2.app.getPath('documents'), 'AgentDesk', 'outputs');
        }
        // 3. Create or update Session Record in SQLite
        const existingSession = (0, sessions_db_1.getSession)(sessionId);
        if (existingSession) {
            (0, sessions_db_1.updateSessionStatus)(sessionId, 'running');
        }
        else {
            (0, sessions_db_1.createSession)(sessionId, prompt);
        }
        // 4. Run the session asynchronously in background
        (0, runner_1.runAgentSession)(sessionId, prompt, apiKey, outputDir, win);
        return { status: 'running', sessionId };
    });
    // Stop Agent
    electron_1.ipcMain.handle('agent:stop', async (_event, { sessionId }) => {
        const stopped = (0, runner_1.stopAgentSession)(sessionId);
        return { stopped };
    });
    // Sessions CRUD handlers
    electron_1.ipcMain.handle('sessions:list', async () => {
        return (0, sessions_db_1.listSessions)();
    });
    electron_1.ipcMain.handle('sessions:get', async (_event, { id }) => {
        return (0, sessions_db_1.getSession)(id);
    });
    electron_1.ipcMain.handle('sessions:delete', async (_event, { id }) => {
        (0, sessions_db_1.deleteSession)(id);
        return { success: true };
    });
    electron_1.ipcMain.handle('sessions:getSteps', async (_event, { sessionId }) => {
        return (0, sessions_db_1.getAgentSteps)(sessionId);
    });
}
