// Pulls its child gently toward the pointer (fine pointers only; off for reduced motion).
import { useRef, type ReactElement } from "react";

const can = typeof matchMedia !== "undefined" && matchMedia("(pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Magnetic({ children, strength = 0.28 }: { children: ReactElement; strength?: number }) {
  const el = useRef<HTMLSpanElement>(null);
  if (!can) return children;
  return (
    <span
      ref={el}
      className="magnetic"
      onPointerMove={(e) => {
        const r = el.current!.getBoundingClientRect();
        const x = (e.clientX - r.left - r.width / 2) * strength, y = (e.clientY - r.top - r.height / 2) * strength * 1.2;
        el.current!.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.current!.style.setProperty("--mx", `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
      }}
      onPointerLeave={() => { el.current!.style.transform = ""; }}
    >
      {children}
    </span>
  );
}
