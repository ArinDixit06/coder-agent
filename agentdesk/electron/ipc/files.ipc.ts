import { ipcMain, shell } from 'electron';
import { getGeneratedFiles, listAllGeneratedFiles } from '../db/files.db';

export function registerFilesIpc() {
  // Open generated file with default program
  ipcMain.handle('files:open', async (_event, { filePath }) => {
    try {
      const error = await shell.openPath(filePath);
      if (error) {
        throw new Error(error);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // Reveal file in Explorer
  ipcMain.handle('files:reveal', async (_event, { filePath }) => {
    try {
      shell.showItemInFolder(filePath);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // Get files associated with a session
  ipcMain.handle('files:getBySession', async (_event, { sessionId }) => {
    return getGeneratedFiles(sessionId);
  });

  // List all files historically
  ipcMain.handle('files:listAll', async () => {
    return listAllGeneratedFiles();
  });
}
