// Renders dictionary text with light markup: *word* gets the neon highlight,
// _phrase_ is set in italic serif for emphasis.
import { Fragment } from "react";

export function Hl({ text, tone = "go" }: { text: string; tone?: "go" | "stop" }) {
  const parts = text.split(/(\*[^*]+\*|_[^_]+_)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("*") && p.endsWith("*") && p.length > 2 ? <mark key={i} className={`hl hl-${tone}`}>{p.slice(1, -1)}</mark>
        : p.startsWith("_") && p.endsWith("_") && p.length > 2 ? <em key={i} className="hl-em">{p.slice(1, -1)}</em>
        : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  );
}

/** Plain text, markup removed (for aria labels). */
export const plain = (s: string) => s.replace(/[*_]/g, "");
