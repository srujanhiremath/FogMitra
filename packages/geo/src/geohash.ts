// Minimal geohash: encode + neighbours. No dependencies so the same code runs
// on the phone, in Lambda and in tests.
const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

export function encodeGeohash(lat: number, lon: number, precision = 5): string {
  let latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
  let hash = "";
  let bit = 0, ch = 0, even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (lonMin + lonMax) / 2;
      if (lon >= mid) { ch = (ch << 1) | 1; lonMin = mid; } else { ch = ch << 1; lonMax = mid; }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) { ch = (ch << 1) | 1; latMin = mid; } else { ch = ch << 1; latMax = mid; }
    }
    even = !even;
    if (++bit === 5) { hash += BASE32[ch]; bit = 0; ch = 0; }
  }
  return hash;
}

export interface Bounds { latMin: number; latMax: number; lonMin: number; lonMax: number }

export function decodeGeohashBounds(hash: string): Bounds {
  let latMin = -90, latMax = 90, lonMin = -180, lonMax = 180;
  let even = true;
  for (const c of hash) {
    const v = BASE32.indexOf(c);
    if (v < 0) throw new Error(`invalid geohash char ${c}`);
    for (let b = 4; b >= 0; b--) {
      const on = (v >> b) & 1;
      if (even) {
        const mid = (lonMin + lonMax) / 2;
        if (on) lonMin = mid; else lonMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (on) latMin = mid; else latMax = mid;
      }
      even = !even;
    }
  }
  return { latMin, latMax, lonMin, lonMax };
}

/** The cell itself plus its 8 neighbours (computed from the cell's centre). */
export function cellAndNeighbours(hash: string): string[] {
  const b = decodeGeohashBounds(hash);
  const dLat = b.latMax - b.latMin;
  const dLon = b.lonMax - b.lonMin;
  const cLat = (b.latMin + b.latMax) / 2;
  const cLon = (b.lonMin + b.lonMax) / 2;
  const out = new Set<string>();
  for (const i of [-1, 0, 1]) {
    for (const j of [-1, 0, 1]) {
      const lat = Math.max(-89.999, Math.min(89.999, cLat + i * dLat));
      let lon = cLon + j * dLon;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      out.add(encodeGeohash(lat, lon, hash.length));
    }
  }
  return [...out];
}
