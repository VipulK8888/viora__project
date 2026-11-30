export function BrandLogo({
  dark = false,
  subtitle = 'Billing Suite',
}: {
  dark?: boolean;
  subtitle?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0D1A33] border border-white/10 shadow-xs">
        <svg viewBox="0 0 32 32" className="h-4.5 w-4.5" fill="none" aria-hidden="true">
          <path
            d="M7 8.5L15.5 23.5L20 15.5"
            stroke="#8FB4E3"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17.5 8.5L25 8.5L20.5 16.5"
            stroke="#FF6A2B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="leading-tight">
        <div
          className={`font-display text-sm font-semibold tracking-tight ${
            dark ? 'text-white' : 'text-[#0D1A33]'
          }`}
        >
          Viora <span className="text-[#FF6A2B]">Bills</span>
        </div>
        <div className={`text-xs ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
          {subtitle}
        </div>
      </div>
    </div>
  );
}
