import React, { useEffect, useState } from 'react';
import { useSessionStore, SessionRecord, AgentStep, GeneratedFileRecord } from '../store/session.store';
import { FileCard } from '../components/FileCard';
import { AgentLog } from '../components/AgentLog';
import { Search, ChevronDown, ChevronUp, Calendar, Hash, Trash2, FolderOpen, RefreshCcw } from 'lucide-react';

export const History: React.FC = () => {
  const { sessions, fetchSessions, deleteSessionRecord } = useSessionStore();
  const [search, setSearch] = useState('');
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  
  // Expanded states cached locally
  const [expandedSteps, setExpandedSteps] = useState<AgentStep[]>([]);
  const [expandedFiles, setExpandedFiles] = useState<GeneratedFileRecord[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);

  useEffect(() => {
    fetchSessions();
  }, []);

  const handleExpand = async (sessId: string) => {
    if (expandedSessionId === sessId) {
      setExpandedSessionId(null);
      return;
    }

    setExpandedSessionId(sessId);
    setLoadingDetails(true);
    setExpandedSteps([]);
    setExpandedFiles([]);

    try {
      const steps = await window.agentdesk.getAgentSteps(sessId);
      const files = await window.agentdesk.getFilesBySession(sessId);

      const mappedSteps: AgentStep[] = steps.map((s: any) => ({
        type: s.step_type,
        content: s.content,
        toolName: s.tool_name || undefined,
        durationMs: s.duration_ms || undefined,
        timestamp: s.timestamp
      }));

      setExpandedSteps(mappedSteps);
      setExpandedFiles(files);
    } catch (err) {
      console.error('Failed to load details for history session', err);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to delete this session? This will remove all logs from database.')) {
      await deleteSessionRecord(id);
      if (expandedSessionId === id) {
        setExpandedSessionId(null);
      }
    }
  };

  // Filter list by prompt text
  const filteredSessions = sessions.filter((s) =>
    s.prompt.toLowerCase().includes(search.toLowerCase())
  );

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'running':
        return <span className="px-2 py-0.5 bg-accent/10 border border-accent/25 text-accent text-[10px] uppercase font-bold tracking-wider font-mono rounded">Active</span>;
      case 'done':
        return <span className="px-2 py-0.5 bg-green-500/10 border border-green-500/20 text-green-400 text-[10px] uppercase font-bold tracking-wider font-mono rounded">Done</span>;
      case 'error':
        return <span className="px-2 py-0.5 bg-red-500/10 border border-red-500/20 text-red-400 text-[10px] uppercase font-bold tracking-wider font-mono rounded">Error</span>;
      default:
        return <span className="px-2 py-0.5 bg-zinc-500/10 border border-zinc-500/20 text-zinc-400 text-[10px] uppercase font-bold tracking-wider font-mono rounded">Stopped</span>;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-10 py-12 flex flex-col h-full bg-background font-sans select-none">
      {/* Page Header */}
      <div className="flex justify-between items-center mb-8 border-b border-borderDark/40 pb-4 shrink-0">
        <div>
          <h2 className="text-xl font-bold text-textBright font-mono uppercase tracking-widest">
            Session History
          </h2>
          <p className="text-xs text-textMuted leading-relaxed font-mono">
            Browse and review files generated from past workspace runs.
          </p>
        </div>
        <button
          onClick={() => fetchSessions()}
          className="p-2 border border-borderDark/60 hover:border-accent/40 rounded-lg text-textMuted hover:text-accent bg-panel/30 transition-all cursor-pointer"
          title="Refresh List"
        >
          <RefreshCcw size={14} />
        </button>
      </div>

      {/* Search Input Bar */}
      <div className="relative w-full max-w-md mb-6 shrink-0">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-textMuted" size={16} />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search past prompts..."
          className="w-full pl-10 pr-4 py-2.5 bg-panel border border-borderDark/80 rounded-xl text-xs font-mono text-textMain placeholder-textMuted/45 focus:border-accent focus:outline-none transition-colors"
        />
      </div>

      {/* List Container */}
      <div className="flex-1 overflow-y-auto min-h-0 flex flex-col gap-3">
        {filteredSessions.length === 0 ? (
          <div className="p-12 text-center bg-panel/20 border border-borderDark/40 rounded-xl text-xs text-textMuted font-mono">
            {search ? 'No search results match your query.' : 'No historical sessions found.'}
          </div>
        ) : (
          filteredSessions.map((sess) => {
            const isExpanded = expandedSessionId === sess.id;
            return (
              <div
                key={sess.id}
                className={`bg-panel border rounded-xl overflow-hidden shadow-md transition-colors ${
                  isExpanded ? 'border-accent/30' : 'border-borderDark/60 hover:border-borderDark'
                }`}
              >
                {/* Session Summary Row */}
                <div
                  onClick={() => handleExpand(sess.id)}
                  className="flex items-center justify-between p-4 cursor-pointer hover:bg-background/25 transition-colors"
                >
                  <div className="flex items-center gap-4 min-w-0 flex-1 pr-6">
                    <span className="p-1 bg-background border border-borderDark/60 rounded text-[11px] text-textMuted font-mono uppercase">
                      EXP
                    </span>
                    <div className="min-w-0">
                      <h4 className="text-[13px] font-mono font-medium text-textMain truncate leading-tight select-text" title={sess.prompt}>
                        {sess.prompt}
                      </h4>
                      <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-[10px] text-textMuted font-mono mt-1 select-none">
                        <span className="flex items-center gap-1">
                          <Calendar size={11} /> {new Date(sess.created_at).toLocaleDateString()}
                        </span>
                        <span className="flex items-center gap-1">
                          <Hash size={11} /> {sess.step_count} steps
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 select-none">
                    {getStatusBadge(sess.status)}
                    <button
                      onClick={(e) => handleDelete(e, sess.id)}
                      className="p-1.5 border border-borderDark/80 hover:border-red-400/40 rounded bg-background text-textMuted hover:text-red-400 transition-all cursor-pointer"
                      title="Delete Session"
                    >
                      <Trash2 size={13} />
                    </button>
                    {isExpanded ? <ChevronUp size={14} className="text-textMuted" /> : <ChevronDown size={14} className="text-textMuted" />}
                  </div>
                </div>

                {/* Expanded Details Pane */}
                {isExpanded && (
                  <div className="border-t border-borderDark/50 bg-background/20 p-5 flex flex-col gap-6">
                    {loadingDetails ? (
                      <div className="py-8 text-center font-mono text-[11px] text-textMuted animate-pulse">
                        Loading steps logs and generated files...
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Expand: Left Term Logs */}
                        <div className="lg:col-span-2 flex flex-col min-h-[300px]">
                          <h5 className="text-[10px] uppercase font-bold font-mono text-textMuted tracking-wider mb-2.5">
                            Terminal Step Logs
                          </h5>
                          <AgentLog steps={expandedSteps} isRunning={false} />
                        </div>

                        {/* Expand: Right Outputs list */}
                        <div className="flex flex-col">
                          <h5 className="text-[10px] uppercase font-bold font-mono text-textMuted tracking-wider mb-2.5 flex items-center gap-1.5 border-b border-borderDark/45 pb-1">
                            <FolderOpen size={11} className="text-accent" />
                            Session Output Files
                          </h5>
                          
                          {expandedFiles.length === 0 ? (
                            <div className="p-8 text-center border border-dashed border-borderDark/80 rounded-xl font-mono text-[10px] text-textMuted/45 italic">
                              No files were generated in this run.
                            </div>
                          ) : (
                            <div className="flex flex-col gap-2 overflow-y-auto max-h-[340px]">
                              {expandedFiles.map((file) => (
                                <FileCard key={file.id} file={file} />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
