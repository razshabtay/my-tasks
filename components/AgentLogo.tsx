/** The agent's logo: a smiling robot on a violet tile. Decorative: the name is always written next to it. */
export function AgentLogo({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" className={className} style={{ flexShrink: 0 }}>
      <rect width="120" height="120" rx="28" fill="#7C3AED" />
      <rect x="24" y="54" width="7" height="16" rx="3" fill="#EDE9FE" />
      <rect x="89" y="54" width="7" height="16" rx="3" fill="#EDE9FE" />
      <rect x="30" y="38" width="60" height="48" rx="15" fill="#fff" />
      <line x1="60" y1="38" x2="60" y2="27" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      <circle cx="60" cy="22" r="6" fill="#FCD34D" />
      <circle className="fx-blink" cx="47" cy="58" r="5.5" fill="#7C3AED" />
      <circle className="fx-blink" cx="73" cy="58" r="5.5" fill="#7C3AED" />
      <path d="M47 71Q60 81 73 71" fill="none" stroke="#7C3AED" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
