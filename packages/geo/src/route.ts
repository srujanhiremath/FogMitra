// A road as a polyline, addressed by distance along it ("chainage").
// Used to place demo and simulated vehicles on the real road.
import { bearingDeg, destination, distanceM, type LatLon } from "./geometry.js";

export interface RoutePoint extends LatLon { heading: number }

export class Route {
  readonly cum: number[] = [0];
  constructor(readonly points: LatLon[]) {
    if (points.length < 2) throw new Error("route needs 2+ points");
    for (let i = 1; i < points.length; i++) this.cum.push(this.cum[i - 1]! + distanceM(points[i - 1]!, points[i]!));
  }
  get length() { return this.cum.at(-1)!; }

  /** Position and travel heading at `s` metres from the start (clamped). */
  at(s: number): RoutePoint {
    const d = Math.max(0, Math.min(this.length, s));
    let i = 1;
    while (i < this.cum.length - 1 && this.cum[i]! < d) i++;
    const a = this.points[i - 1]!, b = this.points[i]!;
    const seg = this.cum[i]! - this.cum[i - 1]!;
    const heading = bearingDeg(a, b);
    const p = seg > 0 ? destination(a, heading, d - this.cum[i - 1]!) : a;
    return { ...p, heading };
  }

  /** The other carriageway: `offsetM` to the right of travel (India drives on the left), heading reversed. */
  oppositeAt(s: number, offsetM = 30): RoutePoint {
    const p = this.at(s);
    const q = destination(p, (p.heading + 90) % 360, offsetM);
    return { ...q, heading: (p.heading + 180) % 360 };
  }

  /** Polyline between two chainages, for drawing. */
  slice(from: number, to: number, stepM = 100): LatLon[] {
    const out: LatLon[] = [];
    for (let s = from; s < to; s += stepM) out.push(this.at(s));
    out.push(this.at(to));
    return out;
  }
}
