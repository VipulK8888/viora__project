export function BrandLogo({
  dark = false,
  subtitle = 'Billing Suite',
}: {
  dark?: boolean;
  subtitle?: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D1A33] via-[#162B52] to-[#0D1A33] shadow-sm ring-1 ring-[#8FB4E3]/40">
        <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none" aria-hidden="true">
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
          className={`font-display text-base font-extrabold tracking-tight ${
            dark ? 'text-white' : 'text-[#0D1A33]'
          }`}
        >
          Viora <span className="text-[#FF6A2B]">Bills</span>
        </div>
        <div className={`text-[10px] font-semibold uppercase tracking-widest ${dark ? 'text-[#8FB4E3]' : 'text-slate-500'}`}>
          {subtitle}
        </div>
      </div>
    </div>
  );
}
