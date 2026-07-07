import { ipcMain, safeStorage } from 'electron';
import { getSetting, saveSetting, listSessions } from '../db/sessions.db';

export function registerLicenseIpc() {
  // Activate License
  ipcMain.handle('license:activate', async (_event, { licenseKey }) => {
    if (!licenseKey) {
      throw new Error('License key is required.');
    }

    // Developer bypass for testing
    if (licenseKey.trim() === 'AGENTDESK-DEV-TEST') {
      saveSetting('license_key', licenseKey.trim());
      saveSetting('license_status', 'activated');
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

      const data = await response.json() as any;

      if (data.activated && data.license_key) {
        saveSetting('license_key', licenseKey);
        saveSetting('license_status', 'activated');
        return { success: true, status: 'activated', message: 'License key activated successfully!' };
      } else {
        const errorMsg = data.error || (data.license_key && data.license_key.status) || 'Invalid license key.';
        return { success: false, status: 'unactivated', error: errorMsg };
      }
    } catch (err: any) {
      // Offline fallback: if they previously activated, let them pass
      const cachedStatus = getSetting('license_status');
      const cachedKey = getSetting('license_key');
      if (cachedStatus === 'activated' && cachedKey === licenseKey) {
        return { success: true, status: 'activated', message: 'Loaded from local activation cache (offline mode).' };
      }
      return { success: false, status: 'unactivated', error: `Network error: ${err.message}` };
    }
  });

  // Start Trial
  ipcMain.handle('license:startTrial', async () => {
    saveSetting('trial_started', 'true');
    return { success: true };
  });

  // Check License Status (Activated or Trial Session count)
  ipcMain.handle('license:status', async () => {
    const status = getSetting('license_status');
    const key = getSetting('license_key');

    if (status === 'activated' && key) {
      return { status: 'activated', licenseKey: key };
    }

    const trialStarted = getSetting('trial_started');
    if (trialStarted !== 'true') {
      return {
        status: 'unactivated',
        sessionsUsed: 0,
        sessionsLeft: 5,
        trialNotStarted: true
      };
    }

    // Trial calculation: count total sessions in database
    const sessions = listSessions();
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
