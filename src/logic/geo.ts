import type { LatLng, VehicleType } from '../types';
import { ROAD_FACTOR, STOP_MINUTES, VEHICLE_SPECS } from '../data/regions';

/** 球面直線距離（公里） */
export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 預估道路距離 = 直線距離 × 道路係數 */
export const roadKm = (a: LatLng, b: LatLng) => haversineKm(a, b) * ROAD_FACTOR;

/** 預估行駛分鐘 = 距離 / 平均車速 × 60 */
export const travelMinutes = (km: number, type: VehicleType) => (km / VEHICLE_SPECS[type].speedKmh) * 60;

/**
 * ETA 計算：剩餘距離 / 平均車速 + 前方停靠點數 × 停靠時間 + 本站停靠時間
 * remainingKm = distanceKm × (1 - progress/100)
 */
export function estimateEtaMinutes(distanceKm: number, progress: number, type: VehicleType, stopsAhead: number): number {
  const remaining = distanceKm * (1 - Math.min(100, Math.max(0, progress)) / 100);
  return travelMinutes(remaining, type) + stopsAhead * STOP_MINUTES + (progress >= 100 ? 0 : STOP_MINUTES);
}

/** 依進度在起點與終點間內插目前模擬位置 */
export const interpolate = (a: LatLng, b: LatLng, pct: number): LatLng => ({
  lat: a.lat + (b.lat - a.lat) * (pct / 100),
  lng: a.lng + (b.lng - a.lng) * (pct / 100),
});
