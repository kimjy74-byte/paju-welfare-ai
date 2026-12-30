import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Bus,
  ChevronDown,
  ChevronUp,
  Crosshair,
  ExternalLink,
  Footprints,
  Info,
  Loader2,
  MapPin,
  Navigation,
  PhoneCall,
  Search,
  Target,
  X,
} from 'lucide-react';
import { ShuttleRoute } from '../types/welfare';
import {
  GeoCoord,
  PAJU_DEFAULT_CENTER,
  getShuttleStopCoords,
} from '../data/shuttleStopCoords';
import {
  NearestShuttleMatch,
  PlaceSearchResult,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsPinUrl,
  findNearestShuttleStops,
  formatDistance,
  searchPajuPlace,
} from '../services/shuttleGeo';

interface ShuttleMapFinderProps {
  routes: ShuttleRoute[];
  notice?: string;
  contactPhone?: string;
  defaultMode?: 'my_location' | 'destination';
  initialQuery?: string;
}

interface SelectedPoint extends GeoCoord {
  label: string;
}

function extractBusStopNo(landmark: string): string | null {
  return landmark.match(/정류장 번호\s*(\d+)/)?.[1] || null;
}

export const ShuttleMapFinder: React.FC<ShuttleMapFinderProps> = ({
  routes,
  notice,
  contactPhone,
  defaultMode = 'my_location',
  initialQuery = '',
}) => {
  const [mode, setMode] = useState<'my_location' | 'destination'>(defaultMode);
  const [directionFilter, setDirectionFilter] = useState<'all' | '출근' | '퇴근'>(
    defaultMode === 'my_location' ? '출근' : 'all'
  );
  const [selectedPoint, setSelectedPoint] = useState<SelectedPoint | null>(null);
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [expandedRouteId, setExpandedRouteId] = useState<string | null>(null);

  // GPS 상태
  const [gpsLoading, setGpsLoading] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string>('');

  // 장소 검색 상태
  const [searchInput, setSearchInput] = useState<string>(initialQuery);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [searchError, setSearchError] = useState<string>('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);

  // Leaflet refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const stopsLayerRef = useRef<L.LayerGroup | null>(null);
  const overlayLayerRef = useRef<L.LayerGroup | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // 선택 지점 기준 가장 가까운 통근버스 노선·정류장 계산
  const matches: NearestShuttleMatch[] = useMemo(() => {
    if (!selectedPoint) return [];
    return findNearestShuttleStops(selectedPoint, routes, {
      directionFilter,
      mode,
      limit: 4,
    });
  }, [selectedPoint, routes, directionFilter, mode]);

  const highlightedMatch = matches[activeMatchIdx] || matches[0] || null;

  // 초기 검색어가 전달된 경우 자동 검색 실행
  useEffect(() => {
    if (!initialQuery.trim()) return;
    let cancelled = false;
    (async () => {
      setSearchLoading(true);
      const found = await searchPajuPlace(initialQuery);
      if (cancelled) return;
      setSearchLoading(false);
      if (found.length > 0) {
        const top = found[0];
        setSelectedPoint({ lat: top.lat, lng: top.lng, label: top.shortName });
        setActiveMatchIdx(0);
        if (found.length > 1) setSearchResults(found);
      } else {
        setSearchError(`'${initialQuery}' 위치를 지도에서 찾지 못했습니다. 지도에서 직접 클릭해 주세요.`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialQuery]);

  // Leaflet 지도 최초 1회 초기화
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [PAJU_DEFAULT_CENTER.lat, PAJU_DEFAULT_CENTER.lng],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    stopsLayerRef.current = L.layerGroup().addTo(map);
    overlayLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      setGpsError('');
      setSearchError('');
      setSearchResults([]);
      setActiveMatchIdx(0);
      setSelectedPoint({
        lat,
        lng,
        label:
          modeRef.current === 'my_location'
            ? '지도에서 선택한 내 위치'
            : '지도에서 선택한 목적지',
      });
    });

    mapInstanceRef.current = map;

    // 모바일/애니메이션 렌더 직후 타일 크기 보정
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 220);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
      stopsLayerRef.current = null;
      overlayLayerRef.current = null;
    };
  }, []);

  // 전체 정류장 마커 갱신 (방향 필터 변경 시)
  useEffect(() => {
    const stopsLayer = stopsLayerRef.current;
    if (!stopsLayer) return;
    stopsLayer.clearLayers();

    const uniqueStops = new Map<
      string,
      {
        station: string;
        coords: GeoCoord;
        directions: Set<'출근' | '퇴근'>;
        stopNumbers: Set<string>;
        routeNames: string[];
      }
    >();

    for (const r of routes) {
      if (directionFilter !== 'all' && r.direction !== directionFilter) continue;
      for (const s of r.stops) {
        const coords = getShuttleStopCoords(s.station);
        if (!coords) continue;
        const stopNo = extractBusStopNo(s.landmark);
        const key = `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`;
        const existing = uniqueStops.get(key);
        if (existing) {
          existing.directions.add(r.direction);
          if (stopNo) existing.stopNumbers.add(stopNo);
          if (!existing.routeNames.includes(r.routeName)) {
            existing.routeNames.push(`${r.routeName} (${s.time})`);
          }
        } else {
          uniqueStops.set(key, {
            station: s.station,
            coords,
            directions: new Set([r.direction]),
            stopNumbers: new Set(stopNo ? [stopNo] : []),
            routeNames: [`${r.routeName} (${s.time})`],
          });
        }
      }
    }

    uniqueStops.forEach((info) => {
      const isPmOnly = info.directions.size === 1 && info.directions.has('퇴근');
      const stopNoList = Array.from(info.stopNumbers);
      const isApt = /단지|아파트|자이|푸르지오|풍경채|데시앙|수자인|휴튼|아이파크|벽산|롯데|중흥|대방|아너스|뜨란채/.test(
        info.station
      );
      const badgeLabel =
        stopNoList.length > 0
          ? `🚌 ${info.station} [승강장 ${stopNoList.join('/')}]`
          : isApt && !info.station.includes('정문') && !info.station.includes('게이트')
          ? `🏢 ${info.station} (정문 도로변)`
          : info.station;

      const marker = L.circleMarker([info.coords.lat, info.coords.lng], {
        radius: stopNoList.length > 0 ? 6.5 : 5.5,
        color: '#ffffff',
        weight: 1.5,
        fillColor: isPmOnly ? '#0d9488' : '#0F4C81',
        fillOpacity: 0.9,
      });
      marker.bindTooltip(badgeLabel, {
        direction: 'top',
        offset: [0, -4],
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setActiveMatchIdx(0);
        setSelectedPoint({
          lat: info.coords.lat,
          lng: info.coords.lng,
          label:
            stopNoList.length > 0
              ? `${info.station} (승강장 ${stopNoList[0]})`
              : `${info.station} 인근`,
        });
      });
      marker.addTo(stopsLayer);
    });
  }, [routes, directionFilter]);

  // 선택 지점 핀 + 가장 가까운 정류장 하이라이트 + 도보 연결선 갱신
  useEffect(() => {
    const map = mapInstanceRef.current;
    const overlay = overlayLayerRef.current;
    if (!map || !overlay) return;
    overlay.clearLayers();

    if (!selectedPoint) return;

    const pinColor = mode === 'my_location' ? '#2563eb' : '#e11d48';
    const pinBadge = mode === 'my_location' ? '내 위치' : '목적지';

    const userIcon = L.divIcon({
      className: '',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${pinColor};color:#fff;font-size:11px;font-weight:800;padding:2px 7px;border-radius:9999px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.28);border:2px solid #fff;">${pinBadge}</div>
        <div style="width:12px;height:12px;background:${pinColor};border:2.5px solid #fff;border-radius:9999px;margin-top:2px;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></div>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker([selectedPoint.lat, selectedPoint.lng], { icon: userIcon, zIndexOffset: 500 }).addTo(
      overlay
    );

    if (highlightedMatch) {
      const stopCoords = highlightedMatch.coords;

      // 선택 지점 <-> 최근접 정류장 도보 직선 점선
      L.polyline(
        [
          [selectedPoint.lat, selectedPoint.lng],
          [stopCoords.lat, stopCoords.lng],
        ],
        {
          color: '#0d9488',
          weight: 3.5,
          dashArray: '6, 8',
          opacity: 0.9,
        }
      ).addTo(overlay);

      // 최근접 정류장 강조 핀 (승강장 번호가 있으면 함께 표시)
      const nearestStopNo = extractBusStopNo(highlightedMatch.stop.landmark);
      const nearestLabel = nearestStopNo
        ? `🚌 ${highlightedMatch.stop.station} (${nearestStopNo})`
        : `🚌 ${highlightedMatch.stop.station}`;
      const stopIcon = L.divIcon({
        className: '',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
          <div style="background:#0d9488;color:#fff;font-size:11px;font-weight:800;padding:2px 8px;border-radius:9999px;white-space:nowrap;box-shadow:0 2px 8px rgba(13,148,136,0.45);border:2px solid #fff;">${nearestLabel}</div>
          <div style="width:14px;height:14px;background:#0d9488;border:3px solid #fff;border-radius:9999px;margin-top:2px;box-shadow:0 0 0 4px rgba(13,148,136,0.28);"></div>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([stopCoords.lat, stopCoords.lng], { icon: stopIcon, zIndexOffset: 450 }).addTo(
        overlay
      );

      const bounds = L.latLngBounds([
        [selectedPoint.lat, selectedPoint.lng],
        [stopCoords.lat, stopCoords.lng],
      ]);
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 16 });
    } else {
      map.setView([selectedPoint.lat, selectedPoint.lng], 15);
    }
  }, [selectedPoint, highlightedMatch, mode]);

  // 현재 GPS 위치 가져오기
  const handleLocateMe = () => {
    setGpsError('');
    setSearchError('');
    if (!navigator.geolocation) {
      setGpsError('이 브라우저에서는 위치 정보(GPS)를 지원하지 않습니다. 지도를 직접 클릭해 주세요.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        setMode('my_location');
        setActiveMatchIdx(0);
        setSelectedPoint({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: '내 현재 위치 (GPS)',
        });
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('위치 권한이 거부되었습니다. 브라우저 위치 권한을 허용하거나 지도에서 직접 클릭해 주세요.');
        } else {
          setGpsError('현재 위치를 가져오지 못했습니다. 아래 지도에서 위치를 직접 클릭하거나 장소를 검색해 주세요.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  // 장소·아파트 검색
  const handlePlaceSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = searchInput.trim();
    if (!q || searchLoading) return;
    setSearchError('');
    setGpsError('');
    setSearchLoading(true);
    const found = await searchPajuPlace(q);
    setSearchLoading(false);
    if (found.length === 0) {
      setSearchResults([]);
      setSearchError(`'${q}' 위치를 찾지 못했습니다. 지도에서 직접 콕 클릭해 주세요!`);
      return;
    }
    if (found.length === 1) {
      setSearchResults([]);
      setActiveMatchIdx(0);
      setSelectedPoint({ lat: found[0].lat, lng: found[0].lng, label: found[0].shortName });
    } else {
      setSearchResults(found);
      setActiveMatchIdx(0);
      setSelectedPoint({ lat: found[0].lat, lng: found[0].lng, label: found[0].shortName });
    }
  };

  const handleSwitchMode = (nextMode: 'my_location' | 'destination') => {
    setMode(nextMode);
    setActiveMatchIdx(0);
    if (nextMode === 'my_location' && directionFilter === 'all') {
      setDirectionFilter('출근');
    } else if (nextMode === 'destination' && directionFilter === '출근') {
      setDirectionFilter('all');
    }
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 상단 헤더 */}
      <div className="border-b border-slate-100 bg-gradient-to-r from-[#0F4C81] to-[#1565A8] px-4 py-3 text-white">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bus className="h-5 w-5 text-teal-300" />
            <h4 className="text-[15.5px] font-bold">통근버스 지도 · 구글맵 연동 찾기</h4>
          </div>
          <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">
            21개 노선 전체
          </span>
        </div>

        {/* 2가지 모드 전환 탭 */}
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-white/15 p-1">
          <button
            type="button"
            onClick={() => handleSwitchMode('my_location')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-bold transition ${
              mode === 'my_location'
                ? 'bg-white text-[#0F4C81] shadow-xs'
                : 'text-white/90 hover:bg-white/10'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5 shrink-0" />
            <span>내 위치 → 탑승장</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('destination')}
            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-bold transition ${
              mode === 'destination'
                ? 'bg-white text-[#0F4C81] shadow-xs'
                : 'text-white/90 hover:bg-white/10'
            }`}
          >
            <Target className="h-3.5 w-3.5 shrink-0" />
            <span>가고 싶은 곳 → 노선</span>
          </button>
        </div>
      </div>

      {/* 조작 영역: GPS 버튼 / 목적지 검색 / 출퇴근 필터 */}
      <div className="space-y-2.5 border-b border-slate-100 bg-slate-50/70 p-3">
        {mode === 'my_location' ? (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={gpsLoading}
              onClick={handleLocateMe}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2 text-[14px] font-bold text-white shadow-xs transition hover:bg-[#0c3e6a] active:scale-[0.99] disabled:opacity-65"
            >
              {gpsLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>현재 위치(GPS)를 확인하고 있습니다...</span>
                </>
              ) : (
                <>
                  <Navigation className="h-4 w-4 text-teal-300" />
                  <span>내 현재 위치로 가장 가까운 탑승장 찾기</span>
                </>
              )}
            </button>
            <p className="text-center text-[11.5px] text-slate-500">
              또는 아래 지도에서 출발 위치를 직접 콕 클릭하셔도 됩니다.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <form onSubmit={handlePlaceSearch} className="flex gap-1.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="가고 싶은 아파트·동네·역 검색 (예: 신동아아파트, 야당역)"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white py-2 pr-8 pl-9 text-[13.5px] text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none"
                />
                {searchInput && (
                  <button
                    type="button"
                    aria-label="검색어 지우기"
                    onClick={() => {
                      setSearchInput('');
                      setSearchResults([]);
                      setSearchError('');
                    }}
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={!searchInput.trim() || searchLoading}
                className="flex min-h-[42px] shrink-0 items-center justify-center rounded-xl bg-[#0F4C81] px-3.5 text-[13.5px] font-bold text-white hover:bg-[#0c3e6a] disabled:bg-slate-300"
              >
                {searchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : '찾기'}
              </button>
            </form>

            {searchResults.length > 1 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {searchResults.map((r, i) => (
                  <button
                    key={`${r.lat}-${r.lng}-${i}`}
                    type="button"
                    onClick={() => {
                      setActiveMatchIdx(0);
                      setSelectedPoint({ lat: r.lat, lng: r.lng, label: r.shortName });
                      setSearchResults([]);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-[#0F4C81] hover:text-[#0F4C81]"
                  >
                    📍 {r.shortName}
                  </button>
                ))}
              </div>
            )}

            <p className="text-center text-[11.5px] text-slate-600">
              🎯 <strong>지도에서 가고 싶은 곳을 직접 콕 클릭(터치)</strong>하시면 가장 가깝게 가는 노선을 찾아드려요!
            </p>
          </div>
        )}

        {(gpsError || searchError) && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            {gpsError || searchError}
          </div>
        )}

        {/* 출근 / 퇴근 / 전체 필터 */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { value: 'all', label: '출·퇴근 전체' },
                { value: '출근', label: '출근 노선' },
                { value: '퇴근', label: '퇴근 노선' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setDirectionFilter(opt.value);
                  setActiveMatchIdx(0);
                }}
                className={`min-h-[32px] rounded-full px-3 py-1 text-xs font-bold transition ${
                  directionFilter === opt.value
                    ? 'bg-teal-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="hidden items-center gap-2 text-[11px] text-slate-500 sm:flex">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-[#0F4C81]" />
              출근 정류장
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
              퇴근 정류장
            </span>
          </div>
        </div>
      </div>

      {/* 인터랙티브 지도 영역 */}
      <div className="relative">
        <div ref={mapContainerRef} className="z-0 h-[300px] w-full sm:h-[340px]" />
        {!selectedPoint && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[400] flex justify-center">
            <span className="rounded-full bg-slate-900/80 px-3.5 py-1.5 text-xs font-bold text-white shadow-md backdrop-blur-xs">
              {mode === 'my_location'
                ? '👆 위 GPS 버튼을 누르거나 지도에서 내 위치를 클릭하세요'
                : '👆 지도에서 가고 싶은 곳을 콕 클릭(터치)해 보세요'}
            </span>
          </div>
        )}
      </div>

      {/* 선택 지점 기준 최근접 노선 결과 */}
      <div className="p-3.5">
        {selectedPoint ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-900">
                <MapPin
                  className={`h-4 w-4 ${
                    mode === 'my_location' ? 'text-blue-600' : 'text-rose-600'
                  }`}
                />
                <span>
                  {selectedPoint.label} 기준{' '}
                  {mode === 'my_location' ? '가장 가까운 탑승장' : '가장 가깝게 가는 노선'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPoint(null)}
                className="text-xs font-semibold text-slate-400 hover:text-slate-600"
              >
                위치 지우기
              </button>
            </div>

            {matches.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
                선택한 조건에 맞는 노선이 없습니다. 상단 필터를 &lsquo;출·퇴근 전체&rsquo;로 바꿔 보세요.
              </div>
            ) : (
              <div className="space-y-2.5">
                {matches.map((m, idx) => {
                  const isHighlighted = idx === activeMatchIdx;
                  const isExpanded = expandedRouteId === `${m.route.routeId}-${m.stop.station}`;
                  const driverPhone = m.route.vehicleInfo.match(/010-\d{3,4}-\d{4}/)?.[0];

                  // 구글맵 도보 길찾기: 내 위치->정류장 OR 정류장->목적지
                  const directionsUrl =
                    mode === 'my_location'
                      ? buildGoogleMapsDirectionsUrl(selectedPoint, m.coords, 'walking')
                      : buildGoogleMapsDirectionsUrl(m.coords, selectedPoint, 'walking');
                  const pinUrl = buildGoogleMapsPinUrl(m.stop.station, m.coords);

                  return (
                    <div
                      key={`${m.route.routeId}-${m.stop.station}`}
                      onClick={() => setActiveMatchIdx(idx)}
                      className={`cursor-pointer overflow-hidden rounded-xl border transition ${
                        isHighlighted
                          ? 'border-teal-500 bg-teal-50/40 ring-1 ring-teal-500/25'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="p-3">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                                idx === 0
                                  ? 'bg-teal-600 text-white'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {idx === 0 ? '가장 가까움' : `${idx + 1}순위`}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                m.route.direction === '출근'
                                  ? 'bg-[#0F4C81]/10 text-[#0F4C81]'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {m.route.direction}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11.5px] font-bold text-teal-800 ring-1 ring-teal-200">
                              <Footprints className="h-3 w-3" />
                              {formatDistance(m.distanceMeters)} · 도보 약 {m.walkMinutes}분
                            </span>
                          </div>
                          <span className="font-mono text-[15px] font-extrabold text-[#0F4C81]">
                            {m.stop.time}
                          </span>
                        </div>

                        <div className="mt-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[15px] font-bold text-slate-900">
                              {m.stop.station}
                            </span>
                            {extractBusStopNo(m.stop.landmark) && (
                              <span className="rounded-md bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#0F4C81] ring-1 ring-sky-200">
                                승강장 {extractBusStopNo(m.stop.landmark)}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[12.5px] font-medium text-slate-600">
                            {m.route.routeName}
                          </div>
                          <div className="mt-0.5 text-[12px] text-slate-500">
                            {m.stop.landmark} · {m.route.vehicleInfo}
                          </div>
                        </div>

                        {/* 구글맵 연동 + 기사님 전화 + 전체 시간표 버튼 */}
                        <div
                          className="mt-2.5 flex flex-wrap gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={directionsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:bg-[#0c3e6a]"
                          >
                            <Navigation className="h-3.5 w-3.5 text-teal-300" />
                            <span>
                              {mode === 'my_location'
                                ? '구글맵 도보 길찾기'
                                : '구글맵 하차→목적지 길찾기'}
                            </span>
                            <ExternalLink className="h-3 w-3 opacity-80" />
                          </a>

                          <a
                            href={pinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12.5px] font-bold text-slate-700 hover:bg-slate-50"
                          >
                            <MapPin className="h-3.5 w-3.5 text-teal-600" />
                            <span>구글맵</span>
                          </a>

                          {driverPhone && (
                            <a
                              href={`tel:${driverPhone.replace(/[^0-9]/g, '')}`}
                              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12.5px] font-bold text-slate-700 hover:bg-slate-50"
                            >
                              <PhoneCall className="h-3.5 w-3.5 text-[#0F4C81]" />
                              <span>기사님</span>
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRouteId(
                                isExpanded ? null : `${m.route.routeId}-${m.stop.station}`
                              )
                            }
                            className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] font-bold text-slate-600 hover:bg-slate-100"
                          >
                            <span>전체 시간표</span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* 노선 전체 정류장 시간표 펼침 */}
                      {isExpanded && (
                        <div
                          className="border-t border-slate-200 bg-slate-50/90 px-3 py-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="space-y-1 text-[12.5px]">
                            {m.route.stops.map((s, si) => {
                              const isTarget = s.station === m.stop.station;
                              return (
                                <div
                                  key={`${s.station}-${si}`}
                                  className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                                    isTarget
                                      ? 'bg-teal-100/80 font-bold text-teal-900'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold text-[#0F4C81]">
                                      {s.time}
                                    </span>
                                    <span>{s.station}</span>
                                    {isTarget && (
                                      <span className="rounded bg-teal-600 px-1.5 py-0.5 text-[10px] text-white">
                                        {mode === 'my_location' ? '탑승 추천' : '하차 추천'}
                                      </span>
                                    )}
                                  </div>
                                  <a
                                    href={buildGoogleMapsPinUrl(
                                      s.station,
                                      getShuttleStopCoords(s.station)
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[11px] font-semibold text-[#0F4C81] hover:underline"
                                  >
                                    지도
                                  </a>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 p-3 text-center text-[13px] text-slate-600">
            {mode === 'my_location' ? (
              <>
                상단의 <strong>내 현재 위치로 찾기</strong> 버튼을 누르거나 지도에서 위치를 클릭하면,
                가장 가까운 탑승장과 <strong>구글맵 도보 길찾기</strong>를 바로 안내해 드립니다.
              </>
            ) : (
              <>
                지도에서 <strong>가고 싶은 곳을 클릭</strong>하거나 위 검색창에 아파트·장소명을 입력하면,
                가장 가깝게 가는 통근버스 노선과 <strong>구글맵 하차 후 도보 길찾기</strong>를 바로 안내해 드립니다.
              </>
            )}
          </div>
        )}

        {notice && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 p-2.5 text-[11.5px] text-slate-600">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            <span>{notice}</span>
          </div>
        )}

        {contactPhone && (
          <a
            href={`tel:${contactPhone.replace(/[^0-9]/g, '')}`}
            className="mt-2 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <PhoneCall className="h-3.5 w-3.5 text-[#0F4C81]" />
            <span>차량관리팀 운행 문의 ({contactPhone})</span>
          </a>
        )}
      </div>
    </div>
  );
};
