import React from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export const PomelixLogo: React.FC<LogoProps> = ({ size = 'md', showTagline = false }) => {
  const iconDims = size === 'lg' ? 'w-16 h-16' : size === 'sm' ? 'w-8 h-8' : 'w-10 h-10';
  const textDims = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-3 shrink-0">
      <svg viewBox="0 0 120 120" className={`${iconDims} shrink-0`} aria-hidden="true">
        <defs>
          <linearGradient id="pomelixRed" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#991b1b" />
          </linearGradient>
        </defs>
        <rect x="4" y="4" width="112" height="112" rx="28" fill="#0d0d12" stroke="#dc2626" strokeWidth="3" />
        {/* Soundwave crown */}
        <g fill="#ef4444">
          <rect x="44" y="16" width="4" height="10" rx="2" />
          <rect x="51" y="12" width="4" height="14" rx="2" />
          <rect x="58" y="8" width="4" height="18" rx="2" />
          <rect x="65" y="12" width="4" height="14" rx="2" />
          <rect x="72" y="16" width="4" height="10" rx="2" />
        </g>
        {/* Headphones */}
        <path d="M30 66 C30 42 44 28 60 28 C76 28 90 42 90 66" fill="none" stroke="#ffffff" strokeWidth="6" strokeLinecap="round" />
        <rect x="22" y="55" width="11" height="26" rx="5.5" fill="url(#pomelixRed)" stroke="#ffffff" strokeWidth="2" />
        <rect x="87" y="55" width="11" height="26" rx="5.5" fill="url(#pomelixRed)" stroke="#ffffff" strokeWidth="2" />
        <circle cx="60" cy="68" r="24" fill="#070709" stroke="#dc2626" strokeWidth="3" />
        <path d="M50 53 h14 c8 0 13 4.5 13 11.5 c0 7 -5 11.5 -13 11.5 h-6 v11 h-8 z M58 59.5 v10 h5.5 c3.5 0 6 -2 6 -5 c0 -3 -2.5 -5 -6 -5 z" fill="#ffffff" />
        <polygon points="58,59.5 66,64.5 58,69.5" fill="#dc2626" />
      </svg>
      <div className="flex flex-col leading-none">
        <span className={`font-display font-bold tracking-tight text-white whitespace-nowrap ${textDims}`}>
          POME<span className="text-red-500">LIX</span>
        </span>
        {showTagline && (
          <span className="text-xs text-zinc-400 mt-1 whitespace-nowrap">Tu música, tu mundo</span>
        )}
      </div>
    </div>
  );
};
