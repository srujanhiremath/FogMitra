// FogMitra mark: a round sky-blue badge, a warning signal travelling out over the road.
// Same drawing as public/icon.svg.
import { useId } from "react";

export function Mark({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="mark">
      <defs>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c4e9ff" /><stop offset="1" stopColor="#3f9fe8" /></linearGradient>
      </defs>
      <circle cx="32" cy="32" r="31" fill={`url(#s${id})`} />
      <circle cx="32" cy="32" r="30.2" fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth="1.4" />
      <g fill="none" stroke="#fff" strokeLinecap="round" strokeWidth="3.8">
        <path className="mark-arc2" d="M16.5 26.5a22 22 0 0 1 31 0" opacity=".55" />
        <path className="mark-arc1" d="M22.5 32.5a13.5 13.5 0 0 1 19 0" opacity=".9" />
        <path d="M15 49h34" opacity=".9" />
      </g>
      <circle cx="32" cy="39" r="5.2" fill="#ff6a1f" />
    </svg>
  );
}

export function Wordmark({ size = 28 }: { size?: number }) {
  return <span className="wordmark"><Mark size={size} /><span>Fog<b>Mitra</b></span></span>;
}
