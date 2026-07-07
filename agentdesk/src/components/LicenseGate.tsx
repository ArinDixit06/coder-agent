import React, { useState } from 'react';
import { useSettingsStore } from '../store/settings.store';
import { KeyRound, ShieldAlert, Sparkles, Loader2, ArrowRight } from 'lucide-react';

export const LicenseGate: React.FC = () => {
  const { licenseStatus, activateLicense, startTrial, loading } = useSettingsStore();
  const [licenseKey, setLicenseKey] = useState('');
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState('');

  if (loading || licenseStatus === 'activated' || licenseStatus === 'trial') {
    return null; // Don't show gate if activated, trial, or loading setting details
  }

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseKey.trim()) return;

    setActivating(true);
    setError('');

    const result = await activateLicense(licenseKey.trim());
    setActivating(false);

    if (!result.success) {
      setError(result.error || 'Activation failed. Please check your key and internet connection.');
    }
  };

  const handleStartTrial = async () => {
    setActivating(true);
    setError('');
    try {
      await startTrial();
    } catch (err: any) {
      setError(err.message || 'Failed to start trial.');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0d1117]/98 backdrop-blur-md flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-md bg-panel border border-borderDark/80 rounded-2xl p-8 shadow-2xl relative overflow-hidden flex flex-col items-center">
        {/* Top Glow Accent */}
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-accent via-accent/30 to-accent" />

        {/* Logo Badge */}
        <div className="w-14 h-14 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center text-accent mb-6 animate-pulse-slow">
          <KeyRound size={28} />
        </div>

        {/* Text */}
        <h2 className="text-xl font-bold text-textBright font-mono mb-2 text-center">Activate AgentDesk</h2>
        <p className="text-xs text-textMuted text-center leading-relaxed max-w-sm mb-6 font-sans">
          AgentDesk is a premium paid co-pilot that helps generate pitch decks, reports, budgets, and run commands. Enter your Lemon Squeezy license key to continue.
        </p>

        {/* Form */}
        <form onSubmit={handleActivate} className="w-full flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-[10px] font-bold uppercase font-mono text-textMuted tracking-wider pl-1">
              License Key
            </label>
            <input
              type="text"
              value={licenseKey}
              onChange={(e) => setLicenseKey(e.target.value)}
              placeholder="AD-XXXX-XXXX-XXXX"
              disabled={activating}
              className="w-full px-4 py-3 bg-background border border-borderDark/80 rounded-xl text-sm font-mono text-textMain placeholder-textMuted/40 focus:border-accent focus:outline-none transition-colors"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3 bg-red-500/5 border border-red-500/10 rounded-xl text-red-400 text-xs">
              <ShieldAlert size={16} className="shrink-0 mt-0.5" />
              <span className="font-mono leading-normal">{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={activating || !licenseKey.trim()}
            className="w-full flex items-center justify-center gap-2 py-3 bg-accent hover:bg-accent/90 disabled:bg-borderDark/40 disabled:text-textMuted text-white text-xs font-mono font-bold rounded-xl transition-all cursor-pointer shadow-lg shadow-accent/15"
          >
            {activating ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                ACTIVATING...
              </>
            ) : (
              <>
                ACTIVATE LICENSE
                <ArrowRight size={12} />
              </>
            )}
          </button>
        </form>

        {/* Separator Divider */}
        <div className="flex items-center gap-3 w-full my-6 text-[10px] text-textMuted/45 font-mono">
          <span className="h-[1px] bg-borderDark/50 flex-1" />
          <span>OR</span>
          <span className="h-[1px] bg-borderDark/50 flex-1" />
        </div>

        {/* Trial option */}
        <button
          onClick={handleStartTrial}
          disabled={activating}
          className="flex items-center justify-center gap-2 text-xs font-mono text-textMuted hover:text-accent hover:border-accent/40 bg-transparent border border-borderDark/60 hover:bg-panel/40 px-6 py-2.5 rounded-xl transition-all cursor-pointer w-full"
        >
          <Sparkles size={13} className="text-accent" />
          START 5-SESSION FREE TRIAL
        </button>
      </div>
    </div>
  );
};
