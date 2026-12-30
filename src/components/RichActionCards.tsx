import React, { useState, useMemo } from 'react';
import {
  PhoneCall,
  CheckCircle2,
  Circle,
  MapPin,
  CalendarCheck,
  Coins,
  Stethoscope,
  Sparkles,
  Bus,
  Clock,
  Baby,
  HeartHandshake,
  Info,
  Building2,
} from 'lucide-react';
import {
  ChatRichCard,
  ChildcareSupportData,
  FuneralSupportData,
  GeneralWelfareData,
  HealthHospitalItem,
  ShuttleRoute,
  CoreWelfareCategory,
} from '../types/welfare';

// ============================================================================
// 1. 긴급 장례 모드 카드 (차분한 네이비 톤 + 상조 직통 전화 크게 강조 + 체크리스트)
// ============================================================================
const FuneralActionCard: React.FC<{ data: FuneralSupportData }> = ({ data }) => {
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});

  const toggleStep = (idx: number) => {
    setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-slate-700 bg-[#152238] text-slate-100 shadow-lg">
      {/* 상단 위로 헤더 */}
      <div className="border-b border-slate-700/80 bg-[#0F1A2C] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-300/30">
            긴급 장례지원 24시
          </span>
          <span className="text-xs text-slate-300">파주시청 직원·가족 전용</span>
        </div>
        <h4 className="mt-1.5 text-[17px] font-bold text-white">{data.providerName}</h4>
        <p className="mt-1 text-[14px] leading-relaxed text-slate-300">{data.supportSummary}</p>
      </div>

      {/* 핵심 액션: 상조업체 바로 전화 걸기 버튼 (크게 강조) */}
      <div className="space-y-2.5 bg-[#192841] p-4">
        <a
          href={`tel:${data.emergencyPhone.replace(/-/g, '')}`}
          className="flex min-h-[56px] w-full items-center justify-center gap-3 rounded-xl bg-amber-400 px-4 py-3.5 text-slate-950 shadow-md transition active:scale-[0.99] hover:bg-amber-300"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/15">
            <PhoneCall className="h-5 w-5 animate-pulse text-slate-950" />
          </span>
          <div className="text-left">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-800">
              24시간 상조 의전팀장 즉시 출동 요청
            </div>
            <div className="text-[19px] font-extrabold leading-tight tracking-tight">
              바로 전화 걸기 ({data.emergencyPhone})
            </div>
          </div>
        </a>

        <div className="grid grid-cols-2 gap-2">
          <a
            href={`tel:${data.departmentPhone.replace(/-/g, '')}`}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/80 px-3 py-2 text-[13.5px] font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <PhoneCall className="h-4 w-4 text-teal-300" />
            <span>복지팀 ({data.departmentPhone})</span>
          </a>
          <a
            href="tel:0319404222"
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/80 px-3 py-2 text-[13.5px] font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <PhoneCall className="h-4 w-4 text-amber-300" />
            <span>야간·휴일 당직실</span>
          </a>
        </div>
      </div>

      {/* 핵심 지원 내역 요약 */}
      <div className="border-t border-slate-700/70 px-4 py-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-300">
          <HeartHandshake className="h-4 w-4 text-amber-300" />
          <span>파주시청 무상 지원 및 휴가 혜택</span>
        </div>
        <ul className="space-y-1.5 text-[14px] text-slate-200">
          {data.benefits.map((b, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 지금 해야 할 일 인터랙티브 체크리스트 */}
      <div className="border-t border-slate-700/70 bg-[#121D30] px-4 py-3.5">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[14px] font-bold text-white">지금 해야 할 일 체크리스트</span>
          <span className="text-xs text-slate-400">터치하여 완료 표시</span>
        </div>
        <div className="space-y-2">
          {data.checklist.map((item, idx) => {
            const done = Boolean(checkedSteps[idx]);
            return (
              <button
                key={idx}
                type="button"
                onClick={() => toggleStep(idx)}
                className={`flex min-h-[48px] w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                  done
                    ? 'border-slate-700 bg-slate-800/40 opacity-65'
                    : item.urgent
                    ? 'border-amber-400/40 bg-slate-800/90'
                    : 'border-slate-700/80 bg-slate-800/70'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-400" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                )}
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                        item.urgent
                          ? 'bg-amber-400/20 text-amber-200'
                          : 'bg-slate-700 text-slate-300'
                      }`}
                    >
                      {item.step}
                    </span>
                    <span
                      className={`text-[14.5px] font-semibold ${
                        done ? 'line-through text-slate-400' : 'text-white'
                      }`}
                    >
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] leading-snug text-slate-300">{item.detail}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. 건강검진 비교 모드 카드 (상위 2~3개 병원 비교 + 각 병원 예약 전화 버튼)
// ============================================================================
const HealthComparisonCard: React.FC<{ hospitals: HealthHospitalItem[] }> = ({ hospitals }) => {
  return (
    <div className="mt-3 space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#0F4C81]">
          <Stethoscope className="h-4 w-4 text-teal-600" />
          <span>맞춤 협약병원 비교 ({hospitals.length}곳)</span>
        </div>
        <span className="text-xs text-slate-500">예약 시 &ldquo;파주시청 직원&rdquo; 고지</span>
      </div>

      <div className="grid grid-cols-1 gap-3">
        {hospitals.map((h, idx) => {
          const isWeekendOk =
            h.weekendAvailable.includes('가능') || h.weekendAvailable.includes('토요일');
          return (
            <div
              key={`${h.hospitalName}-${idx}`}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:border-teal-300"
            >
              {/* 병원 헤더 */}
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#0F4C81]/5 to-teal-50/50 px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md bg-[#0F4C81] px-2 py-0.5 text-[11px] font-bold text-white">
                      추천 {idx + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                      <MapPin className="h-3 w-3 text-teal-600" />
                      {h.region}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        isWeekendOk
                          ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <CalendarCheck className="h-3 w-3" />
                      {isWeekendOk ? '토요일 검진 가능' : '평일 검진'}
                    </span>
                  </div>
                  <h4 className="mt-1.5 text-[17px] font-bold text-slate-900">{h.hospitalName}</h4>
                </div>
              </div>

              {/* 병원 상세 스펙 */}
              <div className="space-y-2.5 px-4 py-3 text-[14px]">
                <div className="rounded-xl bg-teal-50/60 p-2.5 ring-1 ring-teal-100">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>선택·특화 검사 (내시경/초음파/CT·MRI)</span>
                  </div>
                  <p className="mt-0.5 font-medium text-slate-800">{h.optionalItems}</p>
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-[13.5px] text-slate-700">
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-slate-500">기본 항목</span>
                    <span className="flex-1">{h.basicItems}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="flex w-16 shrink-0 items-center gap-1 font-semibold text-slate-500">
                      <Coins className="h-3.5 w-3.5 text-amber-600" />
                      비용 안내
                    </span>
                    <span className="flex-1 font-semibold text-[#0F4C81]">{h.costInfo}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-slate-500">주말 여부</span>
                    <span className="flex-1">{h.weekendAvailable}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-slate-500">핵심 요약</span>
                    <span className="flex-1 text-slate-800">{h.highlights}</span>
                  </div>
                </div>

                {/* 예약 전화 바로 걸기 버튼 (최소 높이 46px) */}
                <a
                  href={`tel:${h.phone.replace(/[^0-9]/g, '')}`}
                  className="mt-1 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2.5 text-[15px] font-bold text-white shadow-sm transition active:scale-[0.99] hover:bg-[#0c3e6a]"
                >
                  <PhoneCall className="h-4 w-4" />
                  <span>
                    {h.hospitalName} 예약 전화 ({h.phone})
                  </span>
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ============================================================================
// 3. 출산·육아 모드 카드 (출산 전 / 출산 직후 / 복직 전 시기별 신청 체크리스트)
// ============================================================================
const ChildcareChecklistCard: React.FC<{ data: ChildcareSupportData }> = ({ data }) => {
  const [activePhaseIdx, setActivePhaseIdx] = useState<number>(0);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const currentPhase = data.phases[activePhaseIdx] || data.phases[0];
  const totalItems = data.phases.reduce((acc, p) => acc + p.items.length, 0);
  const completedCount = Object.values(checkedIds).filter(Boolean).length;

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-teal-200 bg-white shadow-sm">
      <div className="border-b border-teal-100 bg-gradient-to-r from-teal-50 to-sky-50 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Baby className="h-5 w-5 text-teal-700" />
            <h4 className="text-[16px] font-bold text-slate-900">시기별 출산·육아 신청 체크리스트</h4>
          </div>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-teal-700 ring-1 ring-teal-200">
            {completedCount}/{totalItems} 확인
          </span>
        </div>

        {/* 시기별 탭 (최소 높이 44px 보장) */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-white/80 p-1 ring-1 ring-slate-200">
          {data.phases.map((p, idx) => {
            const active = idx === activePhaseIdx;
            return (
              <button
                key={p.phase}
                type="button"
                onClick={() => setActivePhaseIdx(idx)}
                className={`min-h-[44px] rounded-lg px-2 py-1.5 text-[13.5px] font-bold transition ${
                  active
                    ? 'bg-[#0F4C81] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {p.phase}
              </button>
            );
          })}
        </div>
      </div>

      {currentPhase && (
        <div className="p-4">
          <p className="mb-2.5 text-xs font-semibold text-teal-700">{currentPhase.subtitle}</p>
          <div className="space-y-2.5">
            {currentPhase.items.map((item) => {
              const checked = Boolean(checkedIds[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  className={`flex min-h-[52px] w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                    checked
                      ? 'border-teal-200 bg-teal-50/40'
                      : 'border-slate-200 bg-slate-50/50 hover:border-teal-300'
                  }`}
                >
                  {checked ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-600" />
                  ) : (
                    <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />
                  )}
                  <div className="flex-1">
                    <div
                      className={`text-[15px] font-bold ${
                        checked ? 'text-teal-900 line-through' : 'text-slate-900'
                      }`}
                    >
                      {item.title}
                    </div>
                    <div className="mt-1 inline-block rounded-md bg-teal-100/80 px-2 py-0.5 text-xs font-semibold text-teal-900">
                      {item.benefit}
                    </div>
                    <p className="mt-1 text-[13px] text-slate-600">신청 방법: {item.targetAndHow}</p>
                  </div>
                </button>
              );
            })}
          </div>

          <a
            href={`tel:${data.contactPhone.replace(/[^0-9]/g, '')}`}
            className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-100"
          >
            <PhoneCall className="h-4 w-4 text-[#0F4C81]" />
            <span>직원복지팀 출산·보육 담당 문의 ({data.contactPhone})</span>
          </a>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. 통근 셔틀버스 모드 카드 (정류장 타임라인 + 현재 시각 기준 다음 출발 하이라이트)
// ============================================================================
function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

const ShuttleTimelineCard: React.FC<{
  routes: ShuttleRoute[];
  notice?: string;
  contactPhone?: string;
  boardingStation?: string;
}> = ({ routes, notice, contactPhone, boardingStation }) => {
  const [selectedRouteIdx, setSelectedRouteIdx] = useState<number>(0);
  const [previewMorningMode, setPreviewMorningMode] = useState<boolean>(false);

  const nowInfo = useMemo(() => {
    if (previewMorningMode) {
      return { label: '08:02 (출근 피크 미리보기)', minutes: 8 * 60 + 2, isPreview: true };
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return {
      label: `${hh}:${mm} 현재`,
      minutes: now.getHours() * 60 + now.getMinutes(),
      isPreview: false,
    };
  }, [previewMorningMode]);

  const activeRoute = routes[selectedRouteIdx] || routes[0];
  if (!activeRoute) return null;

  // 현재 시각 이후 가장 먼저 출발하는 정류장 인덱스 찾기 (종점 하차 제외)
  const boardIdx = boardingStation
    ? activeRoute.stops.findIndex((s) => s.station === boardingStation)
    : -1;
  const nextStopIdx =
    boardIdx >= 0
      ? parseMinutes(activeRoute.stops[boardIdx].time) >= nowInfo.minutes
        ? boardIdx
        : -1
      : activeRoute.stops.findIndex((stop, idx) => {
          const isLastArrival =
            idx === activeRoute.stops.length - 1 && stop.landmark.includes('도착');
          if (isLastArrival) return false;
          const mins = parseMinutes(stop.time);
          return mins >= nowInfo.minutes;
        });

  const allFinishedToday = nextStopIdx === -1;

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-r from-[#0F4C81] to-[#1565A8] px-4 py-3.5 text-white">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bus className="h-5 w-5 text-teal-300" />
            <h4 className="text-[16px] font-bold">통근 셔틀버스 실시간 타임라인</h4>
          </div>
          <button
            type="button"
            onClick={() => setPreviewMorningMode((v) => !v)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs transition hover:bg-white/25"
          >
            <Clock className="h-3.5 w-3.5 text-teal-200" />
            <span>{nowInfo.label}</span>
            <span className="ml-0.5 underline opacity-90">
              {previewMorningMode ? '(현재시각 복귀)' : '(08:02 체험)'}
            </span>
          </button>
        </div>

        {/* 노선 선택 버튼 탭 */}
        {routes.length > 1 && (
          <div className="no-scrollbar mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
            {routes.map((route, idx) => {
              const selected = idx === selectedRouteIdx;
              return (
                <button
                  key={route.routeId}
                  type="button"
                  onClick={() => setSelectedRouteIdx(idx)}
                  className={`min-h-[44px] shrink-0 rounded-xl px-3 py-2 text-[13px] font-bold transition ${
                    selected
                      ? 'bg-white text-[#0F4C81] shadow-xs'
                      : 'bg-white/15 text-white/90 hover:bg-white/25'
                  }`}
                >
                  [{route.direction}] {route.routeName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 차량 정보 및 운행 상태 배너 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs">
        <span className="font-medium text-slate-600">{activeRoute.vehicleInfo}</span>
        {allFinishedToday ? (
          <span className="rounded-full bg-slate-200 px-2.5 py-0.5 font-semibold text-slate-700">
            금일 운행 종료 · 내일 첫차 {activeRoute.stops[0]?.time}
          </span>
        ) : (
          <span className="rounded-full bg-teal-100 px-2.5 py-0.5 font-bold text-teal-800">
            다음 출발: {activeRoute.stops[nextStopIdx]?.station} ({activeRoute.stops[nextStopIdx]?.time})
          </span>
        )}
      </div>

      {/* 정류장별 세로 타임라인 */}
      <div className="px-4 py-4">
        <div className="relative space-y-0">
          {activeRoute.stops.map((stop, idx) => {
            const isNext = idx === nextStopIdx;
            const stopMins = parseMinutes(stop.time);
            const isPassed = !allFinishedToday ? idx < nextStopIdx : stopMins < nowInfo.minutes;
            const diffMins = stopMins - nowInfo.minutes;

            return (
              <div key={`${stop.station}-${idx}`} className="relative flex gap-3 pb-4 last:pb-0">
                {/* 세로 연결선 */}
                {idx < activeRoute.stops.length - 1 && (
                  <div
                    className={`absolute top-5 left-[11px] h-full w-0.5 ${
                      isPassed ? 'bg-slate-200' : 'bg-teal-200'
                    }`}
                  />
                )}

                {/* 타임라인 노드 점 */}
                <div className="relative z-10 mt-1 flex h-6 w-6 shrink-0 items-center justify-center">
                  {isNext ? (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-600 text-white ring-4 ring-teal-100">
                      <Bus className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <span
                      className={`h-3 w-3 rounded-full border-2 ${
                        isPassed
                          ? 'border-slate-300 bg-slate-200'
                          : 'border-teal-600 bg-white'
                      }`}
                    />
                  )}
                </div>

                {/* 정류장 카드 */}
                <div
                  className={`flex-1 rounded-xl border px-3.5 py-2.5 transition ${
                    isNext
                      ? 'border-teal-500 bg-teal-50/70 shadow-xs'
                      : isPassed
                      ? 'border-slate-100 bg-slate-50/60 opacity-65'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-[16px] font-extrabold ${
                          isNext ? 'text-teal-800' : 'text-slate-900'
                        }`}
                      >
                        {stop.time}
                      </span>
                      <span className="text-[15px] font-bold text-slate-900">{stop.station}</span>
                      {boardingStation === stop.station && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                          내 탑승 위치
                        </span>
                      )}
                    </div>

                    {isNext && (
                      <span className="inline-flex items-center rounded-full bg-teal-600 px-2.5 py-0.5 text-[11.5px] font-bold text-white">
                        {diffMins === 0
                          ? '지금 출발'
                          : diffMins <= 60
                          ? `다음 출발 · ${diffMins}분 후`
                          : '다음 출발 예정'}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[13px] text-slate-600">{stop.landmark}</p>
                </div>
              </div>
            );
          })}
        </div>

        {notice && (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C81]" />
            <span>{notice}</span>
          </div>
        )}

        {contactPhone && (
          <a
            href={`tel:${contactPhone.replace(/[^0-9]/g, '')}`}
            className="mt-2.5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13.5px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <PhoneCall className="h-4 w-4 text-[#0F4C81]" />
            <span>차량관리팀 운행 문의 ({contactPhone})</span>
          </a>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 5. 독감 예방접종 · 휴양시설 일반 리치 요약 카드
// ============================================================================
const GeneralSummaryCard: React.FC<{
  title: string;
  category: CoreWelfareCategory;
  data: GeneralWelfareData;
}> = ({ title, category, data }) => {
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 bg-gradient-to-r from-[#0F4C81]/5 to-teal-50/70 px-4 py-3">
        <span className="inline-flex items-center rounded-full bg-teal-600/10 px-2.5 py-0.5 text-xs font-bold text-teal-800">
          {data.badge}
        </span>
        <h4 className="mt-1 text-[16px] font-bold text-slate-900">{title}</h4>
        {data.portalName && (
          <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-[#0F4C81]">
            <Building2 className="h-3.5 w-3.5" />
            <span>{data.portalName}</span>
          </p>
        )}
      </div>

      <div className="divide-y divide-slate-100 px-4 py-2">
        {data.keyPoints.map((kp, idx) => (
          <div key={idx} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:gap-3">
            <span className="w-28 shrink-0 text-[13px] font-bold text-slate-500">{kp.label}</span>
            <span className="flex-1 text-[14.5px] font-medium text-slate-900">{kp.value}</span>
          </div>
        ))}
      </div>

      {data.contactPhone && (
        <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5">
          <a
            href={`tel:${data.contactPhone.replace(/[^0-9]/g, '')}`}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2 text-[14.5px] font-bold text-white transition hover:bg-[#0c3e6a]"
          >
            <PhoneCall className="h-4 w-4" />
            <span>
              {category} 담당자 전화 문의 ({data.contactPhone})
            </span>
          </a>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 통합 상황별 리치 카드 렌더러
// ============================================================================
export const RichCardRenderer: React.FC<{ richCard?: ChatRichCard }> = ({ richCard }) => {
  if (!richCard || richCard.cardType === 'none') return null;

  if (richCard.cardType === 'funeral' && richCard.funeral) {
    return <FuneralActionCard data={richCard.funeral} />;
  }
  if (richCard.cardType === 'health_checkup' && richCard.hospitals && richCard.hospitals.length > 0) {
    return <HealthComparisonCard hospitals={richCard.hospitals} />;
  }
  if (richCard.cardType === 'childcare' && richCard.childcare) {
    return <ChildcareChecklistCard data={richCard.childcare} />;
  }
  if (richCard.cardType === 'shuttle' && richCard.shuttle) {
    return (
      <ShuttleTimelineCard
        routes={richCard.shuttle.routes}
        notice={richCard.shuttle.notice}
        contactPhone={richCard.shuttle.contactPhone}
        boardingStation={richCard.shuttle.boardingStation}
      />
    );
  }
  if (richCard.cardType === 'general' && richCard.general) {
    return (
      <GeneralSummaryCard
        title={richCard.general.title}
        category={richCard.general.category}
        data={richCard.general.data}
      />
    );
  }
  return null;
};
