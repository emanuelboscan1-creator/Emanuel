interface DojoEmblemProps {
  className?: string;
}

/** Emblema del dojo: círculo enso dorado con 空手 (karate). */
export default function DojoEmblem({ className = 'h-12 w-12' }: DojoEmblemProps) {
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`}>
      <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
        <defs>
          <linearGradient id="dojo-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f6f0cd" />
            <stop offset="45%" stopColor="#d9b53a" />
            <stop offset="100%" stopColor="#845e19" />
          </linearGradient>
        </defs>
        <circle cx="50" cy="50" r="46" fill="#0b0a07" stroke="url(#dojo-gold)" strokeWidth="2.5" />
        <path
          d="M74 27c-12-11-31-12-43-1S18 56 29 67s30 12 42 1"
          fill="none"
          stroke="url(#dojo-gold)"
          strokeWidth="4.5"
          strokeLinecap="round"
          opacity="0.9"
        />
        <text
          x="50"
          y="46"
          textAnchor="middle"
          fontSize="19"
          fill="#e2c860"
          fontFamily="serif"
        >
          空
        </text>
        <text
          x="50"
          y="70"
          textAnchor="middle"
          fontSize="19"
          fill="#e2c860"
          fontFamily="serif"
        >
          手
        </text>
      </svg>
    </span>
  );
}
