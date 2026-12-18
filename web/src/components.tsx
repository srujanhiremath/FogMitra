import type { HazardType } from "@fogmitra/geo";
import { useLang, type Key } from "./i18n";
import type { LinkStatus } from "./aws/link";

const HAZARD_KEYS: Record<HazardType, Key> = {
  CRASH: "hazard.CRASH", HARD_BRAKE: "hazard.HARD_BRAKE", STOPPED: "hazard.STOPPED", BRAKE_WAVE: "hazard.BRAKE_WAVE",
};
export const hazardKey = (t: HazardType): Key => HAZARD_KEYS[t] ?? "hazard.HARD_BRAKE";

export function LinkDot({ s }: { s: LinkStatus }) {
  const { t } = useLang();
  return <span className={`dot ${s}`} role="img" aria-label={t(`link.${s}`)} title={t(`link.${s}`)} />;
}
