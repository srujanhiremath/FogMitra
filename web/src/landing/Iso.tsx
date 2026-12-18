// Three small 3D road scenes in pure CSS (real 3D transforms, no WebGL) for the
// numbers behind the problem: 22 m every second, 70 m to stop, 30 m of sight.
// Scale: 3.25 px per metre along the road. Cards tilt toward the pointer.
import { useRef, type CSSProperties, type ReactNode } from "react";
import { useLang } from "../i18n";
import { Hl } from "../ui/Hl";

const PX = 3.25;
const ROAD_L = 270;
const CAR_Y = 222; // where our car sits (front edge), px from the far end

function Cuboid({ x, y, w, l, h, cls, style }: { x: number; y: number; w: number; l: number; h: number; cls: string; style?: CSSProperties }) {
  return (
    <div className={`cub ${cls}`} style={{ left: x, top: y, width: w, height: l, ["--h" as string]: `${h}px`, ...style }}>
      <i className="f-top" /><i className="f-front" /><i className="f-back" /><i className="f-left" /><i className="f-right" />
    </div>
  );
}

function Car({ y, cls = "car-us", anim }: { y: number; cls?: string; anim?: string }) {
  return (
    <div className={`iso-car ${anim ?? ""}`} style={{ top: y }}>
      <Cuboid x={0} y={0} w={18} l={30} h={7} cls={cls} />
      <Cuboid x={2} y={9} w={14} l={14} h={13} cls={`${cls} cab`} />
    </div>
  );
}

function Stage({ children }: { children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  return (
    <div
      className="iso-stage"
      ref={el}
      onPointerMove={(e) => {
        const r = el.current!.getBoundingClientRect();
        el.current!.style.setProperty("--tx", `${(((e.clientY - r.top) / r.height) - 0.5) * -10}deg`);
        el.current!.style.setProperty("--tz", `${(((e.clientX - r.left) / r.width) - 0.5) * 14}deg`);
      }}
      onPointerLeave={() => { el.current!.style.removeProperty("--tx"); el.current!.style.removeProperty("--tz"); }}
    >
      <div className="iso">
        <div className="iso-ground" style={{ height: ROAD_L }}>
          <div className="iso-road">{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ top: i * 30 + 6 }} />)}</div>
          {children}
        </div>
      </div>
    </div>
  );
}

/** 22 m: one second of travel at 80 km/h. */
export function IsoSecond() {
  const d = 22 * PX;
  return (
    <Stage>
      <div className="iso-span" style={{ top: CAR_Y - d, height: d }}><b>1 s</b></div>
      <Car y={CAR_Y} anim="drive-1s" />
    </Stage>
  );
}

/** 70 m: reaction (grey) plus braking (ink) to a stop. */
export function IsoStop() {
  const react = 33 * PX, brake = 37 * PX;
  return (
    <Stage>
      <div className="iso-strip iso-react" style={{ top: CAR_Y - react, height: react }} />
      <div className="iso-strip iso-brake" style={{ top: CAR_Y - react - brake, height: brake }} />
      <div className="iso-stopline" style={{ top: CAR_Y - react - brake }} />
      <Car y={CAR_Y} anim="drive-stop" />
    </Stage>
  );
}

/** 30 m: a wall of fog, a wreck hidden just behind it. */
export function IsoSight() {
  const see = 30 * PX;
  return (
    <Stage>
      <div className="iso-wreck"><Cuboid x={0} y={0} w={18} l={30} h={7} cls="car-wreck" /><Cuboid x={2} y={9} w={14} l={14} h={13} cls="car-wreck cab" /></div>
      <div className="iso-fogfloor" style={{ height: CAR_Y - see }} />
      <div className="iso-fogwall" style={{ top: CAR_Y - see }} />
      <Car y={CAR_Y} />
    </Stage>
  );
}

/* ---------- the same crash, two cars: one warned, one not (to scale) ---------- */
// 3.2 px per metre. Both cars start at 10 m doing 80 km/h; the wreck is at 115 m and
// the fog hides everything beyond 85 m (30 m of sight from the wreck).
// Without: sees it at 85 m, still reacting (1.5 s = 33 m) when it hits.
// With: warned before the fog, reacts and brakes (33 m + 35 m), stops at 78 m: 37 m short.
const DPX = 3.2, DL = 410;
const dy = (m: number) => DL - 10 - m * DPX;

function DuelRoad({ kind }: { kind: "without" | "with" }) {
  const w = kind === "with";
  return (
    <div className={`duel-road duel-${kind}`} style={{ height: DL }}>
      <div className="iso-road">{Array.from({ length: 14 }, (_, i) => <i key={i} style={{ top: i * 30 + 6 }} />)}</div>
      {w ? <>
        <div className="iso-strip iso-react d-react-w" style={{ top: dy(43), height: 33 * DPX }} />
        <div className="iso-strip iso-brake d-brake-w" style={{ top: dy(78), height: 35 * DPX }} />
        <div className="iso-stopline d-stop-w" style={{ top: dy(78) }} />
        <div className="d-pulse" style={{ top: dy(115) }} />
      </> : <>
        <div className="iso-strip iso-react d-react-o" style={{ top: dy(115), height: 30 * DPX }} />
        <div className="d-boom" style={{ top: dy(115) - 16 }} />
      </>}
      <div className="iso-wreck d-wreck" style={{ top: dy(124) }}><Cuboid x={0} y={0} w={18} l={30} h={7} cls="car-wreck" /><Cuboid x={2} y={9} w={14} l={14} h={13} cls="car-wreck cab" /></div>
      <div className="d-sightline" style={{ top: dy(85) }} />
      {[22].map((z) => <div key={z} className="d-fog" style={{ height: dy(85) + 14, ["--z" as string]: `${z}px` }} />)}
      <Car y={dy(10)} anim={w ? "d-car-w" : "d-car-o"} />
    </div>
  );
}

export function IsoDuel() {
  const { t } = useLang();
  const el = useRef<HTMLDivElement>(null);
  return (
    <figure
      className="duel"
      ref={el}
      aria-label={t("prob.punch")}
      onPointerMove={(e) => {
        const r = el.current!.getBoundingClientRect();
        el.current!.style.setProperty("--tx", `${(((e.clientY - r.top) / r.height) - 0.5) * -8}deg`);
        el.current!.style.setProperty("--tz", `${(((e.clientX - r.left) / r.width) - 0.5) * 10}deg`);
      }}
      onPointerLeave={() => { el.current!.style.removeProperty("--tx"); el.current!.style.removeProperty("--tz"); }}
    >
      <figcaption className="duel-cap duel-cap-o">
        <span className="duel-tag duel-tag-o">{t("duel.without")}</span>
        <b className="duel-big">{t("duel.withoutBig")}</b>
        <p><Hl text={t("duel.withoutBody")} tone="stop" /></p>
      </figcaption>
      <div className="duel-stage" aria-hidden="true">
        <div className="duel-iso">
          <DuelRoad kind="without" />
          <DuelRoad kind="with" />
        </div>
      </div>
      <figcaption className="duel-cap duel-cap-w">
        <span className="duel-tag duel-tag-w">{t("duel.with")}</span>
        <b className="duel-big">{t("duel.withBig")}</b>
        <p><Hl text={t("duel.withBody")} /></p>
      </figcaption>
      <ul className="duel-legend" aria-hidden="true">
        <li><i className="lg-react" />{t("duel.react")}</li>
        <li><i className="lg-brake" />{t("duel.brake")}</li>
        <li><i className="lg-fog" />{t("duel.fog")}</li>
      </ul>
    </figure>
  );
}
