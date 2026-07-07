import React, { useState, useRef, useEffect } from 'react';
import { Play, Sparkles } from 'lucide-react';

interface PromptBarProps {
  onSubmit: (prompt: string) => void;
  disabled?: boolean;
}

const QUICK_ACTIONS = [
  { label: 'Pitch Deck', prompt: 'Create a pitch deck for a new SaaS company building developer tooling.' },
  { label: 'Project Report', prompt: 'Generate a comprehensive project report summarizing Q3 deliverables and milestones.' },
  { label: 'Budget Sheet', prompt: 'Generate a monthly budget sheet detailing operational expenses, revenue projections, and profit margins.' },
  { label: 'Meeting Notes', prompt: 'Create structured meeting notes outline with bullet points, decisions, and action items.' }
];

export const PromptBar: React.FC<PromptBarProps> = ({ onSubmit, disabled }) => {
  const [prompt, setPrompt] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea heights
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 250)}px`;
    }
  }, [prompt]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || disabled) return;
    onSubmit(prompt.trim());
    setPrompt('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const applyQuickAction = (quickPrompt: string) => {
    if (disabled) return;
    setPrompt(quickPrompt);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col gap-4">
      <form onSubmit={handleSubmit} className="relative flex flex-col bg-panel border border-borderDark rounded-xl overflow-hidden focus-within:border-accent transition-colors duration-200">
        <textarea
          ref={textareaRef}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a natural language prompt... (e.g. generate a budget sheet for Q4)"
          disabled={disabled}
          className="w-full min-h-[90px] max-h-[250px] p-4 bg-transparent text-textMain placeholder-textMuted border-none outline-none resize-none font-mono text-sm leading-relaxed"
        />
        
        <div className="flex justify-between items-center px-4 py-2 border-t border-borderDark/40 bg-background/30">
          <span className="text-[10px] text-textMuted font-mono">
            Press <kbd className="px-1.5 py-0.5 bg-borderDark rounded text-textMain border border-borderDark">Enter</kbd> to run, <kbd className="px-1.5 py-0.5 bg-borderDark rounded text-textMain border border-borderDark">Shift+Enter</kbd> for newline
          </span>
          <button
            type="submit"
            disabled={disabled || !prompt.trim()}
            className="flex items-center gap-1.5 px-4 py-1.5 bg-accent hover:bg-accent/90 disabled:bg-borderDark disabled:text-textMuted text-white rounded-lg text-xs font-mono transition-colors font-medium cursor-pointer"
          >
            <Play size={12} className="fill-white" />
            RUN AGENT
          </button>
        </div>
      </form>

      {/* Quick Action Chips */}
      <div className="flex flex-wrap gap-2 justify-center">
        {QUICK_ACTIONS.map((action, idx) => (
          <button
            key={idx}
            type="button"
            disabled={disabled}
            onClick={() => applyQuickAction(action.prompt)}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-panel border border-borderDark rounded-full text-xs text-textMuted hover:text-accent hover:border-accent/40 disabled:opacity-50 disabled:hover:text-textMuted disabled:hover:border-borderDark transition-all duration-200 cursor-pointer font-sans"
          >
            <Sparkles size={10} className="text-accent/80" />
            {action.label}
          </button>
        ))}
      </div>
    </div>
  );
};
