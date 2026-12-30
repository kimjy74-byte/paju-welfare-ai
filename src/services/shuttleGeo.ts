import { ShuttleRoute, ShuttleStop } from '../types/welfare';
import { GeoCoord, getShuttleStopCoords } from '../data/shuttleStopCoords';

export interface NearestShuttleMatch {
  route: ShuttleRoute;
  stop: ShuttleStop;
  stopIndex: number;
  coords: GeoCoord;
  distanceMeters: number;
  walkMinutes: number;
}

export interface PlaceSearchResult {
  name: string;
  shortName: string;
  lat: number;
  lng: number;
}

/**
 * 두 위경도 좌표 간 직선거리(m) 계산 (Haversine)
 */
export function haversineMeters(a: GeoCoord, b: GeoCoord): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

/**
 * 도보 예상 시간 (실제 보행 굴곡률 ~1.25 반영, 분속 75m 기준)
 */
export function estimateWalkMinutes(meters: number): number {
  const walkMeters = meters * 1.25;
  return Math.max(1, Math.round(walkMeters / 75));
}

/**
 * 구글맵 도보 길찾기 URL (API 키 없이 웹/구글맵 앱 바로 실행)
 */
export function buildGoogleMapsDirectionsUrl(
  origin: GeoCoord,
  destination: GeoCoord,
  travelMode: 'walking' | 'transit' | 'driving' = 'walking'
): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lng}&destination=${destination.lat},${destination.lng}&travelmode=${travelMode}`;
}

/**
 * 구글맵 정류장 위치 보기 URL
 */
export function buildGoogleMapsPinUrl(stationName: string, coords?: GeoCoord | null): string {
  if (coords) {
    return `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`파주 ${stationName}`)}`;
}

/**
 * 특정 좌표(내 위치 또는 지도에서 클릭한 목적지)에서 가장 가까운 통근버스 정류장·노선 탐색
 */
export function findNearestShuttleStops(
  target: GeoCoord,
  routes: ShuttleRoute[],
  options: {
    directionFilter: 'all' | '출근' | '퇴근';
    mode: 'my_location' | 'destination';
    limit?: number;
  }
): NearestShuttleMatch[] {
  const { directionFilter, mode, limit = 5 } = options;
  const candidates: NearestShuttleMatch[] = [];

  for (const route of routes) {
    if (directionFilter !== 'all' && route.direction !== directionFilter) continue;

    route.stops.forEach((stop, idx) => {
      const isLast = idx === route.stops.length - 1;
      const isFirst = idx === 0;
      const isCityHall = stop.station.startsWith('파주시청');

      // 내 위치 -> 탑승장 찾기: 출근 노선의 종점(하차 전용)은 제외
      if (mode === 'my_location' && route.direction === '출근' && isLast) return;
      if (mode === 'my_location' && route.direction === '퇴근' && isLast) return;

      // 가고 싶은 곳 -> 하차 노선 찾기: 퇴근 노선의 첫 출발지(파주시청)는 제외
      if (mode === 'destination' && route.direction === '퇴근' && isFirst && isCityHall) return;

      const coords = getShuttleStopCoords(stop.station);
      if (!coords) return;

      const distanceMeters = haversineMeters(target, coords);
      candidates.push({
        route,
        stop,
        stopIndex: idx,
        coords,
        distanceMeters,
        walkMinutes: estimateWalkMinutes(distanceMeters),
      });
    });
  }

  candidates.sort((a, b) => a.distanceMeters - b.distanceMeters);

  // 같은 노선에서는 가장 가까운 정류장 1개만 노출하여 다양한 노선을 한눈에 비교
  const seenRoute = new Set<string>();
  const deduped: NearestShuttleMatch[] = [];
  for (const item of candidates) {
    if (seenRoute.has(item.route.routeId)) continue;
    seenRoute.add(item.route.routeId);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * 파주·일산 권역 내 장소·아파트·역 검색 (OpenStreetMap Nominatim 무료 지오코딩)
 */
export async function searchPajuPlace(rawQuery: string): Promise<PlaceSearchResult[]> {
  const q = rawQuery.trim();
  if (!q) return [];

  const hasRegion = /파주|일산|고양|운정|교하|금촌|문산|대화/.test(q);
  const queries = hasRegion ? [q] : [`파주 ${q}`, q];

  for (const query of queries) {
    const url =
      'https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=kr&viewbox=126.62,38.02,127.05,37.62&bounded=1&q=' +
      encodeURIComponent(query);
    try {
      const res = await fetch(url, {
        headers: { 'Accept-Language': 'ko' },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        display_name: string;
        lat: string;
        lon: string;
      }[];
      if (Array.isArray(data) && data.length > 0) {
        return data.map((item) => {
          const parts = item.display_name.split(',').map((s) => s.trim());
          return {
            name: item.display_name,
            shortName: parts.slice(0, 2).join(' · '),
            lat: Number(item.lat),
            lng: Number(item.lon),
          };
        });
      }
    } catch {
      // 다음 후보 또는 빈 결과 반환
    }
  }

  return [];
}
