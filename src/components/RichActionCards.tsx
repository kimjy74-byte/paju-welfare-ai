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
  Table2,
  LayoutGrid,
  Check,
  ChevronDown,
  ChevronUp,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  ChatRichCard,
  ChildcareSupportData,
  FuneralSupportData,
  GeneralWelfareData,
  HealthFilterCardData,
  HealthFilterSelection,
  HealthHospitalItem,
  ShuttleRoute,
  CoreWelfareCategory,
} from '../types/welfare';
import {
  HEALTH_EXAM_OPTIONS,
  HEALTH_REGION_OPTIONS,
  HEALTH_WEEKEND_OPTIONS,
} from '../services/scenarioEngine';
import { getShuttleStopCoords } from '../data/shuttleStopCoords';
import { buildGoogleMapsPinUrl } from '../services/shuttleGeo';
import { ShuttleMapFinder } from './ShuttleMapFinder';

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
// 2-A. 건강검진 1단계 통합 조건 선택 카드 (지역 · 희망 검사 · 토요일 여부 한 번에 클릭)
// ============================================================================
const HealthFilterCard: React.FC<{
  data: HealthFilterCardData;
  isInteractive?: boolean;
  onSubmit?: (selection: HealthFilterSelection) => void;
  onCompareAll?: () => void;
}> = ({ data, isInteractive = true, onSubmit, onCompareAll }) => {
  const [region, setRegion] = useState<string>(data.initialRegion || '');
  const [exam, setExam] = useState<string>(data.initialExam || '');
  const [customExamText, setCustomExamText] = useState<string>(data.initialCustomExamText || '');
  const [weekend, setWeekend] = useState<string>(data.initialWeekend || '');
  const [submitted, setSubmitted] = useState<boolean>(false);

  const hasExam = Boolean(exam || customExamText.trim());
  const selectedCount = (region ? 1 : 0) + (hasExam ? 1 : 0) + (weekend ? 1 : 0);
  const disabled = !isInteractive || submitted;

  const handleSubmit = () => {
    if (disabled || selectedCount === 0 || !onSubmit) return;
    setSubmitted(true);
    onSubmit({
      region: region || 'any',
      exam: customExamText.trim() ? 'custom' : exam || 'none',
      customExamText: customExamText.trim() || undefined,
      weekend: weekend || 'weekday',
    });
  };

  return (
    <div
      className={`mt-3 overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
        submitted ? 'border-teal-200 opacity-90' : 'border-slate-200'
      }`}
    >
      {/* 상단 헤더 */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#0F4C81]/5 to-teal-50/70 px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#0F4C81]" />
          <h4 className="text-[15px] font-bold text-slate-900">건강검진 조건 3가지 한 번에 선택</h4>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
            selectedCount === 3 || submitted
              ? 'bg-teal-600 text-white'
              : 'bg-white text-[#0F4C81] ring-1 ring-[#0F4C81]/20'
          }`}
        >
          {submitted ? '선택 완료' : `${selectedCount}/3 선택`}
        </span>
      </div>

      <div className="space-y-4 p-4">
        {/* 1. 지역 선택 */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-800">
              <MapPin className="h-4 w-4 text-teal-600" />
              <span>1. 어느 지역 병원이 편하세요?</span>
            </span>
            {region && <CheckCircle2 className="h-4 w-4 text-teal-600" />}
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {HEALTH_REGION_OPTIONS.map((opt) => {
              const active = region === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => setRegion(opt.value)}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-2 text-[13.5px] font-bold transition active:scale-[0.98] disabled:cursor-default ${
                    active
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-[#0F4C81]/40 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. 희망 검사 / 질환 */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-800">
              <Sparkles className="h-4 w-4 text-teal-600" />
              <span>2. 어떤 검사나 질환 위주로 찾으시나요?</span>
            </span>
            {hasExam && <CheckCircle2 className="h-4 w-4 text-teal-600" />}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {HEALTH_EXAM_OPTIONS.map((opt) => {
              const active = !customExamText.trim() && exam === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setExam(opt.value);
                    setCustomExamText('');
                  }}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-left text-[13.5px] font-bold transition active:scale-[0.98] disabled:cursor-default ${
                    active
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-[#0F4C81]/40 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <div className="relative mt-2">
            <input
              type="text"
              value={customExamText}
              disabled={disabled}
              onChange={(e) => {
                setCustomExamText(e.target.value);
                if (e.target.value.trim()) setExam('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              placeholder="또는 질환·검사 직접 입력 (예: 유방암, 폐질환, 갑상선, 척추CT)"
              className={`min-h-[42px] w-full rounded-xl border px-3.5 py-2 pr-9 text-[13.5px] transition focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 disabled:bg-slate-50 disabled:text-slate-500 ${
                customExamText.trim()
                  ? 'border-[#0F4C81] bg-[#0F4C81]/5 font-semibold text-slate-900'
                  : 'border-slate-200 bg-white text-slate-800 placeholder:text-slate-400 focus:border-[#0F4C81]'
              }`}
            />
            {customExamText && !disabled && (
              <button
                type="button"
                aria-label="직접 입력 지우기"
                onClick={() => setCustomExamText('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* 3. 토요일 검진 여부 */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-slate-800">
              <CalendarCheck className="h-4 w-4 text-teal-600" />
              <span>3. 토요일 검진이 꼭 필요하신가요?</span>
            </span>
            {weekend && <CheckCircle2 className="h-4 w-4 text-teal-600" />}
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {HEALTH_WEEKEND_OPTIONS.map((opt) => {
              const active = weekend === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={disabled}
                  onClick={() => setWeekend(opt.value)}
                  className={`min-h-[42px] rounded-xl border px-3 py-2 text-[13.5px] font-bold transition active:scale-[0.98] disabled:cursor-default ${
                    active
                      ? 'border-[#0F4C81] bg-[#0F4C81] text-white shadow-xs'
                      : 'border-slate-200 bg-slate-50/80 text-slate-700 hover:border-[#0F4C81]/40 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 제출 & 전체 비교 액션 */}
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            disabled={disabled || selectedCount === 0}
            onClick={handleSubmit}
            className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] font-bold shadow-xs transition active:scale-[0.99] ${
              submitted
                ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                : selectedCount > 0
                ? 'bg-[#0F4C81] text-white hover:bg-[#0c3e6a]'
                : 'cursor-not-allowed bg-slate-200 text-slate-500'
            }`}
          >
            {submitted ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-teal-600" />
                <span>선택한 조건으로 추천을 완료했습니다</span>
              </>
            ) : selectedCount === 3 ? (
              <>
                <Stethoscope className="h-4 w-4" />
                <span>맞춤 병원 추천받기 (3/3 선택 완료)</span>
              </>
            ) : selectedCount > 0 ? (
              <>
                <Stethoscope className="h-4 w-4" />
                <span>선택한 조건으로 바로 찾기 ({selectedCount}/3 · 나머지 상관없음)</span>
              </>
            ) : (
              <span>위 3가지 조건을 클릭해 주세요 (0/3)</span>
            )}
          </button>

          {!submitted && isInteractive && onCompareAll && (
            <button
              type="button"
              onClick={onCompareAll}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50/60 px-4 py-2 text-[14px] font-bold text-teal-800 transition hover:bg-teal-50 active:scale-[0.99]"
            >
              <Table2 className="h-4 w-4 text-teal-700" />
              <span>전체 협약병원 장점 한눈에 비교하기 ({data.totalHospitalCount}곳)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2-B. 건강검진 비교 모드 카드 (한눈에 비교표 + 장점 필터 + 2~3곳 나란히 비교 + 상세 카드)
// ============================================================================
type StrengthTone = 'emerald' | 'teal' | 'blue' | 'amber' | 'violet';

interface HospitalAdvantageProfile {
  isSaturdayOk: boolean;
  isZeroCostAll: boolean;
  isZeroCostBase: boolean;
  hasColonoscopy: boolean;
  hasMri: boolean;
  hasCt: boolean;
  hasHeart: boolean;
  hasUltra: boolean;
  regionGroup: '파주' | '일산' | '서울' | '기타';
  shortCost: string;
  shortWeekend: string;
  badges: { label: string; tone: StrengthTone }[];
}

function analyzeHospitalAdvantage(h: HealthHospitalItem): HospitalAdvantageProfile {
  const all = `${h.region} ${h.basicItems} ${h.optionalItems} ${h.costInfo} ${h.weekendAvailable} ${h.highlights}`.toLowerCase();
  const cost = h.costInfo.toLowerCase();
  const week = h.weekendAvailable;
  const reg = h.region.toLowerCase();

  const isSaturdayOk =
    (week.includes('토요일') || week.includes('주말 가능')) &&
    !week.includes('불가') &&
    !week.includes('미운영');

  const isZeroCostAll =
    cost.includes('100% 충당') ||
    cost.includes('대장 수면 선택 시에도 본인부담 0원') ||
    all.includes('추가금 없음');

  const isZeroCostBase =
    isZeroCostAll ||
    (cost.includes('0원') && !cost.includes('기본 협약 35만원') && !cost.includes('기본 본인부담'));

  const hasColonoscopy = all.includes('대장') && all.includes('수면');
  const hasMri = all.includes('mri') || all.includes('mra');
  const hasCt = all.includes('ct');
  const hasHeart = all.includes('심장초음파') || all.includes('관상동맥') || all.includes('심혈관');
  const hasUltra =
    ['갑상선', '경동맥', '유방', '하복부', '전립선', '심장', '골반'].filter((k) =>
      h.optionalItems.toLowerCase().includes(k)
    ).length >= 2;

  const regionGroup: HospitalAdvantageProfile['regionGroup'] =
    reg.includes('파주') || reg.includes('금촌') || reg.includes('문산')
      ? '파주'
      : reg.includes('일산') || reg.includes('고양') || reg.includes('대화') || reg.includes('백석')
      ? '일산'
      : reg.includes('서울') || reg.includes('시청역')
      ? '서울'
      : '기타';

  // 간결한 비용 요약 추출
  let shortCost = '협약가 적용';
  if (isZeroCostAll) {
    shortCost = '본인부담 0원 (대장 포함)';
  } else {
    const baseMatch = h.costInfo.match(/기본[^,/(]*?(\d+만원)/);
    const colonMatch = h.costInfo.match(/대장[^,/(]*?(\+\d+만원|\d+만원)/);
    const comboMatch = h.costInfo.match(/통합형[^)]*?본인부담\s*(\d+만원)/);
    if (isZeroCostBase && comboMatch) {
      shortCost = `기본 0원 / 통합 ${comboMatch[1]}`;
    } else if (isZeroCostBase && colonMatch) {
      shortCost = `기본 0원 / 대장 ${colonMatch[1]}`;
    } else if (isZeroCostBase) {
      shortCost = '기본 본인부담 0원';
    } else if (baseMatch && colonMatch) {
      shortCost = `기본 ${baseMatch[1]} / 대장 ${colonMatch[1]}`;
    } else {
      const selfPayMatch = h.costInfo.match(/본인부담\s*(\d+만원)/);
      shortCost = selfPayMatch ? `기본 ${selfPayMatch[1]}` : h.costInfo.slice(0, 22);
    }
  }

  // 간결한 주말 요약
  let shortWeekend = '평일만';
  if (isSaturdayOk) {
    if (week.includes('2·4주')) shortWeekend = '2·4주 토요일';
    else shortWeekend = '토요일 가능';
  }

  // 핵심 장점 배지 (최대 4개 선별)
  const badges: { label: string; tone: StrengthTone }[] = [];
  if (isZeroCostAll) {
    badges.push({ label: '전액 0원 가성비', tone: 'emerald' });
  } else if (isZeroCostBase) {
    badges.push({ label: '기본 0원', tone: 'emerald' });
  }
  if (isSaturdayOk) {
    badges.push({ label: shortWeekend, tone: 'teal' });
  }
  if (all.includes('용종') || all.includes('소화기')) {
    badges.push({ label: '소화기·용종 특화', tone: 'blue' });
  } else if (hasColonoscopy) {
    badges.push({ label: '위·대장 수면', tone: 'blue' });
  }
  if (hasHeart) {
    badges.push({ label: '심장 정밀 특화', tone: 'amber' });
  }
  if (hasMri) {
    badges.push({ label: '뇌 MRI/MRA', tone: 'violet' });
  } else if (hasCt && badges.length < 4) {
    badges.push({ label: 'CT 선택 가능', tone: 'violet' });
  }
  if (all.includes('rfid') || all.includes('스마트 동선')) {
    badges.push({ label: '스마트 빠른동선', tone: 'blue' });
  }
  if (all.includes('시청 5분') || all.includes('시청에서 가장 가까')) {
    badges.push({ label: '시청 5분 거리', tone: 'amber' });
  }
  if (hasUltra && badges.length < 4) {
    badges.push({ label: '다부위 초음파', tone: 'teal' });
  }

  return {
    isSaturdayOk,
    isZeroCostAll,
    isZeroCostBase,
    hasColonoscopy,
    hasMri,
    hasCt,
    hasHeart,
    hasUltra,
    regionGroup,
    shortCost,
    shortWeekend,
    badges: badges.slice(0, 4),
  };
}

const BADGE_TONE_CLASS: Record<StrengthTone, string> = {
  emerald: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
  teal: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
  blue: 'bg-sky-50 text-[#0F4C81] ring-1 ring-sky-200',
  amber: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  violet: 'bg-violet-50 text-violet-800 ring-1 ring-violet-200',
};

type QuickCompareFilterKey =
  | 'all'
  | 'paju'
  | 'ilsan'
  | 'seoul'
  | 'sat'
  | 'zero'
  | 'colon'
  | 'mri'
  | 'heart';

const HealthComparisonCard: React.FC<{
  hospitals: HealthHospitalItem[];
  meta?: ChatRichCard['healthComparisonMeta'];
}> = ({ hospitals, meta }) => {
  const defaultView = meta?.defaultView ?? (hospitals.length >= 2 ? 'table' : 'cards');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>(defaultView);
  const [activeFilter, setActiveFilter] = useState<QuickCompareFilterKey>('all');
  const [searchText, setSearchText] = useState<string>('');
  const [selectedNames, setSelectedNames] = useState<string[]>([]);
  const [expandedName, setExpandedName] = useState<string | null>(null);

  const enriched = useMemo(
    () => hospitals.map((h) => ({ h, profile: analyzeHospitalAdvantage(h) })),
    [hospitals]
  );

  // 데이터가 존재하는 필터 칩만 동적으로 노출
  const availableFilters = useMemo(() => {
    const defs: {
      key: QuickCompareFilterKey;
      label: string;
      pred: (p: HospitalAdvantageProfile) => boolean;
    }[] = [
      { key: 'paju', label: '파주', pred: (p) => p.regionGroup === '파주' },
      { key: 'ilsan', label: '일산', pred: (p) => p.regionGroup === '일산' },
      { key: 'seoul', label: '서울', pred: (p) => p.regionGroup === '서울' },
      { key: 'sat', label: '토요일 가능', pred: (p) => p.isSaturdayOk },
      { key: 'zero', label: '본인부담 0원', pred: (p) => p.isZeroCostBase },
      { key: 'colon', label: '위·대장 수면', pred: (p) => p.hasColonoscopy },
      { key: 'mri', label: '뇌 MRI·MRA', pred: (p) => p.hasMri },
      { key: 'heart', label: '심장 정밀', pred: (p) => p.hasHeart },
    ];
    return defs
      .map((d) => ({ ...d, count: enriched.filter((e) => d.pred(e.profile)).length }))
      .filter((d) => d.count > 0 && d.count < enriched.length);
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return enriched.filter(({ h, profile }) => {
      if (activeFilter === 'paju' && profile.regionGroup !== '파주') return false;
      if (activeFilter === 'ilsan' && profile.regionGroup !== '일산') return false;
      if (activeFilter === 'seoul' && profile.regionGroup !== '서울') return false;
      if (activeFilter === 'sat' && !profile.isSaturdayOk) return false;
      if (activeFilter === 'zero' && !profile.isZeroCostBase) return false;
      if (activeFilter === 'colon' && !profile.hasColonoscopy) return false;
      if (activeFilter === 'mri' && !profile.hasMri) return false;
      if (activeFilter === 'heart' && !profile.hasHeart) return false;
      if (q) {
        const hay = `${h.hospitalName} ${h.region} ${h.basicItems} ${h.optionalItems} ${h.costInfo} ${h.highlights}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enriched, activeFilter, searchText]);

  const toggleSelectForCompare = (name: string) => {
    setSelectedNames((prev) => {
      if (prev.includes(name)) return prev.filter((n) => n !== name);
      if (prev.length >= 3) return [...prev.slice(1), name];
      return [...prev, name];
    });
  };

  const comparedItems = useMemo(
    () =>
      selectedNames
        .map((name) => enriched.find((e) => e.h.hospitalName === name))
        .filter((x): x is { h: HealthHospitalItem; profile: HospitalAdvantageProfile } => Boolean(x)),
    [selectedNames, enriched]
  );

  const headerTitle =
    meta?.title ||
    (hospitals.length >= 2 ? `맞춤 협약병원 비교 (${hospitals.length}곳)` : '추천 협약병원 상세');

  return (
    <div className="mt-3 space-y-3">
      {/* 상단 헤더 & 보기 전환 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 text-[14px] font-bold text-[#0F4C81]">
          <Stethoscope className="h-4 w-4 text-teal-600" />
          <span>{headerTitle}</span>
        </div>

        {hospitals.length >= 2 ? (
          <div className="inline-flex rounded-xl bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                viewMode === 'table'
                  ? 'bg-white text-[#0F4C81] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              <span>한눈에 비교표</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                viewMode === 'cards'
                  ? 'bg-white text-[#0F4C81] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>상세 카드</span>
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-500">예약 시 &ldquo;파주시청 직원&rdquo; 고지</span>
        )}
      </div>

      {/* 장점·지역 빠른 필터 바 (병원 3곳 이상일 때) */}
      {hospitals.length >= 3 && (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2.5">
          {hospitals.length >= 5 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="병원명이나 검사명 검색 (예: 심장, MRI, 파주, 용종)"
                className="min-h-[36px] w-full rounded-xl border border-slate-200 bg-white py-1.5 pr-8 pl-8 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-[#0F4C81] focus:outline-none"
              />
              {searchText && (
                <button
                  type="button"
                  aria-label="검색어 지우기"
                  onClick={() => setSearchText('')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className={`min-h-[32px] rounded-full px-2.5 py-1 text-xs font-bold transition ${
                activeFilter === 'all'
                  ? 'bg-[#0F4C81] text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
              }`}
            >
              전체 ({hospitals.length})
            </button>
            {availableFilters.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFilter(f.key)}
                className={`min-h-[32px] rounded-full px-2.5 py-1 text-xs font-bold transition ${
                  activeFilter === f.key
                    ? 'bg-teal-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 필터 결과가 0건일 때 */}
      {filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          선택한 필터 조건에 맞는 병원이 없습니다.{' '}
          <button
            type="button"
            onClick={() => {
              setActiveFilter('all');
              setSearchText('');
            }}
            className="font-bold text-[#0F4C81] underline"
          >
            필터 초기화
          </button>
        </div>
      )}

      {/* VIEW 1: 한눈에 비교표 */}
      {viewMode === 'table' && filtered.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-600">
                  {hospitals.length >= 2 && (
                    <th className="w-10 px-2.5 py-2.5 text-center">비교</th>
                  )}
                  <th className="px-3 py-2.5">병원명 · 지역</th>
                  <th className="px-3 py-2.5">핵심 장점</th>
                  <th className="whitespace-nowrap px-3 py-2.5">비용 요약</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-center">주말</th>
                  <th className="whitespace-nowrap px-2.5 py-2.5 text-center">예약</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[13px]">
                {filtered.map(({ h, profile }, idx) => {
                  const isChecked = selectedNames.includes(h.hospitalName);
                  const isExpanded = expandedName === h.hospitalName;
                  return (
                    <React.Fragment key={`${h.hospitalName}-${idx}`}>
                      <tr
                        className={`transition ${
                          isChecked
                            ? 'bg-sky-50/60'
                            : isExpanded
                            ? 'bg-slate-50/80'
                            : 'hover:bg-slate-50/50'
                        }`}
                      >
                        {hospitals.length >= 2 && (
                          <td className="px-2.5 py-3 text-center align-top">
                            <button
                              type="button"
                              aria-label={`${h.hospitalName} 비교 선택`}
                              onClick={() => toggleSelectForCompare(h.hospitalName)}
                              className={`mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-md border transition ${
                                isChecked
                                  ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                                  : 'border-slate-300 bg-white text-transparent hover:border-[#0F4C81]'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        )}

                        <td className="px-3 py-3 align-top">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedName(isExpanded ? null : h.hospitalName)
                            }
                            className="group text-left"
                          >
                            <div className="flex items-center gap-1 font-bold text-slate-900 group-hover:text-[#0F4C81]">
                              <span>{h.hospitalName}</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1 text-[11.5px] text-slate-500">
                              <MapPin className="h-3 w-3 shrink-0 text-teal-600" />
                              <span>{h.region}</span>
                            </div>
                          </button>
                        </td>

                        <td className="max-w-[240px] px-3 py-3 align-top">
                          <div className="flex flex-wrap gap-1">
                            {profile.badges.map((b, bi) => (
                              <span
                                key={bi}
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${BADGE_TONE_CLASS[b.tone]}`}
                              >
                                {b.label}
                              </span>
                            ))}
                          </div>
                          <p className="mt-1.5 text-[12.5px] leading-snug text-slate-700">
                            {h.highlights}
                          </p>
                        </td>

                        <td className="whitespace-nowrap px-3 py-3 align-top">
                          <span
                            className={`inline-block rounded-lg px-2 py-1 text-[12px] font-bold ${
                              profile.isZeroCostAll
                                ? 'bg-emerald-50 text-emerald-800'
                                : profile.isZeroCostBase
                                ? 'bg-sky-50 text-[#0F4C81]'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {profile.shortCost}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3 text-center align-top">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[11.5px] font-bold ${
                              profile.isSaturdayOk
                                ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {profile.shortWeekend}
                          </span>
                        </td>

                        <td className="whitespace-nowrap px-2.5 py-3 text-center align-top">
                          <a
                            href={`tel:${h.phone.replace(/[^0-9]/g, '')}`}
                            title={`${h.hospitalName} 예약 전화 (${h.phone})`}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#0F4C81] px-2.5 py-1 text-[12px] font-bold text-white transition hover:bg-[#0c3e6a]"
                          >
                            <PhoneCall className="h-3 w-3" />
                            <span>전화</span>
                          </a>
                        </td>
                      </tr>

                      {/* 행 클릭 시 상세 항목 아코디언 */}
                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={hospitals.length >= 2 ? 6 : 5} className="px-4 py-3">
                            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-[13px]">
                              <div className="flex items-start gap-2">
                                <span className="w-16 shrink-0 font-bold text-teal-700">선택·특화</span>
                                <span className="flex-1 font-medium text-slate-800">{h.optionalItems}</span>
                              </div>
                              <div className="flex items-start gap-2">
                                <span className="w-16 shrink-0 font-bold text-slate-500">기본 항목</span>
                                <span className="flex-1 text-slate-700">{h.basicItems}</span>
                              </div>
                              <div className="flex items-start gap-2">
                                <span className="w-16 shrink-0 font-bold text-slate-500">비용 상세</span>
                                <span className="flex-1 font-semibold text-[#0F4C81]">{h.costInfo}</span>
                              </div>
                              <div className="flex items-start gap-2">
                                <span className="w-16 shrink-0 font-bold text-slate-500">주말 운영</span>
                                <span className="flex-1 text-slate-700">{h.weekendAvailable}</span>
                              </div>
                              <a
                                href={`tel:${h.phone.replace(/[^0-9]/g, '')}`}
                                className="mt-1 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-[13.5px] font-bold text-white hover:bg-[#0c3e6a]"
                              >
                                <PhoneCall className="h-3.5 w-3.5" />
                                <span>
                                  {h.hospitalName} 예약 전화 ({h.phone})
                                </span>
                              </a>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 하단 가이드 바 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[12px] text-slate-600">
            <span>
              💡 병원명을 누르면 상세 항목이 열리며, 왼쪽 <strong>체크박스(2~3곳)</strong>로 나란히 비교할 수 있어요.
            </span>
            {selectedNames.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedNames([])}
                className="font-bold text-[#0F4C81] hover:underline"
              >
                선택 초기화 ({selectedNames.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: 상세 카드 */}
      {viewMode === 'cards' && filtered.length > 0 && (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map(({ h, profile }, idx) => {
            const isChecked = selectedNames.includes(h.hospitalName);
            return (
              <div
                key={`${h.hospitalName}-${idx}`}
                className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                  isChecked ? 'border-[#0F4C81] ring-1 ring-[#0F4C81]/20' : 'border-slate-200 hover:border-teal-300'
                }`}
              >
                {/* 병원 헤더 */}
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 bg-gradient-to-r from-[#0F4C81]/5 to-teal-50/50 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-md bg-[#0F4C81] px-2 py-0.5 text-[11px] font-bold text-white">
                        {meta?.isCompareAll ? `병원 ${idx + 1}` : `추천 ${idx + 1}`}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200">
                        <MapPin className="h-3 w-3 text-teal-600" />
                        {h.region}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
                          profile.isSaturdayOk
                            ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        <CalendarCheck className="h-3 w-3" />
                        {profile.shortWeekend}
                      </span>
                    </div>
                    <h4 className="mt-1.5 text-[17px] font-bold text-slate-900">{h.hospitalName}</h4>
                    {/* 핵심 장점 태그 */}
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {profile.badges.map((b, bi) => (
                        <span
                          key={bi}
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11.5px] font-bold ${BADGE_TONE_CLASS[b.tone]}`}
                        >
                          {b.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  {hospitals.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => toggleSelectForCompare(h.hospitalName)}
                      className={`shrink-0 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
                        isChecked
                          ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-[#0F4C81]/50 hover:text-[#0F4C81]'
                      }`}
                    >
                      {isChecked ? '✓ 비교 담김' : '+ 비교 담기'}
                    </button>
                  )}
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
                      <span className="w-16 shrink-0 font-semibold text-slate-500">핵심 장점</span>
                      <span className="flex-1 font-medium text-slate-900">{h.highlights}</span>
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
                      <span className="w-16 shrink-0 font-semibold text-slate-500">기본 항목</span>
                      <span className="flex-1">{h.basicItems}</span>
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
      )}

      {/* 선택한 2~3개 병원 나란히 비교 패널 */}
      {comparedItems.length >= 2 && (
        <div className="overflow-hidden rounded-2xl border-2 border-[#0F4C81]/30 bg-white shadow-md">
          <div className="flex items-center justify-between border-b border-slate-200 bg-[#0F4C81] px-4 py-2.5 text-white">
            <div className="flex items-center gap-2 text-[14px] font-bold">
              <Table2 className="h-4 w-4 text-teal-300" />
              <span>선택한 병원 {comparedItems.length}곳 나란히 비교</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedNames([])}
              className="rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white hover:bg-white/25"
            >
              닫기
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="w-20 px-3 py-2.5 text-xs font-bold text-slate-500">비교 항목</th>
                  {comparedItems.map(({ h }) => (
                    <th key={h.hospitalName} className="px-3 py-2.5 align-top">
                      <div className="flex items-start justify-between gap-1">
                        <span className="font-bold text-slate-900">{h.hospitalName}</span>
                        <button
                          type="button"
                          aria-label={`${h.hospitalName} 비교에서 제거`}
                          onClick={() => toggleSelectForCompare(h.hospitalName)}
                          className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <span className="text-[11.5px] font-normal text-slate-500">{h.region}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">핵심 강점</td>
                  {comparedItems.map(({ h, profile }) => (
                    <td key={h.hospitalName} className="px-3 py-2.5 align-top">
                      <div className="flex flex-wrap gap-1">
                        {profile.badges.map((b, bi) => (
                          <span
                            key={bi}
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${BADGE_TONE_CLASS[b.tone]}`}
                          >
                            {b.label}
                          </span>
                        ))}
                      </div>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">대표 장점</td>
                  {comparedItems.map(({ h }) => (
                    <td key={h.hospitalName} className="px-3 py-2.5 align-top text-slate-800">
                      {h.highlights}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">비용 안내</td>
                  {comparedItems.map(({ h }) => (
                    <td
                      key={h.hospitalName}
                      className="px-3 py-2.5 align-top font-semibold text-[#0F4C81]"
                    >
                      {h.costInfo}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">주말 검진</td>
                  {comparedItems.map(({ h, profile }) => (
                    <td key={h.hospitalName} className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11.5px] font-bold ${
                          profile.isSaturdayOk
                            ? 'bg-teal-50 text-teal-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {h.weekendAvailable}
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">선택·특화</td>
                  {comparedItems.map(({ h }) => (
                    <td key={h.hospitalName} className="px-3 py-2.5 align-top text-slate-700">
                      {h.optionalItems}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="bg-slate-50/70 px-3 py-2.5 font-bold text-slate-600">예약 전화</td>
                  {comparedItems.map(({ h }) => (
                    <td key={h.hospitalName} className="px-3 py-2.5 align-top">
                      <a
                        href={`tel:${h.phone.replace(/[^0-9]/g, '')}`}
                        className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-2.5 py-1.5 text-[12.5px] font-bold text-white hover:bg-[#0c3e6a]"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                        <span>{h.phone}</span>
                      </a>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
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
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="text-[13px] text-slate-600">{stop.landmark}</p>
                    <a
                      href={buildGoogleMapsPinUrl(stop.station, getShuttleStopCoords(stop.station))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-bold text-[#0F4C81] transition hover:bg-[#0F4C81]/10"
                    >
                      <MapPin className="h-3 w-3 text-teal-600" />
                      <span>구글맵</span>
                    </a>
                  </div>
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
export const RichCardRenderer: React.FC<{
  richCard?: ChatRichCard;
  isInteractive?: boolean;
  onSubmitHealthFilter?: (selection: HealthFilterSelection) => void;
  onCompareAllHospitals?: () => void;
}> = ({ richCard, isInteractive = true, onSubmitHealthFilter, onCompareAllHospitals }) => {
  if (!richCard || richCard.cardType === 'none') return null;

  if (richCard.cardType === 'funeral' && richCard.funeral) {
    return <FuneralActionCard data={richCard.funeral} />;
  }
  if (richCard.cardType === 'health_filter' && richCard.healthFilter) {
    return (
      <HealthFilterCard
        data={richCard.healthFilter}
        isInteractive={isInteractive}
        onSubmit={onSubmitHealthFilter}
        onCompareAll={onCompareAllHospitals}
      />
    );
  }
  if (richCard.cardType === 'health_checkup' && richCard.hospitals && richCard.hospitals.length > 0) {
    return (
      <HealthComparisonCard
        hospitals={richCard.hospitals}
        meta={richCard.healthComparisonMeta}
      />
    );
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
  if (richCard.cardType === 'shuttle_map' && richCard.shuttleMap) {
    return (
      <ShuttleMapFinder
        routes={richCard.shuttleMap.routes}
        notice={richCard.shuttleMap.notice}
        contactPhone={richCard.shuttleMap.contactPhone}
        defaultMode={richCard.shuttleMap.defaultMode}
        initialQuery={richCard.shuttleMap.initialQuery}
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
