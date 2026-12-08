import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import { LANGUAGE_OPTIONS, useTranslation } from '../utils/i18n';

interface LanguageSelectorProps {
  variant?: 'header' | 'compact' | 'inline';
  align?: 'left' | 'right';
  direction?: 'down' | 'up';
  className?: string;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  variant = 'header',
  align = 'right',
  direction = 'down',
  className = '',
}) => {
  const { langPref, language, languageNativeName, setLangPref, t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
    }
  }, [open]);

  const filteredLanguages = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LANGUAGE_OPTIONS;
    return LANGUAGE_OPTIONS.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.nativeName.toLowerCase().includes(q) ||
        opt.code.toLowerCase().includes(q)
    );
  }, [query]);

  const triggerClasses =
    variant === 'inline'
      ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white transition-colors cursor-pointer'
      : variant === 'compact'
      ? 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-neutral-200 hover:text-white transition-colors cursor-pointer'
      : 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-neutral-200 hover:text-white transition-colors cursor-pointer';

  const dropdownPosition = `${direction === 'up' ? 'bottom-full mb-2' : 'top-full mt-1.5'} ${
    align === 'left' ? 'left-0' : 'right-0'
  }`;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={triggerClasses}
        title={t('Language')}
        aria-label={t('Language')}
        aria-expanded={open}
      >
        <Globe className="w-3.5 h-3.5 text-[#ffce00] shrink-0" />
        <span className="truncate max-w-[96px]">
          {variant === 'inline' ? languageNativeName : language.toUpperCase()}
        </span>
        <ChevronDown className={`w-3 h-3 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${dropdownPosition} z-[80] w-64 bg-[#18181b] border border-white/15 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in duration-150`}
        >
          <div className="p-2 border-b border-white/10 bg-[#121215]">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('Search language...')}
                className="w-full bg-black/60 border border-white/10 rounded-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-[#ffce00]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 text-neutral-400 hover:text-white cursor-pointer"
                  aria-label={t('Clear')}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto py-1">
            {!query.trim() && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setLangPref('auto');
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    langPref === 'auto'
                      ? 'bg-[#ffce00]/15 text-[#ffce00] font-bold'
                      : 'text-neutral-200 hover:bg-white/5'
                  }`}
                >
                  <span className="truncate">
                    {t('Auto')} ({language.toUpperCase()})
                  </span>
                  {langPref === 'auto' && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
                <div className="border-t border-white/10 my-1" />
              </>
            )}

            {filteredLanguages.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-neutral-500">
                {t('No languages found')}
              </div>
            ) : (
              filteredLanguages.map((opt) => {
                const isSelected = langPref !== 'auto' && language === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => {
                      setLangPref(opt.code);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#ffce00]/15 text-[#ffce00] font-bold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{opt.nativeName}</span>
                      {opt.nativeName !== opt.label && (
                        <span className="block text-[10px] text-neutral-400 truncate">
                          {opt.label}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] uppercase text-neutral-500 font-mono">
                        {opt.code}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#ffce00]" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
