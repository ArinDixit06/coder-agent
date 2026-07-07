import { create } from 'zustand';

export interface AgentStep {
  type: 'thought' | 'tool_call' | 'tool_result' | 'done' | 'error';
  content: string;
  toolName?: string;
  filePath?: string;
  durationMs?: number;
  timestamp: number;
}

export interface SessionRecord {
  id: string;
  prompt: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  created_at: number;
  completed_at?: number;
  step_count: number;
  error_message?: string;
}

export interface GeneratedFileRecord {
  id: string;
  session_id: string;
  file_name: string;
  file_path: string;
  file_type: 'pptx' | 'docx' | 'xlsx' | 'pdf' | 'other';
  size_bytes?: number;
  created_at: number;
}

interface SessionState {
  sessions: SessionRecord[];
  currentSession: SessionRecord | null;
  currentSteps: AgentStep[];
  currentFiles: GeneratedFileRecord[];
  allFiles: GeneratedFileRecord[];
  isRunning: boolean;
  loading: boolean;

  fetchSessions: () => Promise<void>;
  fetchSessionDetails: (sessionId: string) => Promise<void>;
  createAndRunSession: (prompt: string) => Promise<string>;
  stopCurrentSession: () => Promise<void>;
  deleteSessionRecord: (sessionId: string) => Promise<void>;
  fetchAllFiles: () => Promise<void>;
  addStreamedStep: (step: AgentStep) => void;
  addNewGeneratedFile: (file: GeneratedFileRecord) => void;
  runFollowUpSession: (prompt: string, sessionId: string) => Promise<void>;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  sessions: [],
  currentSession: null,
  currentSteps: [],
  currentFiles: [],
  allFiles: [],
  isRunning: false,
  loading: false,

  fetchSessions: async () => {
    set({ loading: true });
    try {
      const list = await window.agentdesk.listSessions();
      set({ sessions: list, loading: false });
    } catch (err) {
      console.error('Failed to fetch sessions', err);
      set({ loading: false });
    }
  },

  fetchSessionDetails: async (sessionId: string) => {
    try {
      const session = await window.agentdesk.getSession(sessionId);
      const steps = await window.agentdesk.getAgentSteps(sessionId);
      const files = await window.agentdesk.getFilesBySession(sessionId);

      // Map steps stored in DB back to frontend interface
      const mappedSteps: AgentStep[] = steps.map((s: any) => ({
        type: s.step_type,
        content: s.content,
        toolName: s.tool_name || undefined,
        durationMs: s.duration_ms || undefined,
        timestamp: s.timestamp
      }));

      set({
        currentSession: session || null,
        currentSteps: mappedSteps,
        currentFiles: files,
        isRunning: session?.status === 'running'
      });
    } catch (err) {
      console.error('Failed to get session details', err);
    }
  },

  createAndRunSession: async (prompt: string) => {
    set({ isRunning: true, currentSteps: [], currentFiles: [] });
    
    // Generate UUID v4
    const sessionId = 'session_' + Math.random().toString(36).substring(2, 15);
    
    const initialSession: SessionRecord = {
      id: sessionId,
      prompt,
      status: 'running',
      created_at: Date.now(),
      step_count: 0
    };

    set({ currentSession: initialSession });

    try {
      // Start session inside Electron main process
      await window.agentdesk.runAgent(prompt, sessionId);
    } catch (err: any) {
      console.error('Error starting agent', err);
      set({ isRunning: false });
    }

    return sessionId;
  },
  runFollowUpSession: async (prompt: string, sessionId: string) => {
    set({ isRunning: true });
    try {
      await window.agentdesk.runAgent(prompt, sessionId);
    } catch (err: any) {
      console.error('Error starting follow-up agent', err);
      set({ isRunning: false });
    }
  },
  stopCurrentSession: async () => {
    const { currentSession } = get();
    if (!currentSession || currentSession.status !== 'running') return;

    try {
      await window.agentdesk.stopAgent(currentSession.id);
      set({ isRunning: false });
      // Refresh details
      await get().fetchSessionDetails(currentSession.id);
    } catch (err) {
      console.error('Failed to stop session', err);
    }
  },

  deleteSessionRecord: async (sessionId: string) => {
    try {
      await window.agentdesk.deleteSession(sessionId);
      const { currentSession } = get();
      if (currentSession && currentSession.id === sessionId) {
        set({ currentSession: null, currentSteps: [], currentFiles: [], isRunning: false });
      }
      await get().fetchSessions();
      await get().fetchAllFiles();
    } catch (err) {
      console.error('Failed to delete session', err);
    }
  },

  fetchAllFiles: async () => {
    try {
      const files = await window.agentdesk.listAllFiles();
      set({ allFiles: files });
    } catch (err) {
      console.error('Failed to fetch files', err);
    }
  },

  addStreamedStep: (step: AgentStep) => {
    const { currentSteps } = get();
    
    // If agent yields done or error, we flag running as false
    let isRunning = get().isRunning;
    if (step.type === 'done' || step.type === 'error') {
      isRunning = false;
      // Refresh sessions log list
      get().fetchSessions();
    }

    set({
      currentSteps: [...currentSteps, step],
      isRunning
    });
  },

  addNewGeneratedFile: (file: GeneratedFileRecord) => {
    const { currentFiles, allFiles } = get();
    set({
      currentFiles: [file, ...currentFiles],
      allFiles: [file, ...allFiles]
    });
  }
}));
