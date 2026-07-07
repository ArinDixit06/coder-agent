import { create } from 'zustand';

// Extend window interface for Typescript compilation
declare global {
  interface Window {
    agentdesk: {
      runAgent: (prompt: string, sessionId: string) => Promise<any>;
      stopAgent: (sessionId: string) => Promise<any>;
      onAgentStep: (callback: (step: any) => void) => () => void;
      listSessions: () => Promise<any[]>;
      getSession: (id: string) => Promise<any>;
      deleteSession: (id: string) => Promise<any>;
      getAgentSteps: (sessionId: string) => Promise<any[]>;
      openFile: (filePath: string) => Promise<any>;
      revealFile: (filePath: string) => Promise<any>;
      getFilesBySession: (sessionId: string) => Promise<any[]>;
      listAllFiles: () => Promise<any[]>;
      onNewFile: (callback: (file: any) => void) => () => void;
      setApiKey: (key: string) => Promise<any>;
      getApiKey: () => Promise<string>;
      getOutputDir: () => Promise<string>;
      setOutputDir: (dir?: string) => Promise<any>;
      activateLicense: (licenseKey: string) => Promise<any>;
      getLicenseStatus: () => Promise<any>;
      startTrial: () => Promise<any>;
    };
  }
}

interface SettingsState {
  apiKey: string;
  outputDir: string;
  licenseStatus: 'activated' | 'trial' | 'unactivated';
  licenseKey: string;
  sessionsUsed: number;
  sessionsLeft: number;
  loading: boolean;
  
  loadSettings: () => Promise<void>;
  setApiKey: (key: string) => Promise<void>;
  setOutputDir: (dir?: string) => Promise<void>;
  activateLicense: (key: string) => Promise<{ success: boolean; error?: string }>;
  startTrial: () => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  apiKey: '',
  outputDir: '',
  licenseStatus: 'unactivated',
  licenseKey: '',
  sessionsUsed: 0,
  sessionsLeft: 0,
  loading: true,

  loadSettings: async () => {
    set({ loading: true });
    try {
      const apiKey = await window.agentdesk.getApiKey();
      const outputDir = await window.agentdesk.getOutputDir();
      const license = await window.agentdesk.getLicenseStatus();

      set({
        apiKey,
        outputDir,
        licenseStatus: license.status,
        licenseKey: license.licenseKey || '',
        sessionsUsed: license.sessionsUsed || 0,
        sessionsLeft: license.sessionsLeft || 0,
        loading: false,
      });
    } catch (err) {
      console.error('Failed to load settings', err);
      set({ loading: false });
    }
  },

  setApiKey: async (key: string) => {
    await window.agentdesk.setApiKey(key);
    set({ apiKey: key });
  },

  setOutputDir: async (dir?: string) => {
    const result = await window.agentdesk.setOutputDir(dir);
    if (result && result.dir) {
      set({ outputDir: result.dir });
    }
  },

  activateLicense: async (key: string) => {
    try {
      const result = await window.agentdesk.activateLicense(key);
      if (result.success) {
        set({
          licenseStatus: 'activated',
          licenseKey: key,
        });
        return { success: true };
      } else {
        return { success: false, error: result.error || 'Failed to activate license.' };
      }
    } catch (err: any) {
      return { success: false, error: err.message || 'Verification request failed.' };
    }
  },

  startTrial: async () => {
    await window.agentdesk.startTrial();
    await get().loadSettings(); // Reload settings so the trial status propagates
  },
}));
