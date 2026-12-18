import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type Key } from "./en";
import { hi } from "./hi";

export type Lang = "en" | "hi";
export type { Key };
const DICTS: Record<Lang, Record<Key, string>> = { en, hi };

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let s = DICTS[lang][key] ?? en[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** "800 m" / "1.5 km" in the current language. */
export function formatDistance(lang: Lang, metres: number): string {
  return metres >= 1000
    ? translate(lang, "dist.km", { n: +(metres / 1000).toFixed(1) })
    : translate(lang, "dist.m", { n: Math.round(metres) });
}

interface Ctx { lang: Lang; setLang: (l: Lang) => void; t: (key: Key, vars?: Record<string, string | number>) => string; dist: (m: number) => string }
const LangContext = createContext<Ctx | null>(null);

function initialLang(): Lang {
  const saved = localStorage.getItem("lang");
  if (saved === "en" || saved === "hi") return saved;
  return navigator.language?.toLowerCase().startsWith("hi") ? "hi" : "en";
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  useEffect(() => {
    localStorage.setItem("lang", lang);
    document.documentElement.lang = lang === "hi" ? "hi-IN" : "en-IN";
  }, [lang]);
  const t = useCallback((key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  const dist = useCallback((m: number) => formatDistance(lang, m), [lang]);
  const value = useMemo(() => ({ lang, setLang, t, dist }), [lang, t, dist]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): Ctx {
  const c = useContext(LangContext);
  if (!c) throw new Error("useLang outside LangProvider");
  return c;
}
