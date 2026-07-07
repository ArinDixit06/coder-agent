import React, { useEffect, useRef } from 'react';
import { AgentStep } from '../store/session.store';
import { Terminal, Settings, CheckCircle2, AlertTriangle, FileText, Code2, Loader2 } from 'lucide-react';

interface AgentLogProps {
  steps: AgentStep[];
  isRunning?: boolean;
}

export const AgentLog: React.FC<AgentLogProps> = ({ steps, isRunning }) => {
  const containerEndRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom of log stream
  useEffect(() => {
    containerEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [steps, isRunning]);

  const getToolBadgeStyle = (name: string) => {
    switch (name) {
      case 'read_file':
      case 'read_file_lines':
      case 'find_symbols':
        return 'bg-blue-500/10 text-blue-400 border border-blue-500/20';
      case 'write_file':
      case 'patch_file':
        return 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
      case 'run_command':
        return 'bg-green-500/10 text-green-400 border border-green-500/20';
      case 'generate_ppt':
      case 'generate_doc':
      case 'generate_sheet':
        return 'bg-purple-500/10 text-purple-400 border border-purple-500/20';
      default:
        return 'bg-zinc-500/10 text-zinc-400 border border-zinc-500/20';
    }
  };

  return (
    <div className="flex-1 w-full bg-background border border-borderDark rounded-xl overflow-hidden flex flex-col font-mono text-[13px] leading-relaxed">
      {/* Console Header */}
      <div className="h-10 px-4 bg-panel border-b border-borderDark flex justify-between items-center text-textMuted select-none">
        <div className="flex items-center gap-2">
          <Terminal size={14} className="text-accent" />
          <span className="font-bold text-xs uppercase tracking-wider">Agent Workspace Term</span>
        </div>
        {isRunning && (
          <div className="flex items-center gap-1.5 text-xs text-accent">
            <span className="w-1.5 h-1.5 bg-accent rounded-full animate-ping" />
            <span className="text-[11px] animate-pulse-slow">Agent thinking...</span>
          </div>
        )}
      </div>

      {/* Terminal Output Logs */}
      <div className="flex-1 p-4 overflow-y-auto flex flex-col gap-4 min-h-[300px]">
        {steps.length === 0 && (
          <div className="flex-1 flex flex-col items-center justify-center text-textMuted/40 py-12">
            <Code2 size={36} className="mb-2" />
            <span>Agent idle. Prompt to begin execution.</span>
          </div>
        )}

        {steps.map((step, idx) => {
          const isError = step.type === 'error' || step.content?.startsWith('ERROR:');

          return (
            <div key={idx} className="flex flex-col gap-1.5">
              {/* Thought block */}
              {step.type === 'thought' && (
                <div className="text-textMuted select-text whitespace-pre-wrap">
                  {step.content}
                </div>
              )}

              {/* Tool invocation badge */}
              {step.type === 'tool_call' && (
                <div className="flex flex-col gap-1.5 self-start w-full">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wide ${getToolBadgeStyle(step.toolName || '')}`}>
                      {step.toolName}
                    </span>
                    <span className="text-[10px] text-textMuted">Invoked tool call</span>
                  </div>
                  <pre className="p-3 bg-panel/40 border border-borderDark/50 rounded-lg text-textMuted overflow-x-auto text-[11px] select-text">
                    {step.content}
                  </pre>
                </div>
              )}

              {/* Tool run output results */}
              {step.type === 'tool_result' && (
                <div className="flex flex-col gap-1.5 self-start w-full border-l-2 border-borderDark pl-3 py-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-textMuted uppercase font-bold">result:</span>
                    {isError ? (
                      <span className="text-[10px] text-red-400 font-bold flex items-center gap-1">
                        <AlertTriangle size={10} /> FAIL
                      </span>
                    ) : (
                      <span className="text-[10px] text-green-400 font-bold flex items-center gap-1">
                        <CheckCircle2 size={10} /> SUCCESS
                      </span>
                    )}
                    {step.durationMs !== undefined && (
                      <span className="text-[10px] text-textMuted">({step.durationMs}ms)</span>
                    )}
                  </div>
                  <div className={`whitespace-pre-wrap select-text max-h-[250px] overflow-y-auto p-2 bg-panel/20 border border-borderDark/20 rounded font-mono text-[12px] ${isError ? 'text-red-400' : 'text-textMain/80'}`}>
                    {step.content}
                  </div>
                </div>
              )}

              {/* Complete Badge */}
              {step.type === 'done' && (
                <div className="flex items-center gap-2 p-3 bg-green-500/5 border border-green-500/10 rounded-lg text-green-400 select-text">
                  <CheckCircle2 size={16} />
                  <span className="font-bold uppercase tracking-wider text-xs">EXECUTION COMPLETE</span>
                  <span className="text-xs text-textMuted">- {step.content}</span>
                </div>
              )}

              {/* Error Badge */}
              {step.type === 'error' && (
                <div className="flex items-center gap-2 p-3 bg-red-500/5 border border-red-500/10 rounded-lg text-red-400 select-text">
                  <AlertTriangle size={16} />
                  <span className="font-bold uppercase tracking-wider text-xs">SESSION ERROR</span>
                  <span className="text-xs text-textMuted/90">- {step.content}</span>
                </div>
              )}
            </div>
          );
        })}
        {isRunning && (
          <div className="flex items-center gap-3 p-3 bg-panel/60 border border-accent/20 rounded-lg text-accent select-none animate-pulse-slow self-start w-full">
            <Loader2 size={14} className="animate-spin text-accent" />
            <span className="font-mono text-[10px] uppercase font-bold tracking-wider">
              {(() => {
                const lastStep = steps[steps.length - 1];
                if (!lastStep) return 'Initializing workspace agent...';
                if (lastStep.type === 'tool_call') return `Running: ${lastStep.toolName}...`;
                if (lastStep.type === 'tool_result' && lastStep.toolName?.startsWith('generate_')) return `Syncing generated file...`;
                return 'Thinking (Gemini)...';
              })()}
            </span>
          </div>
        )}
        <div ref={containerEndRef} />
      </div>
    </div>
  );
};
