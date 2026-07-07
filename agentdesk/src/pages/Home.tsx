import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSessionStore } from '../store/session.store';
import { useSettingsStore } from '../store/settings.store';
import { PromptBar } from '../components/PromptBar';
import { Play, Sparkles, FolderSync, AlertCircle, FileCheck, Circle } from 'lucide-react';

export const Home: React.FC = () => {
  const navigate = useNavigate();
  const { sessions, fetchSessions, createAndRunSession } = useSessionStore();
  const { apiKey } = useSettingsStore();

  useEffect(() => {
    fetchSessions();
  }, []);

  const handlePromptSubmit = async (prompt: string) => {
    if (!apiKey) {
      alert('Please configure your Gemini API Key in Preferences first.');
      navigate('/settings');
      return;
    }
    const sessionId = await createAndRunSession(prompt);
    navigate(`/session/${sessionId}`);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'running':
        return (
          <span className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider text-accent font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-ping" />
            Running
          </span>
        );
      case 'done':
        return (
          <span className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider text-green-400 font-mono">
            <Circle size={6} className="fill-green-400 text-green-400" />
            Done
          </span>
        );
      case 'error':
        return (
          <span className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider text-red-400 font-mono">
            <Circle size={6} className="fill-red-400 text-red-400" />
            Error
          </span>
        );
      case 'cancelled':
        return (
          <span className="flex items-center gap-1 text-[10px] uppercase font-bold tracking-wider text-zinc-500 font-mono">
            <Circle size={6} className="fill-zinc-500 text-zinc-500" />
            Stopped
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-10 py-12 flex flex-col h-full bg-background font-sans select-none">
      {/* API Key Warning Alert if missing */}
      {!apiKey && (
        <div className="mb-8 w-full max-w-3xl mx-auto flex items-center gap-3 p-4 bg-accent/5 border border-accent/20 rounded-xl text-xs text-accent">
          <AlertCircle size={18} className="shrink-0" />
          <div className="flex-1 leading-normal font-mono">
            <strong>Missing API Key:</strong> You need a Gemini API Key to run agent tasks. Please configure it under{' '}
            <span className="underline cursor-pointer font-bold" onClick={() => navigate('/settings')}>
              Preferences
            </span>
            .
          </div>
        </div>
      )}

      {/* Hero Welcome */}
      <div className="text-center my-auto flex flex-col items-center justify-center gap-2 max-w-2xl mx-auto">
        <div className="inline-flex items-center gap-2 px-3 py-1 bg-accent/10 border border-accent/25 rounded-full text-accent font-mono text-[10px] tracking-widest uppercase font-bold mb-4">
          <Sparkles size={11} /> AgentDesk Co-pilot Ready
        </div>
        <h2 className="text-3xl font-extrabold text-textBright tracking-tight">
          What should we build today?
        </h2>
        <p className="text-xs text-textMuted max-w-md mx-auto mb-10 leading-relaxed">
          Describe the assets or documents you need generated — PowerPoint decks, Excel sheets, Word reports, or scripts. Your local agent will write the files end-to-end.
        </p>
      </div>

      {/* Large Input PromptBar */}
      <div className="mb-auto">
        <PromptBar onSubmit={handlePromptSubmit} />
      </div>

      {/* Recent Sessions Table */}
      <div className="w-full max-w-3xl mx-auto mt-12 shrink-0">
        <div className="flex justify-between items-center mb-4 border-b border-borderDark/40 pb-2">
          <h3 className="text-xs font-bold text-textBright uppercase font-mono tracking-widest flex items-center gap-2">
            <FolderSync size={14} className="text-accent" />
            Recent Session Runs
          </h3>
          {sessions.length > 5 && (
            <button
              onClick={() => navigate('/history')}
              className="text-[11px] font-mono text-accent hover:underline cursor-pointer"
            >
              View all ({sessions.length})
            </button>
          )}
        </div>

        {sessions.length === 0 ? (
          <div className="p-8 text-center bg-panel/30 border border-borderDark/40 rounded-xl text-xs text-textMuted font-mono">
            No session history found. Enter a prompt above to start your first session.
          </div>
        ) : (
          <div className="bg-panel border border-borderDark/60 rounded-xl divide-y divide-borderDark/50 overflow-hidden shadow-xl">
            {sessions.slice(0, 5).map((sess) => (
              <div
                key={sess.id}
                onClick={() => navigate(`/session/${sess.id}`)}
                className="flex items-center justify-between p-4 hover:bg-background/40 cursor-pointer transition-colors group"
              >
                <div className="flex flex-col gap-1 min-w-0 flex-1 pr-4">
                  <p className="text-[13px] font-mono text-textMain truncate leading-tight group-hover:text-accent transition-colors select-text">
                    {sess.prompt}
                  </p>
                  <span className="text-[10px] text-textMuted font-mono">
                    Run date: {new Date(sess.created_at).toLocaleString()} • {sess.step_count} steps executed
                  </span>
                </div>
                
                <div className="flex items-center gap-4 shrink-0">
                  {getStatusBadge(sess.status)}
                  <span className="p-1 border border-borderDark/80 rounded bg-background text-textMuted group-hover:text-accent group-hover:border-accent/30 transition-all font-mono text-[10px]">
                    EXP
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
