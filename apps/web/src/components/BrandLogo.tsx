export function BrandMarkSvg({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} fill="none" aria-hidden="true">
      <rect x="4" y="4" width="92" height="92" rx="20" fill="#091D3E" stroke="#1E3A5F" strokeWidth="2" />
      <polygon points="16,24 35,24 47,63 36,75" fill="#7AB3EF" />
      <polygon points="55,24 72,24 44,75 36,75 36,63" fill="#4A8FE2" />
      <path
        d="M51 39 C51 35 55 33 60 33 L82 33 L82 78 L77 74 L72 78 L67 74 L62 78 L57 74 L52 78 L46 78 C49 67 51 54 51 39 Z"
        fill="#FFFFFF"
      />
      <rect x="57" y="42" width="18" height="3.2" rx="1.6" fill="#091D3E" />
      <rect x="56" y="49" width="15" height="3.2" rx="1.6" fill="#091D3E" />
      <rect x="55" y="56" width="11" height="3.2" rx="1.6" fill="#091D3E" />
      <text
        x="67"
        y="70"
        fontFamily="Inter, system-ui, -apple-system, sans-serif"
        fontSize="15"
        fontWeight="800"
        fill="#091D3E"
      >
        ₹
      </text>
    </svg>
  );
}

export function BrandLogo({
  dark = false,
  subtitle,
}: {
  dark?: boolean;
  subtitle?: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMarkSvg className="h-9 w-9 shrink-0 drop-shadow-xs" />
      <div className={`h-7 w-px shrink-0 ${dark ? 'bg-white/25' : 'bg-[#0D1A33]/30 dark:bg-white/25'}`} />
      <div className="leading-none">
        <div className="font-display text-sm font-extrabold tracking-tight uppercase">
          <span className={dark ? 'text-white' : 'text-[#0D1A33] dark:text-white'}>VIORA</span>{' '}
          <span className="italic text-[#538FE2]">BILLS</span>
        </div>
        {subtitle ? (
          <div className={`mt-1 text-[10px] font-medium ${dark ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
            {subtitle}
          </div>
        ) : (
          <div
            className={`mt-1 flex items-center gap-1 text-[8px] font-semibold tracking-wider uppercase ${
              dark ? 'text-slate-300' : 'text-[#0D1A33] dark:text-slate-300'
            }`}
          >
            <span>BILLING</span>
            <span className="text-[#FF6A2B]">|</span>
            <span>INVOICING</span>
            <span className="text-[#FF6A2B]">|</span>
            <span>PAYMENTS</span>
          </div>
        )}
      </div>
    </div>
  );
}
