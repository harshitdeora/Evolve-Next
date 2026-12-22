// EVOLVE DNA helix logo — original mark combining a double helix with code brackets.
export function DnaLogo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-label="EVOLVE logo">
      <defs>
        <linearGradient id="dna-g" x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop stopColor="#10B981" />
          <stop offset="0.55" stopColor="#3B82F6" />
          <stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      {/* helix strands */}
      <path
        d="M14 6 C 14 14, 34 16, 34 24 C 34 32, 14 34, 14 42"
        stroke="url(#dna-g)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M34 6 C 34 14, 14 16, 14 24 C 14 32, 34 34, 34 42"
        stroke="url(#dna-g)"
        strokeWidth="2.6"
        strokeLinecap="round"
        opacity="0.55"
      />
      {/* base pairs as code symbols */}
      <path d="M20 13 h8 M20 35 h8" stroke="#10B981" strokeWidth="2" strokeLinecap="round" />
      <path d="M17.5 21 v6 M21.5 21 v6" stroke="#3B82F6" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="30" cy="24" r="2.2" fill="#8B5CF6" />
    </svg>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 select-none">
      <DnaLogo size={compact ? 28 : 34} />
      {!compact && (
        <div className="leading-none">
          <div className="text-[17px] font-semibold tracking-[0.22em] text-slate-100">
            EVOLVE
          </div>
          <div className="mt-1 text-[9.5px] font-medium tracking-[0.3em] text-muted">
            EVOLUTION ENGINE
          </div>
        </div>
      )}
    </div>
  );
}
