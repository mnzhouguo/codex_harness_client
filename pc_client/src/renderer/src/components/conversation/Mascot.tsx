export function Mascot({ size = 62 }: { size?: number }) {
  return (
    <svg className="mascot-svg" width={size} height={size * 0.76} viewBox="0 0 80 61" aria-label="小栖">
      <g transform="rotate(-5 40 45)">
        <rect x="12" y="4" width="13" height="19" rx="6" fill="#546f9c" />
        <rect x="55" y="4" width="13" height="19" rx="6" fill="#546f9c" />
        <rect x="4" y="12" width="72" height="41" rx="21" fill="#b8c6dc" />
        <rect x="6" y="12" width="68" height="37" rx="19" fill="#edf2fb" />
        <rect x="13" y="19" width="54" height="25" rx="12" fill="#20334d" />
        <rect x="27" y="26" width="6" height="9" rx="3" fill="#a8e4ff" />
        <rect x="46" y="26" width="6" height="9" rx="3" fill="#a8e4ff" />
      </g>
      <rect x="14" y="49" width="14" height="8" rx="4" fill="#bacbe2" />
      <rect x="52" y="49" width="14" height="8" rx="4" fill="#bacbe2" />
    </svg>
  )
}
