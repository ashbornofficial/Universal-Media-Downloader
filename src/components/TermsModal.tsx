import React, { useState } from 'react';
import { CheckCircle2, FileText, Lock, ArrowRight, AlertCircle, LogOut } from 'lucide-react';
import { Link } from 'react-router-dom';
import { NinjaLogo } from './NinjaLogo';

interface TermsModalProps {
  isOpen?: boolean;
  isLight?: boolean;
  onAccept: () => void;
  onDecline?: () => void;
  isAccepted?: boolean;
}

export const TermsModal: React.FC<TermsModalProps> = ({
  isOpen = true,
  onAccept,
  isAccepted: initialAccepted = true,
}) => {
  const [isChecked, setIsChecked] = useState(initialAccepted);
  const [showError, setShowError] = useState(false);
  const [exited, setExited] = useState(false);

  if (!isOpen) return null;

  const handleContinue = () => {
    if (!isChecked) {
      setShowError(true);
      return;
    }
    setShowError(false);
    onAccept();
  };

  if (exited) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#06070b]/90 backdrop-blur-2xl animate-fade-in">
        <div className="relative w-full max-w-md bg-white/95 dark:bg-[#0c0f18]/95 backdrop-blur-2xl rounded-3xl shadow-2xl border border-slate-900/[0.08] dark:border-white/[0.10] p-8 text-center">
          <div className="w-16 h-16 bg-rose-500/10 border border-rose-500/20 rounded-2xl flex items-center justify-center mx-auto mb-6 text-[#ff165d]">
            <LogOut className="w-7 h-7" />
          </div>
          <h2 className="font-display text-2xl font-extrabold text-slate-950 dark:text-white mb-3">You have exited the app</h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm mb-8 leading-relaxed">
            You must accept the Terms & Conditions and Privacy Policy to use Ninja Downloader. You may now safely close this browser tab, or return if you change your mind.
          </p>
          <button
            type="button"
            onClick={() => setExited(false)}
            className="w-full py-3.5 px-6 rounded-xl font-bold text-white bg-gradient-to-r from-[#ff165d] to-[#e11d48] hover:brightness-110 transition-all shadow-[0_8px_22px_-6px_rgba(255,22,93,0.5)] cursor-pointer"
          >
            Return to Terms
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#06070b]/75 backdrop-blur-xl animate-fade-in">
      <div className="relative w-full max-w-lg bg-white/95 dark:bg-[#0c0f18]/95 backdrop-blur-2xl rounded-[2rem] shadow-[0_32px_90px_-20px_rgba(0,0,0,0.8)] border border-slate-900/[0.09] dark:border-white/[0.10] overflow-hidden animate-scale-up flex flex-col max-h-[90vh] my-auto">
        
        {/* Header with Luxury Obsidian Glass & Balanced Neon Aura */}
        <div className="relative bg-[#070910] border-b border-white/[0.08] p-7 text-center overflow-hidden shrink-0">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_80%_at_50%_-20%,rgba(255,22,93,0.28),transparent_70%),radial-gradient(ellipse_60%_70%_at_85%_120%,rgba(0,240,255,0.18),transparent_70%)]"
          />
          <div className="relative z-10">
            <NinjaLogo size="xl" className="mx-auto mb-3" />
            <h2 className="font-display text-xl font-extrabold text-white tracking-tight mb-1">
              Welcome to Ninja Downloader
            </h2>
            <p className="text-slate-400 text-xs font-medium max-w-xs mx-auto">
              Please review and accept our usage guidelines to continue.
            </p>
          </div>
        </div>

        {/* Content with smooth custom slider/scrollbar */}
        <div className="p-7 sm:p-8 overflow-y-auto terms-scrollbar scroll-smooth flex-1 min-h-0">
          <div className="space-y-4 mb-6">
            <div className="flex items-start gap-3.5">
              <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0 mt-0.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">Personal Use Only</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                  This tool is designed for downloading content for personal, non-commercial offline viewing only.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0 mt-0.5">
                <FileText className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              </div>
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">Respect Copyrights</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                  Do not download or redistribute copyrighted material without explicit permission from the content creator.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="w-7 h-7 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0 mt-0.5">
                <Lock className="w-4 h-4 text-rose-600 dark:text-[#ff165d]" />
              </div>
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">Privacy First</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                  We do not track your downloads or store your personal data. Everything is processed securely.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <div className="w-7 h-7 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center shrink-0 mt-0.5">
                <AlertCircle className="w-4 h-4 text-amber-500" />
              </div>
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-white">User Responsibility</h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                  You are solely responsible for the media you download and how you use it. Ninja Downloader does not host any copyrighted content.
                </p>
              </div>
            </div>
          </div>

          {/* Links to full pages */}
          <div className="p-4 rounded-xl bg-slate-50/80 dark:bg-white/[0.03] border border-slate-900/[0.07] dark:border-white/[0.08] mb-6">
            <p className="text-xs text-slate-600 dark:text-slate-400 text-center leading-relaxed">
              Read our full{' '}
              <Link to="/terms" className="text-rose-600 dark:text-cyan-400 font-bold hover:underline">
                Terms & Conditions
              </Link>
              ,{' '}
              <Link to="/privacy-policy" className="text-rose-600 dark:text-cyan-400 font-bold hover:underline">
                Privacy Policy
              </Link>
              , and{' '}
              <Link to="/cookie-policy" className="text-rose-600 dark:text-cyan-400 font-bold hover:underline">
                Cookie Policy
              </Link>
              .
            </p>
          </div>

          {/* Checkbox */}
          <label 
            className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all duration-200 mb-6 ${
              isChecked 
                ? 'border-rose-500/50 dark:border-cyan-400/45 bg-rose-50/40 dark:bg-cyan-400/[0.06]' 
                : showError 
                  ? 'border-red-500 bg-red-50/30 dark:bg-red-900/10' 
                  : 'border-slate-900/[0.09] dark:border-white/[0.10] hover:border-slate-900/20 dark:hover:border-white/20'
            }`}
          >
            <div className="relative flex items-center justify-center mt-0.5">
              <input 
                type="checkbox" 
                className="sr-only"
                checked={isChecked}
                onChange={(e) => {
                  setIsChecked(e.target.checked);
                  if (e.target.checked) setShowError(false);
                }}
              />
              <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                isChecked 
                  ? 'bg-gradient-to-br from-[#ff165d] to-[#e11d48] border-rose-500 text-white' 
                  : 'border-slate-300 dark:border-white/20 bg-white dark:bg-white/[0.04]'
              }`}>
                {isChecked && <CheckCircle2 className="w-3.5 h-3.5" />}
              </div>
            </div>
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 select-none leading-relaxed">
              I have read and agree to the Terms & Conditions and Privacy Policy.
            </span>
          </label>

          {showError && (
            <div className="flex items-center gap-2 text-rose-500 text-xs font-bold mb-4 px-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Please accept the terms to continue using the app.</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => setExited(true)}
              className="py-3 px-5 rounded-xl font-semibold text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-white/[0.05] border border-slate-900/[0.06] dark:border-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.10] transition-colors sm:w-1/3 cursor-pointer"
            >
              Exit App
            </button>
            <button
              type="button"
              onClick={handleContinue}
              className="py-3 px-6 rounded-xl font-bold text-xs text-white flex items-center justify-center gap-2 transition-all sm:w-2/3 bg-gradient-to-r from-[#ff165d] to-[#e11d48] hover:brightness-110 shadow-[0_8px_22px_-6px_rgba(255,22,93,0.55)] active:scale-[0.98] cursor-pointer"
            >
              <span>I Agree & Continue</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
