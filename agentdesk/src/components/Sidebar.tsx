import React, { useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useSessionStore } from '../store/session.store';
import { useSettingsStore } from '../store/settings.store';
import { Terminal, Settings, History, Plus, Circle, Trash2, KeyRound } from 'lucide-react';

export const Sidebar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessions, fetchSessions, deleteSessionRecord, currentSession } = useSessionStore();
  const { apiKey, loadSettings } = useSettingsStore();

  useEffect(() => {
    fetchSessions();
    loadSettings();
  }, []);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'running':
        return 'text-accent fill-accent animate-pulse';
      case 'done':
        return 'text-green-500 fill-green-500';
      case 'error':
        return 'text-red-500 fill-red-500';
      default:
        return 'text-zinc-500 fill-zinc-500';
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    e.preventDefault();
    if (confirm('Are you sure you want to delete this session?')) {
      await deleteSessionRecord(id);
      // If we are currently viewing the deleted session, go back home
      if (location.pathname === `/session/${id}`) {
        navigate('/');
      }
    }
  };

  return (
    <aside className="w-[260px] bg-panel border-r border-borderDark flex flex-col h-full font-sans select-none shrink-0">
      {/* Brand Header */}
      <div className="h-16 border-b border-borderDark/60 flex items-center px-6 gap-3 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-white font-mono font-bold text-lg">
          AD
        </div>
        <div>
          <h1 className="text-sm font-bold text-textBright font-mono tracking-tight leading-none">AgentDesk</h1>
          <span className="text-[10px] text-textMuted tracking-wider uppercase font-mono">ARIN OS Co-pilot</span>
        </div>
      </div>

      {/* Main Nav */}
      <div className="p-4 flex flex-col gap-1.5 border-b border-borderDark/30 shrink-0">
        <button
          onClick={() => navigate('/')}
          className="flex items-center justify-center gap-2 w-full py-2 bg-accent hover:bg-accent/90 text-white text-xs font-mono font-medium rounded-lg shadow-lg shadow-accent/10 transition-all cursor-pointer"
        >
          <Plus size={14} />
          NEW SESSION
        </button>

        <NavLink
          to="/history"
          className={({ isActive }) =>
            `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
              isActive ? 'bg-background text-accent border border-borderDark' : 'text-textMuted hover:text-textMain hover:bg-background/40'
            }`
          }
        >
          <History size={14} />
          SESSION HISTORY
        </NavLink>

        <NavLink
          to="/settings"
          className={({ isActive }) =>
            `flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
              isActive ? 'bg-background text-accent border border-borderDark' : 'text-textMuted hover:text-textMain hover:bg-background/40'
            }`
          }
        >
          <Settings size={14} />
          PREFERENCES
        </NavLink>
      </div>

      {/* Recent Sessions List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-2 min-h-0">
        <h3 className="text-[10px] uppercase font-bold font-mono text-textMuted tracking-widest pl-2 mb-1">
          Recent Runs
        </h3>
        
        {sessions.length === 0 ? (
          <div className="text-[11px] text-textMuted/60 italic pl-2 py-4">
            No recent session history
          </div>
        ) : (
          sessions.slice(0, 8).map((sess) => {
            const isActive = currentSession?.id === sess.id && location.pathname.startsWith('/session');
            return (
              <div
                key={sess.id}
                onClick={() => navigate(`/session/${sess.id}`)}
                className={`flex items-center justify-between p-2 rounded-lg text-xs font-mono cursor-pointer border group transition-all duration-150 ${
                  isActive
                    ? 'bg-background border-accent/40 text-textBright'
                    : 'bg-transparent border-transparent text-textMuted hover:bg-background/30 hover:text-textMain'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <Circle size={8} className={`shrink-0 ${getStatusColor(sess.status)}`} />
                  <span className="truncate pr-1 block text-left" title={sess.prompt}>
                    {sess.prompt}
                  </span>
                </div>
                
                <button
                  onClick={(e) => handleDelete(e, sess.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-textMuted hover:text-red-400 rounded transition-all cursor-pointer shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* API Key Health Badge at Bottom */}
      <div className="p-4 border-t border-borderDark/40 bg-background/20 mt-auto shrink-0">
        <div
          onClick={() => navigate('/settings')}
          className="flex items-center justify-between p-2.5 bg-panel border border-borderDark/50 rounded-xl cursor-pointer hover:border-accent/40 transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <KeyRound size={16} className={apiKey ? 'text-accent' : 'text-textMuted'} />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-textMain leading-none mb-1">Gemini API Key</p>
              <p className="text-[9px] text-textMuted leading-none truncate">
                {apiKey ? 'Configured (BYOK)' : 'Missing — Set Key'}
              </p>
            </div>
          </div>
          <span className={`w-2 h-2 rounded-full shrink-0 ${apiKey ? 'bg-green-500' : 'bg-red-500'}`} />
        </div>
      </div>
    </aside>
  );
};
