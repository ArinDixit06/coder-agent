"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initUpdater = initUpdater;
const electron_updater_1 = require("electron-updater");
const electron_1 = require("electron");
function initUpdater(win) {
    // In development mode, autoUpdater might throw errors because there are no app update headers.
    // We wrap it in a try-catch and run it safely.
    try {
        electron_updater_1.autoUpdater.checkForUpdatesAndNotify();
        electron_updater_1.autoUpdater.on('update-available', () => {
            win.webContents.send('update:available');
        });
        electron_updater_1.autoUpdater.on('update-downloaded', () => {
            electron_1.dialog.showMessageBox(win, {
                type: 'info',
                title: 'Update Available',
                message: 'A new version of AgentDesk has been downloaded. Would you like to restart the application to apply the update now?',
                buttons: ['Restart Now', 'Later'],
                defaultId: 0
            }).then((result) => {
                if (result.response === 0) {
                    electron_updater_1.autoUpdater.quitAndInstall();
                }
            });
        });
        electron_updater_1.autoUpdater.on('error', (err) => {
            console.warn('Auto updater error ignored: ', err.message);
        });
    }
    catch (err) {
        console.error('Failed to initialize auto updater', err);
    }
}
