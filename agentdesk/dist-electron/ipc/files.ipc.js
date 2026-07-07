"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerFilesIpc = registerFilesIpc;
const electron_1 = require("electron");
const files_db_1 = require("../db/files.db");
function registerFilesIpc() {
    // Open generated file with default program
    electron_1.ipcMain.handle('files:open', async (_event, { filePath }) => {
        try {
            const error = await electron_1.shell.openPath(filePath);
            if (error) {
                throw new Error(error);
            }
            return { success: true };
        }
        catch (err) {
            return { success: false, error: err.message };
        }
    });
    // Reveal file in Explorer
    electron_1.ipcMain.handle('files:reveal', async (_event, { filePath }) => {
        try {
            electron_1.shell.showItemInFolder(filePath);
            return { success: true };
        }
        catch (err) {
            return { success: false, error: err.message };
        }
    });
    // Get files associated with a session
    electron_1.ipcMain.handle('files:getBySession', async (_event, { sessionId }) => {
        return (0, files_db_1.getGeneratedFiles)(sessionId);
    });
    // List all files historically
    electron_1.ipcMain.handle('files:listAll', async () => {
        return (0, files_db_1.listAllGeneratedFiles)();
    });
}
