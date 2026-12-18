// One shared clock for the hero: the 3D scene advances it, the phone and the
// chapter bar read it. The story, in three acts (20 s, loops):
//   1. Crash   — in fog, a car drives into a stalled car ahead. Impact.
//   2. Warning — the phone detects it; a warning races back 800 m down the road
//                (the camera rides along with it) to our car, still at speed.
//   3. Safe    — our car brakes early, the fog lifts on the wreck, we stop well short.
export const LOOP_S = 20;
export const CRASH_S = 230;      // wreck site, in scene units along the road (z = -s)
export const M_PER_UNIT = 6;     // scene units → metres shown on the phone

// act 1: the crash
export const STALL_S = CRASH_S + 6;  // the stalled car (A) waits here
const VB = 26;                       // the car that crashes (B), units/s
const B0 = CRASH_S - 70;             // B's start
export const T_IMPACT = (STALL_S - 4.6 - B0) / VB; // B's nose meets A's tail ≈ 2.75 s

// act 2: the warning
export const T_PULSE = T_IMPACT + 1.25;  // impact + stop = crash confirmed; the warning leaves
export const T_WARN = T_PULSE + 2.0;     // and reaches our phone

// act 3: our car
const V0 = 30;
export const S_WARN = CRASH_S - 130;            // ≈ 800 m before the wreck when warned
const US0 = S_WARN - V0 * T_WARN;
export const S_STOP = CRASH_S - 16;
const T_BRAKE = (2 * (S_STOP - S_WARN)) / V0;
export const T_STOP = T_WARN + T_BRAKE;

export const heroClock = { t: 0, paused: false };

export const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Our car's distance along the road. */
export function carS(t: number): number {
  if (t <= T_WARN) return US0 + V0 * t;
  if (t >= T_STOP) return S_STOP;
  const u = t - T_WARN;
  return S_WARN + V0 * u - (V0 / (2 * T_BRAKE)) * u * u;
}

/** The two crash cars: distance along the road, sideways position, heading. */
export function wreckAt(t: number) {
  const LANE = 11 / 3;
  const k = ease((t - T_IMPACT) / 0.9); // 0 before impact → 1 settled
  const hit = B0 + VB * T_IMPACT;
  const bS = t < T_IMPACT ? B0 + VB * t : lerp(hit, hit + 2.2, k);
  return {
    a: { s: lerp(STALL_S, STALL_S + 2.6, k), x: lerp(LANE * 0.7, LANE * 0.4, k), rot: lerp(0, -0.2, k) },
    b: { s: bS, x: lerp(LANE * 0.85, LANE * 1.15, k), rot: lerp(0, 0.6, k) },
    impact: t >= T_IMPACT ? t - T_IMPACT : null,
  };
}

export function phaseAt(t: number) {
  const braking = t >= T_WARN && t < T_STOP + 1.2;
  const settle = ease((t - T_WARN) / T_BRAKE);
  let fog: number;
  if (t < 1) fog = lerp(0.12, 0.03, ease(t));                                      // rolls back after the loop
  else if (t < T_PULSE) fog = 0.03;                                                 // act 1: thick, ~30 m of sight
  else if (t < T_WARN + 0.6) fog = 0.016;                                           // the ride: see the glowing road
  else if (t < 13) fog = lerp(0.034, 0.0085, ease((t - T_WARN - 0.6) / (13 - T_WARN - 0.6)));
  else if (t < LOOP_S - 2.4) fog = 0.0085;
  else fog = lerp(0.0085, 0.12, ease((t - (LOOP_S - 2.4)) / 2.4));                 // rolls in again
  const pulse = t >= T_PULSE && t < T_WARN ? (t - T_PULSE) / (T_WARN - T_PULSE) : null;
  return { braking, settle, fog, pulse };
}

export type HeroStage = "cruise" | "warned" | "stopped";

/** What the phone in the hero shows at time t. */
export function phoneAt(t: number): { stage: HeroStage; metres: number } {
  const metres = Math.max(0, (CRASH_S - carS(t) - 5) * M_PER_UNIT);
  if (t < T_WARN) return { stage: "cruise", metres };
  if (t < T_STOP) return { stage: "warned", metres };
  return { stage: "stopped", metres };
}

/** Round to the spoken distance buckets the real app uses. */
export function bucket(m: number): number {
  for (const b of [100, 200, 300, 500, 800]) if (m <= b * 1.15) return b;
  return 800;
}
