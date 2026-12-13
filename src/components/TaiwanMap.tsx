import 'leaflet/dist/leaflet.css';
import { useState } from 'react';
import { CircleMarker, MapContainer, Polygon, Polyline, TileLayer, Tooltip } from 'react-leaflet';
import type { LatLng } from '../types';
import { REGIONS } from '../data/regions';

// 簡化臺灣本島輪廓（示意用，非精確地理資料）；底圖瓦片無法載入時仍可顯示
const TAIWAN: [number, number][] = [
  [25.3, 121.54], [25.13, 121.9], [25.0, 121.99], [24.85, 121.83], [24.6, 121.86], [24.3, 121.75], [24.0, 121.63], [23.5, 121.5], [23.1, 121.4],
  [22.75, 121.17], [22.4, 120.9], [22.0, 120.85], [21.9, 120.78], [22.1, 120.7], [22.35, 120.55], [22.55, 120.35], [22.75, 120.25], [23.0, 120.12],
  [23.3, 120.1], [23.5, 120.15], [23.8, 120.25], [24.05, 120.4], [24.3, 120.55], [24.55, 120.72], [24.85, 120.9], [25.0, 121.03], [25.1, 121.25], [25.18, 121.4],
];

export interface MapMarker { pos: LatLng; color: string; label: string; radius?: number }
export interface MapRoute { from: LatLng; to: LatLng; color: string; dashed?: boolean }

export function TaiwanMap({ mapKey, markers = [], routes = [], center, zoom = 7, height = 360, showDepots = true, tiles = true }: { mapKey?: string; markers?: MapMarker[]; routes?: MapRoute[]; center?: LatLng; zoom?: number; height?: number; showDepots?: boolean; tiles?: boolean }) {
  const c = center ?? { lat: 23.75, lng: 120.95 };
  const [tileFailed, setTileFailed] = useState(false);
  const solid = !tiles || tileFailed;
  return (
    <div className="relative overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800" style={{ height }}>
      {solid && <div className="absolute bottom-1 left-1 z-[500] rounded bg-white/90 px-1.5 py-0.5 text-[10px] text-slate-500">底圖無法載入，改以簡化輪廓與行政區示意點顯示</div>}
      <MapContainer key={mapKey ?? `${c.lat.toFixed(3)},${c.lng.toFixed(3)},${zoom}`} center={[c.lat, c.lng]} zoom={zoom} style={{ height: '100%', width: '100%', background: '#dbeafe' }} scrollWheelZoom={false}>
        {tiles && !tileFailed && <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" eventHandlers={{ tileerror: () => setTileFailed(true) }} />}
        <Polygon positions={TAIWAN} pathOptions={{ color: '#64748b', weight: 1, fillColor: '#f8fafc', fillOpacity: solid ? 0.9 : 0.05 }} />
        {solid && REGIONS.flatMap((r) => r.districts.map((d) => (
          <CircleMarker key={r.id + d.name} center={[d.lat, d.lng]} radius={3} pathOptions={{ color: '#94a3b8', fillColor: '#94a3b8', fillOpacity: 1, weight: 1 }}>
            <Tooltip direction="top" opacity={0.9}>{r.name}{d.name}</Tooltip>
          </CircleMarker>
        )))}
        {showDepots && REGIONS.map((r) => (
          <CircleMarker key={r.id} center={[r.depot.lat, r.depot.lng]} radius={5} pathOptions={{ color: '#1b348b', fillColor: '#ffffff', fillOpacity: 1, weight: 2 }}>
            <Tooltip>{r.depotName}</Tooltip>
          </CircleMarker>
        ))}
        {routes.map((r, i) => <Polyline key={i} positions={[[r.from.lat, r.from.lng], [r.to.lat, r.to.lng]]} pathOptions={{ color: r.color, weight: 3, dashArray: r.dashed ? '6 6' : undefined }} />)}
        {markers.map((m, i) => (
          <CircleMarker key={i} center={[m.pos.lat, m.pos.lng]} radius={m.radius ?? 7} pathOptions={{ color: '#ffffff', weight: 2, fillColor: m.color, fillOpacity: 1 }}>
            <Tooltip>{m.label}</Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
