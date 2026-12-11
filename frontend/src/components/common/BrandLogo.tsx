import React from 'react';

export function BrandLogo({ compact = false, dark = true }: { compact?: boolean; dark?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#272729] text-white shadow-sm ring-1 ring-white/15">
        <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none" aria-hidden="true">
          <path
            d="M16 4C16 4 7 13.2 7 19.2C7 24.1 11.03 28 16 28C20.97 28 25 24.1 25 19.2C25 13.2 16 4 16 4Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M11 19.5C12.5 18 14.5 18 16 19.5C17.5 21 19.5 21 21 19.5"
            stroke="#77aaee"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="16" cy="14" r="1.6" fill="#FFFFFF" />
        </svg>
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className={`text-sm font-bold tracking-tight ${dark ? 'text-white' : 'text-[#102A43]'}`}>
            DRAINCAST <span className="text-[#3666da]">AI</span>
          </div>
          <div className={`text-[10px] font-medium tracking-wider uppercase ${dark ? 'text-slate-300/80' : 'text-slate-500'}`}>
            AQUA KAVACHA AI
          </div>
        </div>
      )}
    </div>
  );
}
