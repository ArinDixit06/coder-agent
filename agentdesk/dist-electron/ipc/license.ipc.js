"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerLicenseIpc = registerLicenseIpc;
const electron_1 = require("electron");
const sessions_db_1 = require("../db/sessions.db");
function registerLicenseIpc() {
    // Activate License
    electron_1.ipcMain.handle('license:activate', async (_event, { licenseKey }) => {
        if (!licenseKey) {
            throw new Error('License key is required.');
        }
        // Developer bypass for testing
        if (licenseKey.trim() === 'AGENTDESK-DEV-TEST') {
            (0, sessions_db_1.saveSetting)('license_key', licenseKey.trim());
            (0, sessions_db_1.saveSetting)('license_status', 'activated');
            return { success: true, status: 'activated', message: 'Developer mode activated successfully!' };
        }
        try {
            // Call Lemon Squeezy API to validate/activate license key
            const response = await fetch('https://api.lemonsqueezy.com/v1/licenses/activate', {
                method: 'POST',
                headers: {
                    'Accept': 'application/json',
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: new URLSearchParams({
                    license_key: licenseKey,
                    instance_name: 'AgentDesk'
                })
            });
            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`Lemon Squeezy API returned status ${response.status}: ${errText}`);
            }
            const data = await response.json();
            if (data.activated && data.license_key) {
                (0, sessions_db_1.saveSetting)('license_key', licenseKey);
                (0, sessions_db_1.saveSetting)('license_status', 'activated');
                return { success: true, status: 'activated', message: 'License key activated successfully!' };
            }
            else {
                const errorMsg = data.error || (data.license_key && data.license_key.status) || 'Invalid license key.';
                return { success: false, status: 'unactivated', error: errorMsg };
            }
        }
        catch (err) {
            // Offline fallback: if they previously activated, let them pass
            const cachedStatus = (0, sessions_db_1.getSetting)('license_status');
            const cachedKey = (0, sessions_db_1.getSetting)('license_key');
            if (cachedStatus === 'activated' && cachedKey === licenseKey) {
                return { success: true, status: 'activated', message: 'Loaded from local activation cache (offline mode).' };
            }
            return { success: false, status: 'unactivated', error: `Network error: ${err.message}` };
        }
    });
    // Start Trial
    electron_1.ipcMain.handle('license:startTrial', async () => {
        (0, sessions_db_1.saveSetting)('trial_started', 'true');
        return { success: true };
    });
    // Check License Status (Activated or Trial Session count)
    electron_1.ipcMain.handle('license:status', async () => {
        const status = (0, sessions_db_1.getSetting)('license_status');
        const key = (0, sessions_db_1.getSetting)('license_key');
        if (status === 'activated' && key) {
            return { status: 'activated', licenseKey: key };
        }
        const trialStarted = (0, sessions_db_1.getSetting)('trial_started');
        if (trialStarted !== 'true') {
            return {
                status: 'unactivated',
                sessionsUsed: 0,
                sessionsLeft: 5,
                trialNotStarted: true
            };
        }
        // Trial calculation: count total sessions in database
        const sessions = (0, sessions_db_1.listSessions)();
        const sessionCount = sessions.length;
        const maxTrialSessions = 5;
        if (sessionCount < maxTrialSessions) {
            return {
                status: 'trial',
                sessionsUsed: sessionCount,
                sessionsLeft: maxTrialSessions - sessionCount
            };
        }
        return {
            status: 'unactivated',
            sessionsUsed: sessionCount,
            sessionsLeft: 0
        };
    });
}
