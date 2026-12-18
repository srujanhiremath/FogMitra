import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { RuntimeConfig } from "./config";

export interface MapMarker { id: string; lat: number; lon: number; label: string; color: string; heading?: number | null; pulse?: boolean }

function styleFor(cfg: RuntimeConfig): string | maplibregl.StyleSpecification {
  if (cfg.mapKey) return `https://maps.geo.${cfg.region}.amazonaws.com/v2/styles/Standard/descriptor?key=${cfg.mapKey}&color-scheme=Light`;
  return { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#f1f1ee" } }] };
}

export function FogMap({ cfg, center, zoom = 13, markers, line }: { cfg: RuntimeConfig; center: [number, number]; zoom?: number; markers: MapMarker[]; line?: Array<[number, number]> }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const mk = useRef(new Map<string, maplibregl.Marker>());

  useEffect(() => {
    if (!el.current) return;
    const m = new maplibregl.Map({ container: el.current, style: styleFor(cfg), center, zoom, attributionControl: { compact: true } });
    map.current = m;
    return () => { m.remove(); map.current = null; mk.current.clear(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg]);

  useEffect(() => {
    const m = map.current;
    if (!m || !line) return;
    const draw = () => {
      const data = { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: line.map(([lat, lon]) => [lon, lat]) } };
      const src = m.getSource("route") as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(data);
      else {
        m.addSource("route", { type: "geojson", data });
        m.addLayer({ id: "route", type: "line", source: "route", paint: { "line-color": "#111214", "line-width": 3, "line-opacity": 0.35 } });
      }
    };
    if (m.isStyleLoaded()) draw(); else m.once("load", draw);
  }, [line]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const seen = new Set<string>();
    for (const p of markers) {
      seen.add(p.id);
      let marker = mk.current.get(p.id);
      if (!marker) {
        const node = document.createElement("div");
        node.className = "mk";
        marker = new maplibregl.Marker({ element: node }).setLngLat([p.lon, p.lat]).addTo(m);
        mk.current.set(p.id, marker);
      }
      const node = marker.getElement();
      node.classList.add("mk");
      node.classList.toggle("pulse", !!p.pulse);
      node.style.setProperty("--c", p.color);
      node.innerHTML = `<span class="arrow" style="transform:rotate(${p.heading ?? 0}deg) translateY(-21px);opacity:${p.heading == null ? 0 : 1}">▲</span><span class="lbl">${p.label}</span>`;
      marker.setLngLat([p.lon, p.lat]);
    }
    for (const [id, marker] of mk.current) if (!seen.has(id)) { marker.remove(); mk.current.delete(id); }
  }, [markers]);

  return <div ref={el} className="map" />;
}
