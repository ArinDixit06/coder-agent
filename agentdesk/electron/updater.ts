import { autoUpdater } from 'electron-updater';
import { dialog, BrowserWindow } from 'electron';

export function initUpdater(win: BrowserWindow) {
  // In development mode, autoUpdater might throw errors because there are no app update headers.
  // We wrap it in a try-catch and run it safely.
  try {
    autoUpdater.checkForUpdatesAndNotify();

    autoUpdater.on('update-available', () => {
      win.webContents.send('update:available');
    });

    autoUpdater.on('update-downloaded', () => {
      dialog.showMessageBox(win, {
        type: 'info',
        title: 'Update Available',
        message: 'A new version of AgentDesk has been downloaded. Would you like to restart the application to apply the update now?',
        buttons: ['Restart Now', 'Later'],
        defaultId: 0
      }).then((result) => {
        if (result.response === 0) {
          autoUpdater.quitAndInstall();
        }
      });
    });
    
    autoUpdater.on('error', (err) => {
      console.warn('Auto updater error ignored: ', err.message);
    });
  } catch (err: any) {
    console.error('Failed to initialize auto updater', err);
  }
}
