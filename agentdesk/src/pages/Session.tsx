import React, { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useSessionStore } from '../store/session.store';
import { AgentLog } from '../components/AgentLog';
import { FileCard } from '../components/FileCard';
import { PromptBar } from '../components/PromptBar';
import { Sparkles, StopCircle, ArrowLeft, Plus, FolderOpen, ScrollText } from 'lucide-react';

export const Session: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  
  const {
    currentSession,
    currentSteps,
    currentFiles,
    isRunning,
    fetchSessionDetails,
    addStreamedStep,
    addNewGeneratedFile,
    stopCurrentSession,
    runFollowUpSession
  } = useSessionStore();

  useEffect(() => {
    if (id) {
      fetchSessionDetails(id);
    }
  }, [id]);

  const handleFollowUpSubmit = async (prompt: string) => {
    if (!id) return;
    await runFollowUpSession(prompt, id);
  };

  // Hook up streaming listeners
  useEffect(() => {
    if (!id || !isRunning) return;

    // Stream steps from the main process
    const unsubscribeSteps = window.agentdesk.onAgentStep((step) => {
      addStreamedStep(step);
    });

    // Stream files when generated
    const unsubscribeFiles = window.agentdesk.onNewFile((file) => {
      if (file.session_id === id) {
        addNewGeneratedFile(file);
      }
    });

    return () => {
      unsubscribeSteps();
      unsubscribeFiles();
    };
  }, [id, isRunning]);

  if (!currentSession) {
    return (
      <div className="flex-1 flex items-center justify-center bg-background text-textMuted font-mono text-xs">
        Loading session workspace details...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-background font-sans overflow-hidden">
      {/* Session Header */}
      <div className="h-16 px-6 border-b border-borderDark/60 flex items-center justify-between bg-panel/30 shrink-0 select-none">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <button
            onClick={() => navigate('/')}
            className="p-2 border border-borderDark/60 hover:border-accent/40 rounded-lg text-textMuted hover:text-accent bg-background transition-all cursor-pointer shrink-0"
          >
            <ArrowLeft size={14} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] uppercase font-bold font-mono text-accent tracking-wider leading-none">
                Session Active
              </span>
              {isRunning && (
                <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
              )}
            </div>
            <h2 className="text-[13px] font-mono font-medium text-textMain truncate select-all leading-tight pr-4" title={currentSession.prompt}>
              {currentSession.prompt}
            </h2>
          </div>
        </div>

        {/* Action button */}
        <div className="shrink-0">
          {isRunning ? (
            <button
              onClick={stopCurrentSession}
              className="flex items-center gap-2 px-4 py-2 border border-accent/40 hover:bg-accent/5 text-accent text-xs font-mono font-bold rounded-lg transition-all cursor-pointer shadow-lg shadow-accent/5"
            >
              <StopCircle size={14} />
              CANCEL SESSION
            </button>
          ) : (
            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 px-4 py-2 bg-accent hover:bg-accent/90 text-white text-xs font-mono font-bold rounded-lg transition-all cursor-pointer shadow-lg shadow-accent/15"
            >
              <Plus size={14} />
              NEW SESSION
            </button>
          )}
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Area - Live Streaming Logs & Follow-up Input */}
        <div className="flex-1 p-6 flex flex-col gap-4 min-h-0 min-w-0 overflow-hidden">
          <AgentLog steps={currentSteps} isRunning={isRunning} />
          
          {!isRunning && (
            <div className="shrink-0 pt-2 border-t border-borderDark/40">
              <PromptBar onSubmit={handleFollowUpSubmit} disabled={isRunning} />
            </div>
          )}
        </div>

        {/* Right Area - Outputs Sidebar */}
        <div className="w-[300px] border-l border-borderDark/60 bg-panel/20 p-6 flex flex-col gap-4 select-none shrink-0 min-h-0 overflow-y-auto">
          <div>
            <h3 className="text-xs font-bold text-textBright uppercase font-mono tracking-widest flex items-center gap-2 border-b border-borderDark/40 pb-2 mb-3">
              <FolderOpen size={14} className="text-accent" />
              Generated Outputs
            </h3>
            <p className="text-[10px] text-textMuted leading-relaxed font-mono">
              Files created by the agent during this session.
            </p>
          </div>

          {currentFiles.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 border border-dashed border-borderDark/80 rounded-2xl text-center text-textMuted/40 font-mono text-xs">
              <ScrollText size={32} className="mb-2 opacity-50" />
              <span>No files generated yet.</span>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto flex flex-col gap-2.5">
              {currentFiles.map((file) => (
                <FileCard key={file.id} file={file} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
