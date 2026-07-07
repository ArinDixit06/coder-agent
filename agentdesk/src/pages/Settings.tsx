import React, { useState, useEffect } from 'react';
import { useSettingsStore } from '../store/settings.store';
import { KeyRound, FolderOpen, CreditCard, Sparkles, ShieldCheck, SunMoon, Loader2, Eye, EyeOff } from 'lucide-react';

export const Settings: React.FC = () => {
  const {
    apiKey,
    outputDir,
    licenseStatus,
    licenseKey,
    sessionsUsed,
    sessionsLeft,
    setApiKey,
    setOutputDir,
    activateLicense,
    loadSettings
  } = useSettingsStore();

  const [inputKey, setInputKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [inputLicense, setInputLicense] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [activatingLicense, setActivatingLicense] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    loadSettings();
  }, []);

  useEffect(() => {
    setInputKey(apiKey);
    setInputLicense(licenseKey);
  }, [apiKey, licenseKey]);

  const handleSaveApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKey(true);
    setStatusMsg({ type: '', text: '' });
    try {
      await setApiKey(inputKey.trim());
      setStatusMsg({ type: 'success', text: 'Gemini API Key saved successfully!' });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to save API key.' });
    } finally {
      setSavingKey(false);
    }
  };

  const handleActivateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputLicense.trim()) return;

    setActivatingLicense(true);
    setStatusMsg({ type: '', text: '' });
    
    const result = await activateLicense(inputLicense.trim());
    setActivatingLicense(false);

    if (result.success) {
      setStatusMsg({ type: 'success', text: 'License activated successfully!' });
    } else {
      setStatusMsg({ type: 'error', text: result.error || 'Activation failed.' });
    }
  };

  const triggerFolderPicker = async () => {
    await setOutputDir();
  };

  return (
    <div className="flex-1 overflow-y-auto px-10 py-12 flex flex-col h-full bg-background font-sans select-none">
      {/* Page Header */}
      <div className="mb-8 border-b border-borderDark/40 pb-4 shrink-0">
        <h2 className="text-xl font-bold text-textBright font-mono uppercase tracking-widest">
          Preferences
        </h2>
        <p className="text-xs text-textMuted leading-relaxed font-mono">
          Configure API credentials, licensing details, and output folders.
        </p>
      </div>

      {statusMsg.text && (
        <div className={`mb-6 p-4 rounded-xl border font-mono text-xs ${
          statusMsg.type === 'success' 
            ? 'bg-green-500/5 border-green-500/15 text-green-400' 
            : 'bg-red-500/5 border-red-500/15 text-red-400'
        }`}>
          {statusMsg.text}
        </div>
      )}

      {/* Main Settings Grid */}
      <div className="max-w-2xl flex flex-col gap-6">
        
        {/* Gemini API Key Box */}
        <div className="bg-panel border border-borderDark/60 rounded-xl p-6 shadow-md flex flex-col gap-4">
          <div className="flex items-center gap-3 border-b border-borderDark/30 pb-3">
            <KeyRound className="text-accent" size={18} />
            <h3 className="text-sm font-bold text-textBright font-mono uppercase">Gemini API Configuration</h3>
          </div>
          
          <form onSubmit={handleSaveApiKey} className="flex flex-col gap-3">
            <p className="text-[11px] text-textMuted leading-normal">
              AgentDesk works by sending queries directly to Google Gemini API (BYOK). Get a key from the Google AI Studio console.
            </p>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={inputKey}
                  onChange={(e) => setInputKey(e.target.value)}
                  placeholder="AIzaSy..."
                  disabled={savingKey}
                  className="w-full pl-4 pr-10 py-2.5 bg-background border border-borderDark/80 rounded-xl text-xs font-mono text-textMain placeholder-textMuted/35 focus:border-accent focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-textMuted hover:text-textMain cursor-pointer"
                >
                  {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <button
                type="submit"
                disabled={savingKey}
                className="px-5 py-2.5 bg-accent hover:bg-accent/90 disabled:bg-borderDark text-white text-xs font-mono font-bold rounded-xl transition-all cursor-pointer shadow-lg shadow-accent/15"
              >
                {savingKey ? <Loader2 size={12} className="animate-spin" /> : 'SAVE'}
              </button>
            </div>
          </form>
        </div>

        {/* Output Workspace Box */}
        <div className="bg-panel border border-borderDark/60 rounded-xl p-6 shadow-md flex flex-col gap-4">
          <div className="flex items-center gap-3 border-b border-borderDark/30 pb-3">
            <FolderOpen className="text-accent" size={18} />
            <h3 className="text-sm font-bold text-textBright font-mono uppercase">Output Workspace Directory</h3>
          </div>
          <div className="flex flex-col gap-3">
            <p className="text-[11px] text-textMuted leading-normal">
              Path where the agent creates workspaces, runs test commands, and generates document folders.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={outputDir}
                readOnly
                className="flex-1 px-4 py-2.5 bg-background border border-borderDark/80 rounded-xl text-xs font-mono text-textMuted select-all focus:outline-none"
              />
              <button
                onClick={triggerFolderPicker}
                className="px-4 py-2.5 bg-panel border border-borderDark hover:border-accent/40 rounded-xl text-textMuted hover:text-accent font-mono text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen size={14} />
                BROWSE
              </button>
            </div>
          </div>
        </div>

        {/* License Verification Box */}
        <div className="bg-panel border border-borderDark/60 rounded-xl p-6 shadow-md flex flex-col gap-4">
          <div className="flex items-center gap-3 border-b border-borderDark/30 pb-3">
            <CreditCard className="text-accent" size={18} />
            <h3 className="text-sm font-bold text-textBright font-mono uppercase">License Activation</h3>
          </div>
          
          <form onSubmit={handleActivateLicense} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-bold font-mono text-textMuted">Activation Key</span>
                {licenseStatus === 'activated' ? (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-green-400 font-mono">
                    <ShieldCheck size={12} /> Activated
                  </span>
                ) : licenseStatus === 'trial' ? (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-accent font-mono">
                    <Sparkles size={11} /> Trial ({sessionsLeft} sessions remaining)
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-red-500 font-mono">Unactivated</span>
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inputLicense}
                  onChange={(e) => setInputLicense(e.target.value)}
                  placeholder="AD-XXXX-XXXX-XXXX"
                  disabled={activatingLicense}
                  className="flex-1 px-4 py-2.5 bg-background border border-borderDark/80 rounded-xl text-xs font-mono text-textMain placeholder-textMuted/35 focus:border-accent focus:outline-none transition-colors"
                />
                <button
                  type="submit"
                  disabled={activatingLicense || !inputLicense.trim()}
                  className="px-5 py-2.5 bg-accent hover:bg-accent/90 disabled:bg-borderDark text-white text-xs font-mono font-bold rounded-xl transition-all cursor-pointer shadow-lg shadow-accent/15"
                >
                  {activatingLicense ? <Loader2 size={12} className="animate-spin" /> : 'ACTIVATE'}
                </button>
              </div>
            </div>

            {licenseStatus === 'trial' && (
              <div className="text-[10px] font-mono text-textMuted leading-relaxed">
                You are currently in trial mode. You have used <strong>{sessionsUsed}</strong> out of 5 free sessions. To run unlimited tasks, please purchase a license key.
              </div>
            )}
          </form>
        </div>

        {/* UI Themes Toggle (Deactivated placeholder) */}
        <div className="bg-panel border border-borderDark/60 rounded-xl p-6 shadow-md flex justify-between items-center opacity-70">
          <div className="flex items-center gap-3">
            <SunMoon className="text-textMuted" size={18} />
            <div>
              <h3 className="text-sm font-bold text-textBright font-mono uppercase">Aesthetic Theme</h3>
              <p className="text-[10px] text-textMuted font-mono mt-0.5">Custom light themes (coming soon)</p>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-background border border-borderDark rounded text-[10px] uppercase font-bold text-textMuted font-mono">
            ARIN Dark
          </span>
        </div>

      </div>
    </div>
  );
};
