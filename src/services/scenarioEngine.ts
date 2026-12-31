import {
  ChatRichCard,
  HealthFilterSelection,
  HealthHospitalItem,
  QuickReply,
  ShuttleRoute,
  WelfareDocument,
} from '../types/welfare';
import { HALLUCINATION_GUARD_MESSAGE } from './geminiService';

/**
 * 파주 복지비서 상담 시나리오 엔진
 * 1. 장제서비스: 배우자·부모·자녀 전체 지원 / 조부모·외조부모는 장제물품만 지원
 * 2. 통근 셔틀버스: 직접 정차하지 않는 지역·목적지라도 파주시 권역 기반 최인접 정류장 자동 안내
 * 3. 건강검진: 지역·주말·희망검사·비용 조건을 엄격하게 필터링·채점하여 상위 1~3개 병원 정밀 선별
 */

export type ScenarioId = 'funeral' | 'shuttle' | 'health' | 'childcare' | 'flu' | 'resort' | 'insurance';

export interface ScenarioSession {
  id: ScenarioId;
  slots: Record<string, string>;
  pending?: string;
}

export interface TurnResult {
  session: ScenarioSession | null;
  text: string;
  quickReplies: QuickReply[];
  richCard?: ChatRichCard;
  sourceTitles?: string[];
}

interface Opt {
  value: string;
  label: string;
  keywords?: string[];
}

interface Ctx {
  slots: Record<string, string>;
  docs: WelfareDocument[];
}

interface Question {
  id: string;
  text: string;
  options: (c: Ctx) => Opt[];
}

interface FinishResult {
  text: string;
  richCard?: ChatRichCard;
  sourceTitles?: string[];
}

interface Scenario {
  id: ScenarioId;
  emoji: string;
  label: string;
  keywords: string[];
  intro?: string;
  questions: Question[];
  prefill?: (text: string, docs: WelfareDocument[]) => Record<string, string>;
  finish: (c: Ctx) => FinishResult;
  retry?: boolean;
}

const HOME_REPLY: QuickReply = { label: '🏠 처음으로', value: 'home', kind: 'home' };
const GUARD = HALLUCINATION_GUARD_MESSAGE;

// ---------------------------------------------------------------- 공통 유틸
const STOP_TOKENS = new Set([
  '노선', '통합', '출발', '파주시청', '시청', '본관', '퇴근', '출근', '정문', '도착', '앞', '방면',
]);

function tokenize(s: string): string[] {
  return s
    .split(/[\s()·,/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_TOKENS.has(t));
}

function scoreOption(o: Opt, text: string): number {
  let best = 0;
  for (const k of o.keywords ?? []) {
    if (k && text.includes(k.toLowerCase()) && k.length > best) best = k.length;
  }
  return best;
}

function pickByText(opts: Opt[], rawText: string): Opt | null {
  const text = (rawText || '').toLowerCase().trim();
  if (!text) return null;
  const exact = opts.find((o) => o.label.toLowerCase() === text || o.value.toLowerCase() === text);
  if (exact) return exact;
  const scored = opts.map((o) => ({ o, s: scoreOption(o, text) })).filter((x) => x.s > 0);
  if (scored.length === 0) return null;
  const max = Math.max(...scored.map((x) => x.s));
  const top = scored.filter((x) => x.s === max);
  return top.length === 1 ? top[0].o : null;
}

function findDoc(
  docs: WelfareDocument[],
  category: WelfareDocument['category'],
  pred: (d: WelfareDocument) => boolean
) {
  return docs.find((d) => d.category === category && pred(d));
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? -1 : h * 60 + m;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

// ============================================================================
// 1. 장제(장례) 서비스
// 규정: 장제서비스(의전·물품 전체) = 배우자·부모·자녀까지 / 조부모·외조부모 = 장제물품만 지원
// ============================================================================
type FuneralSupportTier = 'full' | 'goods_only' | 'none';

const FUNERAL_RELATIONS: (Opt & { days?: number; supportTier: FuneralSupportTier })[] = [
  {
    value: 'parent',
    label: '부모님',
    days: 5,
    supportTier: 'full',
    keywords: ['아빠', '아버지', '어머니', '엄마', '부모님', '아버님', '어머님', '부친', '모친'],
  },
  {
    value: 'spouse_parent',
    label: '배우자의 부모님 (장인·장모·시부모)',
    days: 5,
    supportTier: 'full',
    keywords: [
      '장인', '장모', '시아버지', '시어머니', '시부모', '처부모', '처가', '시댁', '배우자의 부모',
      '남편의 부모', '아내의 부모', '남편의 아버지', '남편의 어머니', '아내의 아버지', '아내의 어머니',
    ],
  },
  {
    value: 'spouse',
    label: '배우자',
    days: 5,
    supportTier: 'full',
    keywords: ['배우자', '남편', '아내', '와이프', '집사람'],
  },
  {
    value: 'child',
    label: '자녀',
    days: 5,
    supportTier: 'full',
    keywords: ['아들', '딸', '자녀', '며느리', '사위'],
  },
  {
    value: 'grandparent',
    label: '조부모·외조부모 (장제물품만 지원)',
    days: 3,
    supportTier: 'goods_only',
    keywords: ['할머니', '할아버지', '조부', '조모', '외할머니', '외할아버지', '외조부', '외조모'],
  },
  {
    value: 'spouse_grandparent',
    label: '배우자의 조부모·외조부모 (장제물품만 지원)',
    days: 3,
    supportTier: 'goods_only',
    keywords: [
      '배우자의 할머니', '배우자의 할아버지', '시할머니', '시할아버지', '남편의 할머니',
      '남편의 할아버지', '아내의 할머니', '아내의 할아버지',
    ],
  },
  {
    value: 'sibling',
    label: '형제·자매 (본인·배우자)',
    days: 1,
    supportTier: 'none',
    keywords: ['형님', '누나', '오빠', '언니', '동생', '형제', '자매'],
  },
  { value: 'etc', label: '그 외 친족', supportTier: 'none', keywords: [] },
];

const funeralScenario: Scenario = {
  id: 'funeral',
  emoji: '🕯️',
  label: '장례 서비스 (긴급)',
  keywords: ['장례', '장제', '돌아가셨', '돌아가신', '돌아가시', '별세', '상조', '부고', '빈소', '임종', '상을 당', '조문', '사망', '조의금', '경조휴가'],
  questions: [],
  prefill: (text): Record<string, string> => {
    const t = (text || '').toLowerCase();
    const rel = pickByText(FUNERAL_RELATIONS, t);
    return rel ? { deceased: rel.value } : {};
  },
  finish: ({ slots, docs }) => {
    const doc = findDoc(docs, '장례 서비스', (d) => Boolean(d.funeralData));
    const extraFuneralDocs = docs.filter((d) => d.category === '장례 서비스' && d.id !== doc?.id);
    const f = doc?.funeralData;
    if (!doc || !f) return { text: GUARD };

    const rel = FUNERAL_RELATIONS.find((r) => r.value === slots.deceased);
    const sourceTitles = [doc.title, ...extraFuneralDocs.map((d) => d.title)];

    // 사용자가 직접 조부모·외조부모상을 입력한 경우: 당직실 장제물품 수령 안내만 깔끔히 표시
    if (rel?.supportTier === 'goods_only') {
      const text =
        `갑작스러운 일로 얼마나 경황이 없으실까요. 깊은 위로의 말씀을 드립니다.\n\n` +
        `- **지원 대상자:** 재직 공무원·시의원·청원경찰·공무직 (**배우자·부모·자녀상** 전체 지원 / **조부모·외조부모상** 장제물품만 지원)\n\n` +
        `**조부모(외조부모) 상**은 상조 의전 서비스는 제외되며, 파주시청 **당직실(\`031-940-4222\`)**에서 **장제물품만 수령**하시면 됩니다.\n` +
        `- **경조휴가:** 3일 (재직 공무원 기준, 주말·공휴일 제외 · 평일 문의: 직원복지팀 \`${f.departmentPhone}\`)`;

      return {
        text,
        sourceTitles,
      };
    }

    // 기본: 질문 단계 없이 지원 대상자 1줄 + 긴급 장례지원 안내 및 바로 전화 카드 즉시 표시
    const text =
      `갑작스러운 일로 얼마나 경황이 없으실까요. 깊은 위로의 말씀을 드립니다.\n\n` +
      `- **지원 대상자:** 재직 공무원·시의원·청원경찰·공무직 (**배우자·부모·자녀상** 전체 지원 / **조부모·외조부모상**은 당직실 \`031-940-4222\`에서 장제물품만 수령)\n\n` +
      `**① 즉시 연락 (24시간 상조 출동)**\n` +
      `장례식장을 정하기 전에 협약 상조 24시 상황실 \`${f.emergencyPhone}\`로 전화해 "파주시청 직원"이라고 말씀해 주세요. 의전팀장 출동, 장제물품(200인분), 근조기 설치까지 지원됩니다.\n\n` +
      `**② 빈소 확정 후 신고 및 경조휴가**\n` +
      `소속 부서와 직원복지팀 \`${f.departmentPhone}\`에 알려 주세요. (야간·휴일 당직실 \`031-940-4222\`) 경조휴가는 배우자·부모·자녀 **5일**, 조부모·외조부모 **3일**, 형제·자매 **1일**(공휴일 제외)이며, 장례 후 30일 이내 새올시스템에 증빙을 등록해 주세요.\n\n` +
      `아래 버튼으로 바로 전화하실 수 있고, 체크리스트로 진행 상황을 확인하실 수 있습니다.`;

    return {
      text,
      richCard: { cardType: 'funeral', funeral: f },
      sourceTitles,
    };
  },
};

// ============================================================================
// 2. 통근 셔틀버스 — 2027년 공식 21개 노선(출근 1~13, 퇴근 14~21) + 최인접 정류장 자동 매칭
// ============================================================================
interface NearbyPlaceMapping {
  keywords: string[];
  placeLabel: string;
  amRouteId: string;
  amStation: string;
  pmRouteId?: string;
  pmStation?: string;
  note: string;
}

const PAJU_NEAREST_STOP_MAP: NearbyPlaceMapping[] = [
  // 야당역·운정호수공원·와동동 -> 와석초교/한빛중(출근5), 한빛중/와석초(퇴근15)
  {
    keywords: ['야당역', '야당동', '야당', '운정호수공원', '호수공원'],
    placeLabel: '야당·운정호수공원 방면',
    amRouteId: 'am-5',
    amStation: '와석초교 버스정류장',
    pmRouteId: 'pm-15',
    pmStation: '와석초교 버스정류장',
    note: '야당역·호수공원 방면에서 가장 가까운 정류장은 와석초교·한빛중학교 정류장입니다.',
  },
  // 운정역·가람마을·와동 -> 가람9단지(출근4/7), 가람1단지(퇴근14/19)
  {
    keywords: ['운정역', '와동동', '와동', '운정1동', '운정2동', '가람도서관', '가람마을'],
    placeLabel: '운정역·가람마을 방면',
    amRouteId: 'am-4',
    amStation: '가람9단지 휴튼',
    pmRouteId: 'pm-14',
    pmStation: '가람1단지',
    note: '운정역·가람마을 권역에서 가장 가까운 정류장입니다.',
  },
  // 한울마을 -> 출근6 / 퇴근15·19
  {
    keywords: ['한울도서관', '한울마을', '한울'],
    placeLabel: '한울마을 방면',
    amRouteId: 'am-6',
    amStation: '한울1단지 아이파크',
    pmRouteId: 'pm-15',
    pmStation: '한울2,3단지',
    note: '한울마을 권역 최인접 정류장입니다.',
  },
  // 일산·대화·주엽·탄현·백석·고양 -> 출근12(대화역 6번출구) / 퇴근21(대화역)
  {
    keywords: ['일산', '대화역', '대화동', '주엽', '탄현역', '덕이', '백석', '마두', '정발산', '고양', '킨텍스'],
    placeLabel: '일산·대화 방면',
    amRouteId: 'am-12',
    amStation: '대화역 6번출구',
    pmRouteId: 'pm-21',
    pmStation: '대화역',
    note: '일산권에서는 대화역 정류장(출근 12노선 / 퇴근 21노선)이 가장 가깝습니다.',
  },
  // 교하·청석·숲속길·심학산·출판단지·동패 -> 출근11(교하중앙공원) / 퇴근18(책향기13단지·교하중앙공원)
  {
    keywords: ['교하', '교하동', '청석마을', '숲속길', '심학산', '출판단지', '롯데아울렛', '동패', '문발'],
    placeLabel: '교하·동패·출판단지 방면',
    amRouteId: 'am-11',
    amStation: '교하중앙공원 버스정류장',
    pmRouteId: 'pm-18',
    pmStation: '책향기13단지(교하중앙공원)',
    note: '교하 생활권에서 가장 가까운 정류장은 교하중앙공원·교하 중심상가 정류장입니다.',
  },
  // 산내·홈플러스 -> 출근8 / 퇴근20
  {
    keywords: ['산내마을', '산내', '홈플러스', '운정3동'],
    placeLabel: '산내마을 방면',
    amRouteId: 'am-8',
    amStation: '산내3단지',
    pmRouteId: 'pm-20',
    pmStation: '산내3단지 센트레빌',
    note: '산내마을(1·3·6·9·10단지) 전용 노선(출근8 / 퇴근20)이 운행됩니다.',
  },
  // 초롱꽃·목동동 -> 출근10 / 퇴근17
  {
    keywords: ['초롱꽃', '목동동', '운정5동'],
    placeLabel: '초롱꽃마을 방면',
    amRouteId: 'am-10',
    amStation: '초롱꽃 7,8단지 중흥',
    pmRouteId: 'pm-17',
    pmStation: '초롱꽃8단지 중흥',
    note: '초롱꽃마을은 출근9·10노선과 퇴근17노선이 정차합니다.',
  },
  // 물향기·해오름·GTX 운정중앙역·다율 -> 출근13 / 퇴근16·20
  {
    keywords: ['gtx', '운정중앙', '운정4동', '운정6동', '물향기', '해오름', '다율'],
    placeLabel: '운정중앙역·물향기·해오름 방면',
    amRouteId: 'am-13',
    amStation: '운정중앙역 지상(3단지 방면)',
    pmRouteId: 'pm-16',
    pmStation: '물향기마을3,9단지',
    note: '운정중앙역·물향기·해오름 권역은 출근13노선과 퇴근16·20노선이 가장 가깝습니다.',
  },
  // 조리읍·봉일천·금촌·아동동·탄현면·헤이리 -> 금촌 로터리 / 금촌역
  {
    keywords: ['조리읍', '조리', '봉일천', '탄현면', '탄현', '헤이리', '프로방스', '법흥리', '통일동산', '아동동', '새꽃마을', '후곡마을', '금촌'],
    placeLabel: '금촌·조리·탄현 방면',
    amRouteId: 'am-4',
    amStation: '금촌 로터리 우리은행',
    pmRouteId: 'pm-19',
    pmStation: '금촌역',
    note: '금촌·조리·탄현 방면에서는 금촌 로터리 우리은행(출근4·5·6·7·8·11노선 경유) 또는 금촌역이 가장 가깝습니다.',
  },
  // 금릉 -> 퇴근19 금릉역 / 출근 금촌 로터리
  {
    keywords: ['금릉', '금릉역', '로데오', '금화초'],
    placeLabel: '금릉 방면',
    amRouteId: 'am-1',
    amStation: '중앙도서관 정문',
    pmRouteId: 'pm-19',
    pmStation: '금릉역',
    note: '금릉 권역은 출근 시 중앙도서관/금촌 로터리, 퇴근 시 퇴근19노선 금릉역 정차가 가장 가깝습니다.',
  },
  // 광탄·법원 -> 출근2노선(시청-광탄-법원)
  {
    keywords: ['광탄', '광탄면', '법원읍', '법원리', '법원'],
    placeLabel: '광탄·법원 방면',
    amRouteId: 'am-2',
    amStation: '광탄면행복센터',
    note: '광탄·법원 방면은 출근2노선(금촌역-시청별관-광탄면행복센터-법원읍행복센터)이 운행됩니다.',
  },
  // 적성·파평 -> 출근1노선 / 퇴근19노선
  {
    keywords: ['적성', '적성면', '파평', '파평면', '농기계'],
    placeLabel: '파평·적성 방면',
    amRouteId: 'am-1',
    amStation: '적성면행복센터',
    pmRouteId: 'pm-19',
    pmStation: '적성면행복센터',
    note: '파평·적성 방면은 출근1노선과 퇴근19노선이 직접 운행됩니다.',
  },
  // 파주읍·파주역·선유리·당동리·문산·임진각 -> 출근3노선(문산-시청)
  {
    keywords: ['파주읍', '파주역', '연풍리', '봉암리', '선유리', '당동리', '당동', '임진각', '문산'],
    placeLabel: '문산·파주읍 방면',
    amRouteId: 'am-3',
    amStation: '문산역 정류장',
    pmRouteId: 'pm-19',
    pmStation: '문산역',
    note: '문산·파주읍 방면은 출근3노선(문산역·봉암4리 경유)과 퇴근19노선(문산역)이 가장 가깝습니다.',
  },
  // 월롱·LG디스플레이 -> 출근3노선(월롱역 맞은편)
  {
    keywords: ['월롱', '월롱면', 'lg', '엘지', '디스플레이', '영태리', '위전리', '서영대'],
    placeLabel: '월롱·산업단지 방면',
    amRouteId: 'am-3',
    amStation: '월롱역 맞은편',
    pmRouteId: 'pm-19',
    pmStation: '금촌역',
    note: '월롱 방면은 출근3노선(월롱역 맞은편 08:15)이 가장 가깝습니다.',
  },
];

function shuttleRoutes(docs: WelfareDocument[]): { routes: ShuttleRoute[]; doc?: WelfareDocument } {
  const doc = findDoc(docs, '통근 셔틀버스', (d) => Boolean(d.shuttleData));
  return { routes: doc?.shuttleData?.routes ?? [], doc };
}

function buildShuttleMapCard(
  docs: WelfareDocument[],
  defaultMode: 'my_location' | 'destination' = 'my_location',
  initialQuery?: string
): ChatRichCard | undefined {
  const { routes, doc } = shuttleRoutes(docs);
  if (!doc?.shuttleData || routes.length === 0) return undefined;
  return {
    cardType: 'shuttle_map',
    shuttleMap: {
      routes,
      notice: doc.shuttleData.notice,
      contactPhone: doc.shuttleData.contactPhone,
      defaultMode,
      initialQuery,
    },
  };
}

/**
 * 입력 텍스트에서 (1) 실제 노선 정류장 정확 일치 또는 (2) 파주시 최인접 정류장을 찾음 (출근/퇴근 모두 지원)
 */
function resolveNearestShuttleStop(
  rawText: string,
  routes: ShuttleRoute[],
  preferredDir?: '출근' | '퇴근'
): {
  route: ShuttleRoute;
  station: string;
  direction: 'am' | 'pm';
  isExact: boolean;
  placeLabel?: string;
  note?: string;
} | null {
  const t = rawText.toLowerCase().trim();
  if (!t) return null;

  const isPmExplicit =
    preferredDir === '퇴근' ||
    t.includes('퇴근') ||
    t.includes('집에 가') ||
    t.includes('집으로');
  const targetDir: '출근' | '퇴근' = isPmExplicit ? '퇴근' : '출근';
  const dirRoutes = routes.filter((r) => r.direction === targetDir);

  // 1단계: 해당 방향 실제 정류장 이름 정확/부분 일치 (단순 "파주시청" 단독은 제외)
  // 사용자 입력의 단어(예: "운정자이", "휴튼", "아이파크")가 정류장명에 포함되는 양방향 매칭 지원
  const QUERY_IGNORE = new Set([
    '통근버스', '통근버스가', '셔틀버스', '셔틀버스가', '통근', '셔틀', '버스', '버스가',
    '출근', '출근길', '퇴근', '퇴근길', '파주시청', '시청', '가는', '어디', '어디서',
    '몇시', '몇시야', '안와', '안와요', '앞인데', '앞에서', '타려면', '타야', '알려줘', '노선',
  ]);
  const userWords = t
    .replace(/[?!.,]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(에서|으로|까지|인데|앞에|앞|가|은|는|이|을|를|도)$/g, '').trim())
    .filter((w) => w.length >= 2 && !QUERY_IGNORE.has(w) && !QUERY_IGNORE.has(w + '가'));

  let exactHit: { route: ShuttleRoute; station: string; len: number } | null = null;
  for (const r of dirRoutes) {
    for (const s of r.stops) {
      if (s.station === '파주시청' || s.station.startsWith('파주시청(')) continue;
      const cleanStation = s.station.toLowerCase();
      const stationCompact = cleanStation.replace(/\s+/g, '');
      const tokens = [cleanStation, ...tokenize(s.station).map((x) => x.toLowerCase())];
      for (const tok of tokens) {
        if (tok.length >= 2 && t.includes(tok) && (!exactHit || tok.length > exactHit.len)) {
          exactHit = { route: r, station: s.station, len: tok.length };
        }
      }
      // 양방향 부분 일치: 사용자가 "운정자이"처럼 정류장 이름 일부를 줄여 말한 경우
      for (const uw of userWords) {
        if (uw.length >= 3 && stationCompact.includes(uw) && (!exactHit || uw.length > exactHit.len)) {
          exactHit = { route: r, station: s.station, len: uw.length };
        }
      }
    }
  }
  if (exactHit) {
    return {
      route: exactHit.route,
      station: exactHit.station,
      direction: targetDir === '퇴근' ? 'pm' : 'am',
      isExact: true,
    };
  }

  // 2단계: 파주시 권역·지명 근접 매핑에서 가장 긴 키워드 매칭
  let nearHit: { map: NearbyPlaceMapping; len: number } | null = null;
  for (const m of PAJU_NEAREST_STOP_MAP) {
    for (const kw of m.keywords) {
      if (t.includes(kw.toLowerCase()) && (!nearHit || kw.length > nearHit.len)) {
        nearHit = { map: m, len: kw.length };
      }
    }
  }
  if (nearHit) {
    const usePm = targetDir === '퇴근' && nearHit.map.pmRouteId;
    const wantedRouteId = usePm ? nearHit.map.pmRouteId! : nearHit.map.amRouteId;
    const wantedStation = usePm ? nearHit.map.pmStation! : nearHit.map.amStation;
    const targetRoute =
      routes.find((r) => r.routeId === wantedRouteId) || dirRoutes[0];
    if (targetRoute) {
      const targetStop =
        targetRoute.stops.find((s) => s.station === wantedStation) || targetRoute.stops[0];
      if (targetStop) {
        return {
          route: targetRoute,
          station: targetStop.station,
          direction: targetRoute.direction === '퇴근' ? 'pm' : 'am',
          isExact: false,
          placeLabel: nearHit.map.placeLabel,
          note: nearHit.map.note,
        };
      }
    }
  }

  return null;
}

const shuttleScenario: Scenario = {
  id: 'shuttle',
  emoji: '🚌',
  label: '통근 셔틀버스',
  keywords: ['셔틀', '통근', '버스', '통근차', '정류장', '탑승장', '출근길', '퇴근길'],
  intro: '2027년 파주시청 통근버스 안내해 드릴게요.\n아래 지도에서 **내 위치로 가까운 탑승장**을 찾거나, **가고 싶은 곳을 클릭**해 가장 가까운 노선과 구글맵 길찾기를 바로 확인해 보세요!\n\n',
  prefill: (text, docs): Record<string, string> => {
    const t = text.toLowerCase();
    const result: Record<string, string> = {};
    const { routes } = shuttleRoutes(docs);

    const wantsPm = t.includes('퇴근') || t.includes('집에 가') || t.includes('집으로');

    // 1순위: 실제 정류장(줄임말 포함, 예: "운정자이") 또는 구체적 인근 지명 매칭
    const resolved = resolveNearestShuttleStop(text, routes, wantsPm ? '퇴근' : '출근');
    if (resolved) {
      result.direction = resolved.direction;
      result.route = resolved.route.routeId;
      result.stop = resolved.station;
      if (!resolved.isExact) {
        result.nearestPlace = resolved.placeLabel || text;
        result.nearestNote = resolved.note || '';
      }
      return result;
    }

    // 2순위: 구체적 정류장 없이 "운정" 등 광역 명칭만 말한 경우 방향만 설정 후 노선 선택 질문
    if (wantsPm) {
      result.direction = 'pm';
    } else if (t.includes('운정') || t.includes('시청 가는') || t.includes('시청가는') || t.includes('출근')) {
      result.direction = 'am';
    }
    return result;
  },
  questions: [
    {
      id: 'direction',
      text: '출근길인가요, 퇴근길인가요? (출발지나 목적지 동네·단지·역 이름을 바로 입력하셔도 가장 가까운 노선을 찾아드려요!)',
      options: () => [
        { value: 'am', label: '출근 (시청·읍면동으로)', keywords: ['시청 가는', '시청가는', '출근', '시청으로', '타고 가'] },
        { value: 'pm', label: '퇴근 (집으로)', keywords: ['퇴근', '집에 가', '집으로', '시청에서'] },
      ],
    },
    {
      id: 'route',
      text: '어느 노선을 이용하시나요? (찾으시는 아파트·동네 이름을 바로 입력하시면 가장 가까운 노선과 정류장을 바로 안내해 드립니다)',
      options: ({ slots, docs }) => {
        const dir: '출근' | '퇴근' = slots.direction === 'pm' ? '퇴근' : '출근';
        const all: Opt[] = shuttleRoutes(docs)
          .routes.filter((r) => r.direction === dir)
          .map((r) => ({
            value: r.routeId,
            label: r.routeName,
            keywords: [...tokenize(r.routeName), ...r.stops.flatMap((s) => tokenize(s.station))],
          }));
        const hint = (slots._text || '').toLowerCase();
        const hinted = hint ? all.filter((o) => scoreOption(o, hint) > 0) : [];
        return hinted.length > 0 ? hinted : all;
      },
    },
    {
      id: 'stop',
      text: '어느 정류장에서 타시거나 내리시나요?',
      options: ({ slots, docs }) => {
        if (!slots.route) return [];
        const route = shuttleRoutes(docs).routes.find((r) => r.routeId === slots.route);
        if (!route) return [];
        const filtered = route.stops.filter(
          (s) => !(route.direction === '출근' && s.station === '파주시청')
        );
        return filtered.map((s) => ({
          value: s.station,
          label: `${s.station} (${s.time})`,
          keywords: tokenize(s.station),
        }));
      },
    },
  ],
  finish: ({ slots, docs }) => {
    const { routes, doc } = shuttleRoutes(docs);
    if (!doc?.shuttleData) return { text: GUARD };
    const sd = doc.shuttleData;
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const nowLabel = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const weekend = now.getDay() === 0 || now.getDay() === 6;

    const route = routes.find((r) => r.routeId === slots.route);
    if (!route) {
      const dir: '출근' | '퇴근' = slots.direction === 'pm' ? '퇴근' : '출근';
      const fallbackRoutes = routes.filter((r) => r.direction === dir);
      if (fallbackRoutes.length === 0) return { text: GUARD };
      return {
        text: `**${dir} 통근버스 전체 노선**입니다. 아래 카드에서 원하시는 노선을 선택해 정류장별 시각을 확인하세요.\n\n${sd.notice}`,
        richCard: { cardType: 'shuttle', shuttle: { routes: fallbackRoutes, notice: sd.notice, contactPhone: sd.contactPhone } },
        sourceTitles: [doc.title],
      };
    }

    const stop = route.stops.find((s) => s.station === slots.stop);
    const first = route.stops[0];
    const last = route.stops[route.stops.length - 1];

    if (!stop) {
      const lines = route.stops.map((s) => `- **${s.time}** ${s.station} (${s.landmark})`).join('\n');
      return {
        text: `**${route.routeName}** 시간표입니다.\n- 차량/기사님: ${route.vehicleInfo}\n\n${lines}`,
        richCard: { cardType: 'shuttle', shuttle: { routes: [route], notice: sd.notice, contactPhone: sd.contactPhone } },
        sourceTitles: [doc.title],
      };
    }

    const checkTime = route.direction === '퇴근' ? first.time : stop.time;
    const diff = parseMinutes(checkTime) - nowMin;
    let when: string;
    if (weekend) when = '오늘은 주말이라 운행하지 않습니다. (평일 운행)';
    else if (diff > 0) when = `현재 ${nowLabel} 기준 **${diff}분 후** 출발합니다.`;
    else if (diff === 0) when = `**지금 출발**하는 시각입니다.`;
    else when = `오늘 이 시각 버스는 이미 지나갔습니다. 다음 평일 같은 시각에 이용하시면 됩니다.`;

    const nearestBanner = slots.nearestPlace
      ? `말씀하신 **${slots.nearestPlace}**에 직접 정차하는 노선은 없지만, 가장 가까운 **${route.routeName} · ${stop.station}**을 안내해 드립니다.\n${slots.nearestNote ? `(${slots.nearestNote})\n\n` : '\n'}`
      : `**${route.routeName}** · **${stop.station}** 안내입니다.\n\n`;

    const driverPhoneMatch = route.vehicleInfo.match(/010-\d{3,4}-\d{4}/);
    const vehicleLine = driverPhoneMatch
      ? `${route.vehicleInfo.replace(driverPhoneMatch[0], `\`${driverPhoneMatch[0]}\``)} (번호 터치 시 바로 통화)`
      : route.vehicleInfo;

    const detailLines =
      route.direction === '퇴근'
        ? `- 출발지: **${first.station}** (**${first.time}** 출발)\n` +
          `- 하차 정류장: **${stop.station}** (예정 **${stop.time}** · ${stop.landmark})\n` +
          `- 차량/기사님: ${vehicleLine}\n` +
          `- 운행 상태: ${when}`
        : `- 탑승 정류장: **${stop.station}** (${stop.landmark})\n` +
          `- 정차 시각: **${stop.time}**\n` +
          `- 종점 도착 예정: **${last.time}** (${last.station})\n` +
          `- 차량/기사님: ${vehicleLine}\n` +
          `- 운행 상태: ${when}`;

    return {
      text: `${nearestBanner}${detailLines}\n\n${sd.notice}`,
      richCard: {
        cardType: 'shuttle',
        shuttle: {
          routes: [route],
          notice: sd.notice,
          contactPhone: sd.contactPhone,
          boardingStation: stop.station,
        },
      },
      sourceTitles: [doc.title],
    };
  },
  retry: true,
};

// ============================================================================
// 3. 건강검진 — 자유 조건(질환·검사명) 검색 + 제안서 기반 엄격 선별 (없으면 "적당한 병원이 없네요")
// ============================================================================
const EXAM_KW: Record<string, string[]> = {
  endo: ['수면내시경', '내시경', '대장'],
  ultra: ['초음파'],
  mri: ['mri', 'mra', '뇌혈관', '뇌검사'],
  heart: ['심장', '관상동맥', '심혈관'],
  cost: ['무료', '0원', '추가비용 없', '가성비', '본인부담 없'],
};

const EXAM_LABEL: Record<string, string> = {
  endo: '위·대장 수면내시경',
  ultra: '정밀 초음파',
  mri: '뇌 MRI·MRA',
  heart: '심장 정밀검사',
  cost: '본인부담 0원(가성비)',
};

// 자유 입력 질환·질병명·신체부위·검사명 -> 실제 협약병원 제안서 매칭 키워드
const FREE_EXAM_SYNONYMS: { triggers: string[]; label: string; proposalTerms: string[] }[] = [
  // 협약병원 제안서에 실제로 존재하는 항목들과 연결되는 대표 질병·증상
  { triggers: ['유방암', '유방결절', '유방통', '유방'], label: '유방암·유방질환 (유방 초음파)', proposalTerms: ['유방'] },
  { triggers: ['폐질환', '폐암', '폐렴', '천식', '기관지염', 'copd', '폐ct', '폐검사', '폐기능', '흡연', '만성기침', '기침'], label: '폐질환 (저선량 폐CT·폐기능)', proposalTerms: ['폐ct', '폐기능', '폐 ct'] },
  { triggers: ['갑상선암', '갑상선결절', '갑상선기능', '갑상선'], label: '갑상선 질환 (갑상선 초음파·혈액)', proposalTerms: ['갑상선'] },
  { triggers: ['전립선암', '전립선비대증', '전립선염', '전립선'], label: '전립선 질환 (전립선 초음파)', proposalTerms: ['전립선'] },
  { triggers: ['척추관협착', '허리디스크', '목디스크', '척추', '허리', '디스크', '요추', '경추'], label: '척추·디스크 (요추·경추 CT)', proposalTerms: ['척추', '요추', '경추'] },
  { triggers: ['골다공증', '골감소증', '골밀도', '뼈'], label: '골다공증 (골밀도 검사)', proposalTerms: ['골밀도'] },
  { triggers: ['녹내장', '백내장', '황반변성', '안과', '안저', '안압', '눈검사'], label: '안과 질환 (안저·안압 검사)', proposalTerms: ['안과', '안저', '안압'] },
  { triggers: ['뇌졸중', '뇌경색', '뇌출혈', '중풍', '뇌동맥류', '편두통', '두통', '어지럼증'], label: '뇌혈관 질환 (뇌 MRI·MRA·CT)', proposalTerms: ['뇌mra', '뇌 mri', '뇌ct', '뇌·폐 ct', '경동맥'] },
  { triggers: ['협심증', '심근경색', '부정맥', '심부전', '심장병', '가슴통증', '흉통'], label: '심혈관 질환 (심장초음파·관상동맥 CT)', proposalTerms: ['심장초음파', '관상동맥', '심혈관', '심전도'] },
  { triggers: ['고혈압', '고지혈증', '이상지질혈증', '콜레스테롤', '동맥경화', '경동맥', '혈관'], label: '고혈압·혈관질환 (경동맥초음파·동맥경화도)', proposalTerms: ['경동맥', '동맥경화', '심장초음파', '관상동맥'] },
  { triggers: ['위염', '역류성식도염', '식도염', '위궤양', '위암', '속쓰림', '소화불량'], label: '위·식도 질환 (위 수면내시경)', proposalTerms: ['위 수면', '위·대장', '소화기'] },
  { triggers: ['대장암', '대장용종', '용종', '과민성대장', '혈변', '소화기'], label: '대장·소화기 질환 (대장 수면내시경·용종)', proposalTerms: ['용종', '대장', '소화기'] },
  { triggers: ['지방간', '간염', '간경화', '간암', '담석', '담낭염', '간기능', '복부'], label: '간·담낭 질환 (상복부 초음파·간기능)', proposalTerms: ['간기능', '상복부'] },
  { triggers: ['자궁근종', '난소낭종', '하복부', '골반'], label: '부인과·골반 질환 (하복부·골반 초음파)', proposalTerms: ['하복부', '골반'] },
  { triggers: ['당뇨병', '당뇨', '혈당'], label: '당뇨병 (혈액·혈당 정밀검사)', proposalTerms: ['당뇨', '혈액정밀', '정밀혈액'] },
  { triggers: ['신장병', '신부전', '신장염', '신장', '콩팥'], label: '신장 질환 (신장기능·소변·복부초음파)', proposalTerms: ['신장', '소변'] },
  { triggers: ['난청', '이명', '청력', '이비인후'], label: '청력·이비인후 질환 (청력 검사)', proposalTerms: ['청력'] },
  { triggers: ['불면증', '우울', '만성피로', '스트레스', '자율신경'], label: '스트레스·자율신경 검사', proposalTerms: ['스트레스', '자율신경'] },

  // 자주 묻지만 제안서 내 유무를 엄격하게 대조해야 하는 질환·부위·특수검사
  { triggers: ['관절염', '류마티스', '관절'], label: '관절염', proposalTerms: ['관절염', '관절', '류마티스'] },
  { triggers: ['무릎', '슬관절'], label: '무릎', proposalTerms: ['무릎', '슬관절', '관절'] },
  { triggers: ['어깨', '오십견', '회전근개'], label: '어깨', proposalTerms: ['어깨', '관절'] },
  { triggers: ['손목', '발목', '팔꿈치', '고관절'], label: '관절(손목·발목)', proposalTerms: ['손목', '발목', '관절'] },
  { triggers: ['치매', '알츠하이머', '기억력', '인지기능'], label: '치매', proposalTerms: ['치매', '알츠하이머', '인지'] },
  { triggers: ['pet-ct', 'petct', '양전자'], label: 'PET-CT', proposalTerms: ['pet-ct', 'pet'] },
  { triggers: ['유전자', '암유전자'], label: '유전자 검사', proposalTerms: ['유전자'] },
  { triggers: ['자궁경부암', '자궁암', '자궁', '난소', '부인과'], label: '자궁·부인과', proposalTerms: ['자궁', '난소', '부인과'] },
  { triggers: ['췌장암', '췌장'], label: '췌장', proposalTerms: ['췌장'] },
  { triggers: ['피부암', '피부과', '아토피', '알레르기', '알러지', 'mast'], label: '알레르기·피부 질환', proposalTerms: ['알레르기', '알러지', 'mast', '피부', '아토피'] },
  { triggers: ['탈모', '머리빠짐', '모발'], label: '탈모 검사 (탈모리스크스크린)', proposalTerms: ['탈모'] },
  { triggers: ['거북목', '체형분석', '자세교정', '체형'], label: '3D 체형분석·거북목', proposalTerms: ['체형분석', '거북목'] },
  { triggers: ['에스테틱', '보톡스', '레이저', '피부관리'], label: '에스테틱·피부 시술', proposalTerms: ['에스테틱', '보톡스'] },
  { triggers: ['무관장', '관장약', '당일대장', '당일 대장'], label: '무관장 당일 대장내시경', proposalTerms: ['무관장'] },
  { triggers: ['위고비', '마운자로', '비만치료', '비만약', '다이어트약'], label: '비만치료제(위고비·마운자로)', proposalTerms: ['위고비', '마운자로'] },
  { triggers: ['폐렴접종', '폐렴예방', '박스뉴반스'], label: '폐렴 예방접종(박스뉴반스)', proposalTerms: ['폐렴접종', '박스뉴반스'] },
  { triggers: ['치과', '구강', '잇몸', '치아'], label: '치과·구강', proposalTerms: ['치과', '구강'] },
  { triggers: ['수면다원', '코골이', '수면무호흡'], label: '수면다원검사', proposalTerms: ['수면다원', '무호흡'] },
  { triggers: ['통풍', '요산'], label: '통풍', proposalTerms: ['통풍', '요산'] },
];

const PROPOSAL_EXAM_TOKENS = [
  '수면내시경', '대장', '위내시경', '용종', '초음파', '상복부', '하복부', '골반',
  '갑상선', '경동맥', '유방', '전립선', '심장초음파', '심장', '관상동맥', '심전도',
  '뇌mra', 'mra', 'mri', '폐ct', '뇌ct', '척추ct', '요추', '경추', 'ct',
  '골밀도', '동맥경화', '안저', '안압', '안과', '청력', '혈액', '암표지자',
  '당뇨', '간기능', '신장', '스트레스', '자율신경',
];

/**
 * 관리자가 /admin에서 업로드한 질병명·검사 매핑 문서(summaryMarkdown)를 실시간 스캔하여
 * 사용자가 입력한 질병명에 해당하는 추천 검사 항목 및 직접 언급된 병원명을 추출합니다.
 */
function findDiseaseGuidanceInUploadedDocs(
  queryTerms: string[],
  docs: WelfareDocument[]
): {
  matchedDocTitles: string[];
  recommendedExams: string[];
  directHospitalNames: string[];
  matchedSnippet?: string;
} {
  const matchedDocTitles: string[] = [];
  const examSet = new Set<string>();
  const directHospitalNames: string[] = [];
  let matchedSnippet: string | undefined;

  const normalizedTerms = queryTerms.map((t) => t.toLowerCase().trim()).filter((t) => t.length >= 2);
  if (normalizedTerms.length === 0) {
    return { matchedDocTitles, recommendedExams: [], directHospitalNames };
  }

  for (const doc of docs) {
    // 병원별 제안서 자체는 제외하고, 관리자가 별도로 업로드한 질병명·검사 매핑 참고 문서만 스캔
    if (doc.category === '건강검진(병원별)' && doc.hospitalData?.length) continue;
    const lines = doc.summaryMarkdown.split('\n').map((l) => l.trim()).filter(Boolean);
    let docHit = false;

    for (const line of lines) {
      const lowerLine = line.toLowerCase();
      if (!normalizedTerms.some((term) => lowerLine.includes(term))) continue;

      docHit = true;
      if (!matchedSnippet) {
        matchedSnippet = line.replace(/^[|*\-\s]+|[|\s]+$/g, '').slice(0, 120);
      }

      // 해당 행/문장에 포함된 검사 키워드 추출
      for (const token of PROPOSAL_EXAM_TOKENS) {
        if (lowerLine.includes(token)) {
          examSet.add(token);
        }
      }

      // 해당 행/문장에 병원명이 직접 적혀 있는지 확인
      const hospMatch = line.match(/([가-힣A-Za-z0-9]{2,14}(?:병원|건진센터|검진센터|의료원))/g);
      if (hospMatch) {
        for (const hm of hospMatch) {
          if (!directHospitalNames.includes(hm)) directHospitalNames.push(hm);
        }
      }
    }

    if (docHit && !matchedDocTitles.includes(doc.title)) {
      matchedDocTitles.push(doc.title);
    }
  }

  return {
    matchedDocTitles,
    recommendedExams: Array.from(examSet),
    directHospitalNames,
    matchedSnippet,
  };
}

const CUSTOM_EXAM_STOPWORDS = new Set([
  '건강검진', '건강', '검진', '병원', '협약병원', '협약', '추천', '추천해줘', '추천해', '알려줘', '알려',
  '어디', '어디가', '어디야', '어때', '좋은', '좋아', '괜찮은', '곳', '데', '해줘', '해주는', '하는', '되는',
  '검사', '검사해주는', '찍어주는', '찍어주', '봐주는', '봐주', '보는', '잘하는', '잘하', '잘보는', '잘보',
  '유명한', '전문', '전문적인', '가능한', '있어', '있나요', '없어', '파주', '일산', '서울', '토요일', '주말',
  '평일', '쪽', '근처', '좀', '위주', '관련', '종합검진', '중에', '중에서', '중', '나', '나는', '내가', '저',
  '저는', '요즘', '자꾸', '계속', '너무', '많이', '정말', '진짜', '제일', '가장', '혹시', '아파', '아파요',
  '아픈', '아픔', '시려', '저려', '쑤셔', '결려', '불편해', '불편한', '이상해', '받고', '싶어', '싶어요',
  '보고', '같이', '하고', '말고', '이랑', '랑', '에서', '으로', '까지',
]);

function extractCustomExamFromText(rawText: string): { label: string; terms: string[] } | null {
  const t = rawText.toLowerCase().trim();
  if (!t) return null;

  // 1) 동의어·신체부위 사전 우선 매칭 (관절염, 무릎, 유방암, 폐질환, 치매 등)
  for (const entry of FREE_EXAM_SYNONYMS) {
    if (entry.triggers.some((tr) => t.includes(tr))) {
      return { label: entry.label, terms: entry.proposalTerms };
    }
  }

  // 2) 사전에 없는 임의의 질환/신체부위명에서 한국어 서술어·증상 어미·조사 깔끔하게 제거
  const cleaned = t
    .replace(/[?!.,()~]/g, ' ')
    // 명사에 바로 붙은 증상 서술어 제거 ("무릎아파" -> "무릎", 단 "아파트"는 제외)
    .replace(/(아파요|아파(?!트)|아픈데|아픈|아픔|시려요|시려|시린|저려요|저려|저린|쑤셔요|쑤셔|쑤신|결려요|결려|결린|불편해요|불편해|불편한|안좋아요|안좋아|잘하는|잘보는|봐주는|해주는|찍어주는|검사해주는)/g, ' ')
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !CUSTOM_EXAM_STOPWORDS.has(w))
    .map((w) =>
      w
        .replace(/(검사|검진|질환|병원|에서|으로|까지|인데|중에|하는|되는|보는|주는|을|를|이|가|은|는|도|에|의)$/g, '')
        .trim()
    )
    .filter(
      (w) =>
        w.length >= 2 &&
        !CUSTOM_EXAM_STOPWORDS.has(w) &&
        !/^(잘|못|안|다|더|좀)/.test(w)
    );

  if (tokens.length === 0) return null;
  const presetWords = Object.values(EXAM_KW).flat();
  const nonPreset = tokens.filter((w) => !presetWords.some((p) => w.includes(p) || p.includes(w)));
  if (nonPreset.length === 0) return null;

  // 가장 핵심 명사(최대 2개)만 깔끔하게 사용
  const picked = nonPreset.slice(0, 2);
  return { label: picked.join(' '), terms: picked };
}

function matchesHospitalRegion(h: HealthHospitalItem, regionKey: string): boolean {
  if (!regionKey || regionKey === 'any') return true;
  const r = h.region.toLowerCase();
  if (regionKey === 'paju') return r.includes('파주') || r.includes('금촌') || r.includes('문산') || r.includes('운정') || r.includes('금릉');
  if (regionKey === 'ilsan') return r.includes('일산') || r.includes('고양') || r.includes('대화') || r.includes('백석') || r.includes('화정') || r.includes('마두') || r.includes('중산') || r.includes('김포') || r.includes('의정부');
  if (regionKey === 'seoul') return r.includes('서울') || r.includes('시청역') || r.includes('강남') || r.includes('종로') || r.includes('마포') || r.includes('중구') || r.includes('금천') || r.includes('강서') || r.includes('영등포') || r.includes('여의도');
  return true;
}

function hospitalSupportsSaturday(h: HealthHospitalItem): boolean {
  const w = h.weekendAvailable;
  return (w.includes('토요일') || w.includes('주말 가능') || w.includes('일요검진')) && !w.includes('불가') && !w.includes('미운영');
}

function evaluateCustomExam(
  h: HealthHospitalItem,
  customLabel: string,
  customTerms: string[]
): { score: number; matched: boolean; reason?: string; caveat?: string } {
  const proposalText = `${h.basicItems} ${h.optionalItems} ${h.costInfo} ${h.highlights}`.toLowerCase();
  const highlightsLower = h.highlights.toLowerCase();
  const hits = customTerms.filter((term) => proposalText.includes(term.toLowerCase()));
  if (hits.length > 0) {
    const primaryHit = proposalText.includes(customTerms[0].toLowerCase()) ? 4 : 0;
    const highlightHit = hits.some((term) => highlightsLower.includes(term.toLowerCase())) ? 3 : 0;
    const score = 10 + primaryHit + highlightHit + Math.min(hits.length, 3);
    return { score, matched: true, reason: `${customLabel} 항목 확인됨` };
  }
  return { score: 0, matched: false, caveat: `제안서에 ${customLabel} 항목 없음` };
}

function evaluateHospitalExam(
  h: HealthHospitalItem,
  examKey: string
): { score: number; matched: boolean; reason?: string; caveat?: string } {
  const opt = h.optionalItems.toLowerCase();
  const cost = h.costInfo.toLowerCase();
  const high = h.highlights.toLowerCase();
  const all = `${opt} ${cost} ${high}`;

  if (examKey === 'endo') {
    const hasBoth = all.includes('대장') && all.includes('수면');
    if (hasBoth) {
      if (cost.includes('대장 수면 선택 시에도 본인부담 0원') || opt.includes('추가금 없음')) {
        return { score: 10, matched: true, reason: '대장 수면내시경 추가비용 0원' };
      }
      if (all.includes('용종') || cost.includes('본인부담 5만원') || cost.includes('본인부담 6만원')) {
        return { score: 9, matched: true, reason: '위·대장 동시 수면내시경 특화 (본인부담 5~6만원대)' };
      }
      if (cost.includes('+7만원')) {
        return { score: 7, matched: true, reason: '위·대장 동시 수면내시경 가능 (대장 +7만원)' };
      }
      return { score: 5, matched: true, reason: '위·대장 수면내시경 가능' };
    }
    return { score: 0, matched: false, caveat: '대장 수면내시경 정보 미확인' };
  }

  if (examKey === 'ultra') {
    const targets = ['갑상선', '경동맥', '유방', '하복부', '전립선', '심장', '골반'];
    const cnt = targets.filter((t) => opt.includes(t)).length;
    if (cnt >= 3) return { score: 9, matched: true, reason: `다부위 정밀 초음파 선택 폭 우수 (${cnt}종)` };
    if (cnt >= 1) return { score: 6, matched: true, reason: `선택 초음파 가능 (${cnt}종)` };
    return { score: 1, matched: false, caveat: '기본 상복부 초음파 위주' };
  }

  if (examKey === 'mri') {
    if (all.includes('mri') || all.includes('mra')) {
      return { score: 10, matched: true, reason: '뇌 MRI/MRA 정밀검사 가능' };
    }
    if (all.includes('뇌ct') || all.includes('뇌·폐 ct') || all.includes('ct')) {
      return { score: 3, matched: false, caveat: '뇌 MRI 미포함 (CT만 선택 가능)' };
    }
    return { score: 0, matched: false, caveat: 'MRI/MRA 미지원' };
  }

  if (examKey === 'heart') {
    if (all.includes('심장초음파') || all.includes('관상동맥') || all.includes('심혈관')) {
      return { score: 10, matched: true, reason: '심장초음파·관상동맥 정밀 특화' };
    }
    return { score: 0, matched: false, caveat: '심장 정밀초음파 특화 항목 없음' };
  }

  if (examKey === 'cost') {
    if (cost.includes('100% 충당') || (cost.includes('0원') && !cost.includes('기본 협약 35만원'))) {
      return { score: 10, matched: true, reason: '시청 지원금 내 본인부담 0원' };
    }
    if (cost.includes('5만원')) {
      return { score: 5, matched: true, reason: '소액 본인부담(5만원)' };
    }
    return { score: 0, matched: false, caveat: '기본 또는 선택 시 추가비용 발생' };
  }

  return { score: 0, matched: true };
}

export const HEALTH_REGION_OPTIONS: Opt[] = [
  { value: 'paju', label: '파주', keywords: ['파주', '금촌', '가까운'] },
  { value: 'ilsan', label: '일산', keywords: ['일산', '대화', '백석', '식사동', '화정'] },
  { value: 'seoul', label: '서울', keywords: ['서울', '시청역'] },
  { value: 'any', label: '지역 상관없어요', keywords: ['지역 상관없', '어디든', '아무데나', '전체 지역'] },
];

export const HEALTH_EXAM_OPTIONS: Opt[] = [
  { value: 'endo,ultra', label: '위·대장 수면내시경 + 초음파', keywords: ['내시경이랑 초음파', '수면내시경 + 초음파'] },
  { value: 'endo', label: '위·대장 수면내시경', keywords: ['내시경', '대장', '수면'] },
  { value: 'mri', label: '뇌 MRI·MRA 정밀', keywords: ['mri', 'mra', '뇌'] },
  { value: 'heart', label: '심장 정밀검사', keywords: ['심장', '심혈관', '관상동맥'] },
  { value: 'cost', label: '본인부담 0원 (가성비)', keywords: ['0원', '무료', '가성비', '비용'] },
  { value: 'none', label: '기본 종합검진', keywords: ['기본', '종합검진'] },
];

export const HEALTH_WEEKEND_OPTIONS: Opt[] = [
  { value: 'sat', label: '네, 토요일에 받아야 해요', keywords: ['토요일', '주말'] },
  { value: 'weekday', label: '평일도 괜찮아요', keywords: ['평일'] },
];

function collectHealthHospitals(docs: WelfareDocument[]): {
  hospitals: HealthHospitalItem[];
  titles: string[];
} {
  const hospitals: HealthHospitalItem[] = [];
  const titles: string[] = [];
  const seen = new Set<string>();

  for (const d of docs) {
    if (d.category !== '건강검진(병원별)') continue;
    if (d.hospitalData?.length) {
      let added = false;
      for (const h of d.hospitalData) {
        const key = h.hospitalName.trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        hospitals.push(h);
        added = true;
      }
      if (added) titles.push(d.title);
    }
  }
  return { hospitals, titles };
}

function isHealthCompareIntent(rawText: string): boolean {
  const t = rawText.toLowerCase().trim();
  if (!t) return false;
  const hasHospitalContext =
    t.includes('병원') || t.includes('검진') || t.includes('협약') || t.includes('센터');
  const hasCompareCue =
    t.includes('비교') ||
    t.includes('장점') ||
    t.includes('장단점') ||
    t.includes('차이') ||
    t.includes('한눈에') ||
    t.includes('다 보여') ||
    t.includes('전체 병원') ||
    t.includes('목록') ||
    (t.includes('많아서') && (t.includes('어느') || t.includes('알기')));
  return hasHospitalContext && hasCompareCue;
}

function parseHealthSlotsFromText(rawText: string): Record<string, string> {
  const t = (rawText || '').toLowerCase().trim();
  const res: Record<string, string> = {};
  if (!t) return res;

  if (isHealthCompareIntent(rawText)) {
    res.compareAll = '1';
  }

  const regionOpt = pickByText(HEALTH_REGION_OPTIONS, rawText);
  if (regionOpt) res.region = regionOpt.value;

  const weekendOpt = pickByText(HEALTH_WEEKEND_OPTIONS, rawText);
  if (weekendOpt) res.weekend = weekendOpt.value;

  const hit = Object.keys(EXAM_KW).filter((k) => EXAM_KW[k].some((kw) => t.includes(kw)));
  const custom = extractCustomExamFromText(rawText);
  if (hit.length > 0) {
    if (hit.includes('endo') && hit.includes('ultra')) {
      res.exam = 'endo,ultra';
    } else {
      res.exam = hit.join(',');
    }
  }
  if (custom) {
    res.customExamLabel = custom.label;
    res.customExamTerms = custom.terms.join('|');
    res.customExamInput = custom.label.split(' (')[0];
    if (!res.exam) res.exam = 'custom';
  }

  return res;
}

const HEALTH_COMPARE_REPLY: QuickReply = {
  label: '📊 전체 병원 한눈에 비교',
  value: 'all',
  kind: 'health_compare_all',
};

function buildHealthFilterTurn(
  slots: Record<string, string>,
  docs: WelfareDocument[],
  prefix = ''
): TurnResult {
  const { hospitals } = collectHealthHospitals(docs);
  if (hospitals.length === 0) {
    return { session: null, text: GUARD, quickReplies: [HOME_REPLY] };
  }
  const hasPrefill = Boolean(slots.region || slots.exam || slots.customExamLabel || slots.weekend);
  const guideText = hasPrefill
    ? '말씀하신 조건을 미리 담아두었어요. 아래에서 나머지 항목까지 **한 번에 클릭**해서 바로 추천받아 보세요!'
    : '아래에서 **지역 · 희망 검사 · 토요일 여부** 3가지를 한 번에 선택하시면 딱 맞는 협약병원을 바로 찾아드려요.\n병원별 장점을 먼저 훑어보고 싶으시면 **전체 병원 한눈에 비교**를 눌러 보세요!';

  return {
    session: { id: 'health', slots, pending: 'health_all' },
    text: `${prefix}${guideText}`,
    richCard: {
      cardType: 'health_filter',
      healthFilter: {
        initialRegion: slots.region,
        initialExam: slots.exam && slots.exam !== 'custom' ? slots.exam : undefined,
        initialCustomExamText: slots.customExamInput || slots.customExamLabel || undefined,
        initialWeekend: slots.weekend,
        totalHospitalCount: hospitals.length,
      },
    },
    quickReplies: [HEALTH_COMPARE_REPLY, HOME_REPLY],
  };
}

export function buildAllHospitalsCompareTurn(docs: WelfareDocument[]): TurnResult {
  const { hospitals, titles } = collectHealthHospitals(docs);
  if (hospitals.length === 0) {
    return { session: null, text: GUARD, quickReplies: [HOME_REPLY] };
  }
  return {
    session: null,
    text:
      `등록된 파주시청 협약 검진병원 **전체 ${hospitals.length}곳**의 핵심 장점을 한눈에 비교하실 수 있도록 정리했습니다.\n\n` +
      `- 상단 **장점·지역 필터**로 원하는 조건의 병원만 빠르게 추려보세요.\n` +
      `- 궁금한 병원 **2~3곳을 체크**하시면 아래에 **나란히 비교표**가 바로 열립니다.`,
    richCard: {
      cardType: 'health_checkup',
      hospitals,
      healthComparisonMeta: {
        title: `전체 협약병원 장점 한눈에 비교 (${hospitals.length}곳)`,
        isCompareAll: true,
        defaultView: 'table',
      },
    },
    sourceTitles: titles,
    quickReplies: [
      { label: '🎯 내 조건으로 맞춤 추천', value: 'health', kind: 'start' },
      HOME_REPLY,
    ],
  };
}

export function submitHealthFilter(
  selection: HealthFilterSelection,
  docs: WelfareDocument[]
): { userSummary: string; turn: TurnResult } {
  const region = selection.region || 'any';
  const weekend = selection.weekend || 'weekday';
  const customRaw = (selection.customExamText || '').trim();

  const slots: Record<string, string> = {
    region,
    weekend,
  };

  let examSummaryLabel = '기본 종합검진';
  if (customRaw) {
    const presetMatched = pickByText(HEALTH_EXAM_OPTIONS, customRaw);
    if (presetMatched) {
      slots.exam = presetMatched.value;
      examSummaryLabel = presetMatched.label;
    } else {
      const custom = extractCustomExamFromText(customRaw);
      slots.exam = 'custom';
      slots.customExamLabel = custom?.label || customRaw;
      slots.customExamTerms = (custom?.terms || [customRaw]).join('|');
      examSummaryLabel = customRaw;
    }
  } else {
    slots.exam = selection.exam || 'none';
    const foundExam = HEALTH_EXAM_OPTIONS.find((o) => o.value === slots.exam);
    examSummaryLabel = foundExam?.label ?? '기본 종합검진';
  }

  const regionLabel =
    HEALTH_REGION_OPTIONS.find((o) => o.value === region)?.label ?? '지역 상관없어요';
  const weekendLabel =
    HEALTH_WEEKEND_OPTIONS.find((o) => o.value === weekend)?.label ?? '평일도 괜찮아요';

  const userSummary = `${regionLabel} · ${examSummaryLabel} · ${weekendLabel}`;
  const res = healthScenario.finish({ slots, docs });

  return {
    userSummary,
    turn: {
      session: null,
      ...res,
      quickReplies: [
        { label: '🔁 다른 조건으로 다시', value: 'health', kind: 'start' },
        HEALTH_COMPARE_REPLY,
        HOME_REPLY,
      ],
    },
  };
}

const healthScenario: Scenario = {
  id: 'health',
  emoji: '🏥',
  label: '건강검진 병원 추천',
  keywords: [
    '검진', '건강검진', '협약병원', '내시경', '초음파', 'mri', 'mra', 'pet-ct', 'petct',
    '유방암', '폐질환', '폐암', '폐렴', '천식', '갑상선', '전립선', '척추', '디스크', '골밀도', '골다공증',
    '심장', '협심증', '심근경색', '부정맥', '고혈압', '고지혈증', '뇌졸중', '뇌경색',
    '위염', '식도염', '지방간', '간염', '담석', '안과', '녹내장', '백내장', '경동맥',
    '치매', '관절염', '무릎', '어깨', '통풍', '당뇨', '췌장', '자궁', '신장병', '신장질환', '신장기능',
    '검사해주는', '병원 추천', '병원 비교', '장점 비교', '어느 병원',
  ],
  intro: '조건에 딱 맞는 협약 검진병원을 찾아드릴게요.\n',
  prefill: (text): Record<string, string> => parseHealthSlotsFromText(text),
  questions: [
    {
      id: 'region',
      text: '어느 지역 병원이 편하세요?',
      options: () => HEALTH_REGION_OPTIONS,
    },
    {
      id: 'exam',
      text: '어떤 검사나 질환 위주로 찾으시나요? 아래에서 고르시거나 **유방암, 폐질환, 갑상선, 척추CT**처럼 원하시는 조건을 자유롭게 입력해 주세요!',
      options: () => HEALTH_EXAM_OPTIONS,
    },
    {
      id: 'weekend',
      text: '토요일 검진이 꼭 필요하신가요?',
      options: () => HEALTH_WEEKEND_OPTIONS,
    },
  ],
  finish: ({ slots, docs }) => {
    const { hospitals, titles } = collectHealthHospitals(docs);
    if (hospitals.length === 0) return { text: GUARD };

    const exams = (slots.exam || '')
      .split(',')
      .filter((k) => k && k !== 'none' && k !== 'custom');
    const customLabel = slots.customExamLabel || '';
    const customTerms = (slots.customExamTerms || '').split('|').filter(Boolean);

    // 관리자가 /admin에서 업로드한 질병명·검사 매핑 문서 실시간 조회
    const uploadedDiseaseMatch = customLabel
      ? findDiseaseGuidanceInUploadedDocs([customLabel, ...customTerms], docs)
      : { matchedDocTitles: [], recommendedExams: [], directHospitalNames: [] };

    const effectiveCustomTerms = Array.from(
      new Set([...customTerms, ...uploadedDiseaseMatch.recommendedExams])
    );

    const regionKey = slots.region || 'any';
    const regionWord =
      regionKey === 'paju' ? '파주' : regionKey === 'ilsan' ? '일산' : regionKey === 'seoul' ? '서울' : '';
    const wantSat = slots.weekend === 'sat';

    const evaluated = hospitals.map((h) => {
      const regionOk = matchesHospitalRegion(h, regionKey);
      const satOk = !wantSat || hospitalSupportsSaturday(h);
      const examResults = exams.map((e) => evaluateHospitalExam(h, e));
      if (customLabel && effectiveCustomTerms.length > 0) {
        const directBoost = uploadedDiseaseMatch.directHospitalNames.some(
          (name) => h.hospitalName.includes(name) || name.includes(h.hospitalName)
        );
        if (directBoost) {
          examResults.push({
            score: 14,
            matched: true,
            reason: `등록된 질병 자료에 ${customLabel} 추천 병원으로 명시됨`,
          });
        } else {
          const baseEval = evaluateCustomExam(h, customLabel, effectiveCustomTerms);
          if (baseEval.matched && uploadedDiseaseMatch.recommendedExams.length > 0) {
            baseEval.reason = `${customLabel} 권장 검사(${uploadedDiseaseMatch.recommendedExams.slice(0, 3).join(', ')}) 가능`;
            baseEval.score += 2;
          }
          examResults.push(baseEval);
        }
      }
      const allExamsOk = examResults.every((r) => r.matched);

      const reasons: string[] = [];
      const caveats: string[] = [];

      if (regionWord) {
        if (regionOk) reasons.push(`${regionWord} 권역`);
        else caveats.push(`요청 지역(${regionWord}) 외 권역: ${h.region}`);
      }
      if (wantSat) {
        if (satOk) reasons.push('토요일 오전 검진 가능');
        else caveats.push('평일만 가능 (토요일 미운영)');
      }
      for (const er of examResults) {
        if (er.reason) reasons.push(er.reason);
        if (er.caveat) caveats.push(er.caveat);
      }

      const examScoreSum = examResults.reduce((acc, r) => acc + r.score, 0);
      const zeroCostBonus = h.costInfo.includes('본인부담 0원') || h.costInfo.includes('추가금 없음') ? 1 : 0;

      // 티어: 1 = 모든 조건 일치, 2 = 검사 조건은 만족하지만 지역/주말 중 1개 차이
      let tier = 3;
      if (regionOk && satOk && allExamsOk) tier = 1;
      else if (allExamsOk && (satOk || regionOk)) tier = 2;

      const totalScore = examScoreSum + (regionOk ? 8 : 0) + (satOk ? 8 : -10) + zeroCostBonus;

      return { h, tier, totalScore, regionOk, satOk, allExamsOk, reasons, caveats };
    });

    const examCondLabels = [
      ...exams.map((e) => EXAM_LABEL[e]),
      ...(customLabel ? [customLabel] : []),
    ];
    const cond = [
      regionWord ? `${regionWord} 지역` : '전체 지역',
      examCondLabels.length ? examCondLabels.join(' + ') : '기본 종합검진',
      wantSat ? '토요일 검진 필수' : '평일/주말 무관',
    ].join(' · ');

    // 1순위: 모든 조건 완벽 일치(tier 1)
    const tier1 = evaluated
      .filter((x) => x.tier === 1)
      .sort((a, b) => b.totalScore - a.totalScore);

    // 요청한 검사/질환 항목 자체가 제안서에 아예 없는 경우 -> 억지 추천 없이 "적당한 병원이 없네요" 명확 안내!
    const anyExamMatched = evaluated.some((x) => x.allExamsOk);
    if (!anyExamMatched) {
      return {
        text:
          `현재 등록된 협약병원 제안서에는 **${examCondLabels.join(', ')}** 관련 항목이 확인되지 않아 **적당한 병원이 없네요.**\n\n` +
          `다른 검사 조건으로 다시 찾아보시거나, 세부 검진 가능 여부는 행정지원과 직원복지팀(\`031-940-4152\`) 또는 희망 병원에 직접 문의해 주세요.`,
        sourceTitles: titles,
      };
    }

    let finalPicks = tier1.slice(0, 5);
    let fallbackNotice = '';

    // 검사 항목은 있지만 요청 지역·주말 조합에 딱 맞는 병원이 0곳인 경우
    if (finalPicks.length === 0) {
      const tier2 = evaluated
        .filter((x) => x.tier === 2 && x.satOk)
        .sort((a, b) => b.totalScore - a.totalScore);

      if (tier2.length > 0) {
        finalPicks = tier2.slice(0, 3);
        fallbackNotice = `\n\n※ **안내:** 요청하신 **${regionWord || '조건'}**에 딱 맞는 병원은 없지만, **${examCondLabels.join(', ')}** 검사가 가능한 가장 가까운 대안 병원을 함께 안내해 드립니다.`;
      } else {
        return {
          text:
            `**[${cond}]** 조건을 모두 만족하는 **적당한 병원이 없네요.**\n\n` +
            `지역을 '상관없어요'로 넓히시거나 평일 검진으로 조건을 바꿔 다시 찾아보시겠어요?`,
          sourceTitles: titles,
        };
      }
    }

    const lines = finalPicks.map((x, i) => {
      const okLine = x.reasons.length ? `\n   - ✅ 일치 조건: ${x.reasons.join(', ')}` : '';
      const caveatLine = x.caveats.length ? `\n   - ⚠️ 참고 사항: ${x.caveats.join(', ')}` : '';
      return `${i + 1}. **${x.h.hospitalName}** (${x.h.region})${okLine}${caveatLine}\n   - 비용: ${x.h.costInfo}\n   - 주말: ${x.h.weekendAvailable}`;
    });

    const countLabel =
      tier1.length > 0
        ? `조건에 정확히 맞는 **${finalPicks.length}개 협약병원**을 선별했습니다.`
        : `조건에 가장 가까운 **대안 병원 ${finalPicks.length}곳**을 선별했습니다.`;

    return {
      text: `**[${cond}]** 기준으로 ${countLabel}\n\n${lines.join('\n\n')}${fallbackNotice}\n\n예약하실 때 **"파주시청 직원 협약 검진"**이라고 말씀해 주세요.`,
      richCard: {
        cardType: 'health_checkup',
        hospitals: finalPicks.map((x) => x.h),
        healthComparisonMeta: {
          title: `맞춤 추천 협약병원 비교 (${finalPicks.length}곳)`,
          isCompareAll: false,
          defaultView: finalPicks.length >= 2 ? 'table' : 'cards',
        },
      },
      sourceTitles: titles,
    };
  },
  retry: true,
};

// ============================================================================
// 4. 출산·육아
// ============================================================================
const PHASE_META: Record<string, { label: string; keywords: string[] }> = {
  '출산 전': { label: '출산 전 (임신 중)', keywords: ['임신', '출산 전', '태아', '임산부', '모성보호'] },
  '출산 직후': { label: '출산 직후', keywords: ['출산했', '출산 직후', '낳았', '출산휴가', '배우자 출산', '출산축하'] },
  '복직 전': { label: '복직 전·육아기', keywords: ['복직', '육아휴직', '어린이집', '육아시간', '육아기'] },
};

const childcareScenario: Scenario = {
  id: 'childcare',
  emoji: '👶',
  label: '출산·육아 지원',
  keywords: ['출산', '육아', '임신', '모성보호', '어린이집', '육아시간', '육아휴직', '복직'],
  intro: '출산·육아 지원을 안내해 드릴게요.\n',
  questions: [
    {
      id: 'phase',
      text: '지금 어느 시기이신가요?',
      options: ({ docs }) => {
        const doc = findDoc(docs, '출산·육아', (d) => Boolean(d.childcareData));
        return (doc?.childcareData?.phases ?? []).map((p) => ({
          value: p.phase,
          label: PHASE_META[p.phase]?.label ?? p.phase,
          keywords: PHASE_META[p.phase]?.keywords ?? [],
        }));
      },
    },
  ],
  finish: ({ slots, docs }) => {
    const doc = findDoc(docs, '출산·육아', (d) => Boolean(d.childcareData));
    const cd = doc?.childcareData;
    if (!doc || !cd) return { text: GUARD };
    const chosen = cd.phases.find((p) => p.phase === slots.phase) ?? cd.phases[0];
    const ordered = [chosen, ...cd.phases.filter((p) => p !== chosen)];
    const lines = chosen.items.map((i) => `- **${i.title}**: ${i.benefit}\n  신청: ${i.targetAndHow}`).join('\n');
    return {
      text: `**${PHASE_META[chosen.phase]?.label ?? chosen.phase}**에 챙기실 제도입니다.\n(${chosen.subtitle})\n\n${lines}\n\n다른 시기 항목은 아래 카드의 탭에서 확인하세요.`,
      richCard: { cardType: 'childcare', childcare: { ...cd, phases: ordered } },
      sourceTitles: [doc.title],
    };
  },
  retry: true,
};

// ============================================================================
// 5. 독감 예방접종 & 6. 휴양시설
// ============================================================================
function generalFinish(
  category: '독감 예방접종' | '휴양시설',
  docs: WelfareDocument[],
  labelFilter?: RegExp
): FinishResult {
  const doc = findDoc(docs, category, (d) => Boolean(d.generalData));
  const g = doc?.generalData;
  if (!doc || !g) return { text: GUARD };
  const picked = labelFilter ? g.keyPoints.filter((k) => labelFilter.test(k.label)) : [];
  const points = picked.length > 0 ? picked : g.keyPoints;
  const lines = points.map((k) => `- **${k.label}**: ${k.value}`).join('\n');
  return {
    text: `**${g.badge}**\n\n${lines}`,
    richCard: { cardType: 'general', general: { title: doc.title, category: doc.category, data: g } },
    sourceTitles: [doc.title],
  };
}

const fluScenario: Scenario = {
  id: 'flu',
  emoji: '💉',
  label: '독감 예방접종',
  keywords: ['독감', '예방접종', '백신', '접종', '인플루엔자'],
  questions: [],
  finish: ({ docs }) => generalFinish('독감 예방접종', docs),
};

const resortScenario: Scenario = {
  id: 'resort',
  emoji: '🏖️',
  label: '휴양시설(콘도)',
  keywords: ['휴양', '콘도', '리조트', '숙박', '소노', '한화리조트', '리솜', '켄싱턴'],
  intro: '휴양시설 안내해 드릴게요.\n',
  questions: [
    {
      id: 'topic',
      text: '어떤 내용이 궁금하세요?',
      options: () => [
        { value: 'apply', label: '법인 콘도 신청 방법', keywords: ['신청', '예약', '방법'] },
        { value: 'peak', label: '성수기 배정', keywords: ['성수기', '여름', '겨울', '추첨'] },
        { value: 'support', label: '숙박비 지원', keywords: ['숙박비', '지원금', '지원'] },
      ],
    },
  ],
  finish: ({ slots, docs }) =>
    generalFinish(
      '휴양시설',
      docs,
      slots.topic === 'apply' ? /신청|제휴/ : slots.topic === 'peak' ? /성수기|배정/ : /숙박|지원/
    ),
  retry: true,
};

const insuranceScenario: Scenario = {
  id: 'insurance',
  emoji: '🛡️',
  label: '직원 단체보험',
  keywords: [
    '단체보험', '직원 단체보험', '단체 보험', '보험', '실손형', '정액형', '정액보장',
    '실손의료비', '실손', '보험청구', '보험금', '청구방법', '제출서류', '입원일당',
    '수술비', '골절진단비', '공상진단비', '도수치료', '비급여주사', '롯데손해',
  ],
  intro: '2026년도 파주시 **직원 단체보험** 안내해 드릴게요. (현 롯데손해보험 기준 참고 · 추후 확정 자료 반영 예정)\n',
  questions: [
    {
      id: 'topic',
      text: '어떤 내용을 확인하시겠어요? (실손형·정액형 보장 비교 또는 보험청구방법을 선택해 주세요)',
      options: () => [
        { value: 'silson', label: '선택1 · 실손형 보장내역', keywords: ['실손형', '실손', '선택1', '도수', '주사', '3대 비급여', '비급여'] },
        { value: 'jeongaek', label: '선택2 · 정액형 보장내역', keywords: ['정액형', '선택2', '입원일당', '수술비', '수술입원'] },
        { value: 'mandatory', label: '전직원 의무가입 (정액보장형)', keywords: ['의무', '정액보장', '암진단', '뇌졸중', '심근경색', '공상', '골절', '통풍', '출산축하'] },
        { value: 'claim', label: '보험청구방법 · 기본 제출 서류', keywords: ['청구', '서류', '제출', '접수', '어떻게 청구', '영수증', '진단서'] },
        { value: 'all', label: '전체 보장 한눈에 보기', keywords: ['전체', '비교', '한눈에', '다 보여', '차이'] },
      ],
    },
  ],
  finish: ({ slots, docs }) => {
    const doc = findDoc(docs, '직원 단체보험', () => true);
    const card: ChatRichCard | undefined = doc?.generalData
      ? { cardType: 'general', general: { title: doc.title, category: doc.category, data: doc.generalData } }
      : undefined;
    const sourceTitles = doc ? [doc.title] : [];
    const topic = slots.topic || 'all';

    if (topic === 'silson') {
      return {
        text:
          `### 📋 (선택1) 실손형 보장보험 안내\n` +
          `*(4세대 → 5세대 전환 가능성 있음 · 현 롯데손해보험 기준 참고)*\n\n` +
          `- **급여 실손의료비:** 급여 **80% 지급** (자기부담률 20%)\n` +
          `  · 입원의료비 **연간 3,000만원 한도** / 통원의료비 **회당 15만원 한도** (급여·비급여 합산)\n` +
          `  · 통원 최소 공제: 병의원급 1만원 / 상급·종합병원 2만원 (질병·출산 포함·상해, 3대 비급여 제외)\n` +
          `- **비급여 실손의료비:** 비급여 **70% 지급** (자기부담률 30%)\n` +
          `  · 입원 3,000만원 / 통원 회당 15만원 한도 (통원 최소 공제 3만원, 3대 비급여 제외)\n` +
          `- **3대 비급여 (자기부담률 30%):**\n` +
          `  · 비급여 도수 · 체외충격파 · 증식치료: **연간 350만원 한도**\n` +
          `  · 비급여 주사료: **연간 250만원 한도**\n` +
          `  · 비급여 MRI / MRA: **연간 300만원 한도**\n\n` +
          `> ⚠️ **유의사항:** 개인실손보험과 중복될 경우 **개인실손과 비례하여 보장**되며, 최초 선택 후 보험기간(\`'27.2.7. ~ '28.2.6.\`) 중 변경할 수 없습니다.`,
        richCard: card,
        sourceTitles,
      };
    }

    if (topic === 'jeongaek') {
      return {
        text:
          `### 📋 (선택2) 정액형 보장보험 안내\n` +
          `*(현 롯데손해보험 기준 참고 · 개인실손 중복 여부와 무관하게 정액 지급)*\n\n` +
          `- **입원일당 (출산 제외):**\n` +
          `  · **상해입원일당:** 1일당 **3만원** (180일 한도)\n` +
          `  · **질병입원일당:** 1일당 **3만원** (180일 한도)\n` +
          `  · **수술입원일당:** 수술 동반 입원 시 1일당 **10만원** (입원 1일째부터 20일 한도)\n` +
          `- **수술비:** 질병 · 상해로 수술 시 **50만원**\n\n` +
          `> ⚠️ **유의사항:** 최초 선택 후 보험기간(\`'27.2.7. ~ '28.2.6.\`) 중 실손형으로 변경할 수 없습니다.`,
        richCard: card,
        sourceTitles,
      };
    }

    if (topic === 'mandatory') {
      return {
        text:
          `### 🛡️ 전직원 의무가입 (정액보장형) 주요 보장내역\n` +
          `*(현 롯데손해보험 기준 참고 · 추후 내용 변동 가능)*\n\n` +
          `- **상해사망:** 1억원 / **상해후유장해:** 1억원(×지급률, 3~100%)\n` +
          `- **질병사망:** 5천만원 / **질병후유장해:** 5천만원(×지급률, 3~79%)\n` +
          `- **암진단비:** 1천5백만원(×지급률 · 암/갑상선암/경계성종양/기타피부암/제자리암 최초 1회)\n` +
          `- **뇌졸중:** 1천5백만원 (최초 1회, 재진단비 포함)\n` +
          `- **급성심근경색:** 1천5백만원 (최초 1회, 재진단비 포함)\n` +
          `- **공상진단비:** 100만원 (공무로 공상 확정 시, 산재 대상자 포함)\n` +
          `- **골절진단비:** 30만원 (상해 골절 진단 시)\n` +
          `- **통풍진단비:** 100만원 (최초 1회한)\n` +
          `- **외상후 스트레스진단:** 100만원\n` +
          `- **출산축하금:** 100만원 (피보험자 및 배우자 자녀 출산 시)`,
        richCard: card,
        sourceTitles,
      };
    }

    if (topic === 'claim') {
      return {
        text:
          `### 📝 직원 단체보험 청구방법 및 기본 제출 서류 안내\n` +
          `*(※ 확정 보험사·콜센터·전용 청구 링크 등 세부 자료는 추후 업데이트 예정입니다.)*\n\n` +
          `**1. 보험청구방법 (예정 안내)**\n` +
          `- 확정 보험사 **모바일 앱 / 홈페이지** 사진 첨부 간편 청구, **팩스·이메일**, 또는 전담 담당자 경유 접수\n` +
          `- 청구 문의: 행정지원과 직원복지팀(\`031-940-4152\`) *(확정 보험사 직통번호 추후 반영 예정)*\n\n` +
          `**2. 기본 제출 서류 체크리스트**\n` +
          `- **공통 서류:** 보험금 청구서(개인정보 동의서 포함), 신분증 사본, 본인 명의 통장 사본\n` +
          `- **실손형 (입원·통원):** 진료비 계산서·영수증, 진료비 세부내역서, 약제비 영수증(처방전) *(통원 10만원 초과·입원 시 질병분류코드 기재 진단서 또는 통원확인서)*\n` +
          `- **정액형 (입원일당·수술비):** 입퇴원확인서, 수술확인서 또는 진단서\n` +
          `- **진단비·출산축하금:** 진단서(병명·진단코드 기재) 및 조직검사결과지(암 등) / 출생증명서 또는 가족관계증명서(출산축하금)`,
        richCard: card,
        sourceTitles,
      };
    }

    return {
      text:
        `### 🛡️ 2026년도 파주시 직원 단체보험 한눈에 보기\n` +
        `*(현 롯데손해보험 기준 참고 · 추후 계약·청구 자료 확정 시 업데이트 예정)*\n\n` +
        `**① 전직원 의무가입 (정액보장형)**\n` +
        `상해사망 1억 · 질병사망 5천만 · 암/뇌졸중/심근경색 1,500만 · 공상/통풍/외상후스트레스/출산축하금 각 100만 · 골절 30만\n\n` +
        `**② 선택1 · 실손형** *(개인실손 중복 시 비례보상)*\n` +
        `급여 80% / 비급여 70% (입원 연 3,000만 · 통원 회당 15만) + 3대 비급여(도수·체외충격파·증식 연 350만 / 주사료 연 250만 / MRI·MRA 연 300만, 자기부담 30%)\n\n` +
        `**③ 선택2 · 정액형** *(출산 제외 · 기간 중 변경 불가)*\n` +
        `상해·질병 입원일당 3만원(180일) · 수술입원일당 10만원(20일) · 수술비 50만원\n\n` +
        `**④ 보험청구 및 기본 서류**\n` +
        `공통(청구서·신분증·통장사본) + 유형별(영수증·세부내역서 / 진단서·입퇴원·수술확인서). 세부 청구처는 추후 확정 자료 반영 예정입니다.`,
      richCard: card,
      sourceTitles,
    };
  },
  retry: true,
};

// ============================================================================
// 엔진 API
// ============================================================================
const SCENARIOS: Record<ScenarioId, Scenario> = {
  funeral: funeralScenario,
  shuttle: shuttleScenario,
  health: healthScenario,
  childcare: childcareScenario,
  flu: fluScenario,
  resort: resortScenario,
  insurance: insuranceScenario,
};

const MENU_ORDER: ScenarioId[] = ['funeral', 'shuttle', 'health', 'insurance', 'childcare', 'flu', 'resort'];
const DETECT_PRIORITY: ScenarioId[] = ['funeral', 'insurance', 'flu', 'shuttle', 'childcare', 'resort', 'health'];

export const HOME_TEXT =
  '안녕하세요, **파주 복지비서**입니다. 무엇을 도와 드릴까요?\n자주 찾는 서비스를 눌러 주시거나, 아래 입력창에 편하게 말씀해 주세요.';

export function homeTurn(): TurnResult {
  return {
    session: null,
    text: HOME_TEXT,
    quickReplies: MENU_ORDER.map((id) => ({
      label: `${SCENARIOS[id].emoji} ${SCENARIOS[id].label}`,
      value: id,
      kind: 'start' as const,
    })),
  };
}

export function isGreetingOrHome(text: string): boolean {
  return /^(안녕|하이|hi|hello|도움|도와|처음|메뉴|홈|시작)/i.test(text.trim());
}

const EXPLICIT_SWITCH_KEYWORDS: Record<ScenarioId, string[]> = {
  funeral: ['장례', '장제', '상조', '부고', '빈소', '경조휴가'],
  shuttle: ['셔틀', '통근버스', '통근 버스', '셔틀버스'],
  health: ['건강검진', '협약병원', '검진병원', '병원 추천', '병원 비교'],
  childcare: ['출산', '육아', '모성보호', '어린이집', '육아휴직', '육아시간'],
  flu: ['독감', '예방접종', '인플루엔자'],
  resort: ['휴양시설', '콘도', '리조트'],
  insurance: ['단체보험', '직원 단체보험', '실손형', '정액형', '보험청구', '보험금'],
};

/**
 * 이미 특정 복지 시나리오를 진행 중일 때는 사용자가 다른 서비스명을 명시적으로 말한 경우에만 전환
 */
export function detectExplicitScenarioSwitch(
  text: string,
  currentId: ScenarioId
): ScenarioId | null {
  const t = text.toLowerCase();
  if (currentId !== 'health' && isHealthCompareIntent(text)) return 'health';
  for (const id of DETECT_PRIORITY) {
    if (id === currentId) continue;
    if (EXPLICIT_SWITCH_KEYWORDS[id].some((kw) => t.includes(kw))) {
      return id;
    }
  }
  return null;
}

export function detectScenario(text: string): ScenarioId | null {
  if (isHealthCompareIntent(text)) return 'health';
  const t = text.toLowerCase();
  let best: { id: ScenarioId; score: number } | null = null;
  for (const id of DETECT_PRIORITY) {
    const score = SCENARIOS[id].keywords.reduce((s, k) => (t.includes(k) ? s + k.length : s), 0);
    if (score > 0 && (!best || score > best.score)) best = { id, score };
  }
  return best ? best.id : null;
}

function progress(
  id: ScenarioId,
  slots: Record<string, string>,
  docs: WelfareDocument[],
  prefix = ''
): TurnResult {
  const sc = SCENARIOS[id];
  for (const q of sc.questions) {
    if (slots[q.id] !== undefined) continue;
    const opts = q.options({ slots, docs });
    if (opts.length === 0) {
      slots[q.id] = '';
      continue;
    }
    const auto = pickByText(opts, slots._text || '');
    if (auto) {
      slots[q.id] = auto.value;
      continue;
    }
    if (opts.length === 1) {
      slots[q.id] = opts[0].value;
      continue;
    }
    return {
      session: { id, slots, pending: q.id },
      text: prefix + q.text,
      quickReplies: [
        ...opts.map((o) => ({ label: o.label, value: o.value, kind: 'answer' as const })),
        HOME_REPLY,
      ],
    };
  }
  const res = sc.finish({ slots, docs });
  const again: QuickReply[] = sc.retry
    ? [{ label: '🔁 다른 조건으로 다시', value: id, kind: 'start' }]
    : [];
  return { session: null, ...res, quickReplies: [...again, HOME_REPLY] };
}

export function startScenario(id: ScenarioId, docs: WelfareDocument[], text = ''): TurnResult {
  const sc = SCENARIOS[id];
  const slots: Record<string, string> = {
    _text: text,
    ...(sc.prefill ? sc.prefill(text, docs) : {}),
  };

  // 건강검진 시나리오: 비교 요청이면 전체 비교표 즉시 표시, 3조건이 모두 채워졌으면 바로 추천, 아니면 1단계 통합 선택 카드 제공
  if (id === 'health') {
    if (slots.compareAll === '1') {
      return buildAllHospitalsCompareTurn(docs);
    }
    if (slots.region && slots.exam && slots.weekend) {
      const res = sc.finish({ slots, docs });
      return {
        session: null,
        ...res,
        quickReplies: [
          { label: '🔁 다른 조건으로 다시', value: 'health', kind: 'start' },
          HEALTH_COMPARE_REPLY,
          HOME_REPLY,
        ],
      };
    }
    return buildHealthFilterTurn(slots, docs, sc.intro ?? '');
  }

  // 통근 셔틀버스 시나리오: 특정 정류장이 바로 매칭되지 않은 경우 인터랙티브 지도·구글맵 찾기 카드를 함께 표시
  if (id === 'shuttle') {
    const turn = progress(id, slots, docs, sc.intro ?? '');
    if (turn.session && !turn.richCard) {
      const t = text.toLowerCase();
      const wantsDest = t.includes('가고 싶은') || t.includes('가고싶') || t.includes('목적지') || t.includes('퇴근');
      const mapCard = buildShuttleMapCard(docs, wantsDest ? 'destination' : 'my_location');
      if (mapCard) {
        return { ...turn, richCard: mapCard };
      }
    }
    return turn;
  }

  return progress(id, slots, docs, sc.intro ?? '');
}

export function answerQuestion(
  session: ScenarioSession,
  input: { value?: string; text?: string },
  docs: WelfareDocument[]
): TurnResult | null {
  const sc = SCENARIOS[session.id];
  const slots = { ...session.slots };

  // 건강검진 1단계 통합 선택 대기 중 채팅창에 직접 입력한 경우 처리
  if (session.id === 'health' && session.pending === 'health_all') {
    if (!input.text) return null;
    const otherIntent = detectScenario(input.text);
    if (otherIntent && otherIntent !== 'health') return null;

    if (isHealthCompareIntent(input.text)) {
      return buildAllHospitalsCompareTurn(docs);
    }

    const parsed = parseHealthSlotsFromText(input.text);
    const hasParsedHealth = Boolean(
      parsed.region || parsed.exam || parsed.customExamLabel || parsed.weekend
    );
    if (!hasParsedHealth) return null;

    const merged: Record<string, string> = {
      ...slots,
      ...parsed,
    };
    if (!merged.region) merged.region = 'any';
    if (!merged.weekend) merged.weekend = 'weekday';
    if (!merged.exam) merged.exam = 'none';

    const res = sc.finish({ slots: merged, docs });
    return {
      session: null,
      ...res,
      quickReplies: [
        { label: '🔁 다른 조건으로 다시', value: 'health', kind: 'start' },
        HEALTH_COMPARE_REPLY,
        HOME_REPLY,
      ],
    };
  }

  const q = sc.questions.find((x) => x.id === session.pending);
  if (!q) return null;

  // 셔틀 시나리오에서 자유 텍스트로 출발 동네/역/목적지를 말한 경우 최인접 정류장으로 즉시 연결!
  if (session.id === 'shuttle' && input.text && !input.value) {
    const { routes } = shuttleRoutes(docs);
    const preferredDir: '출근' | '퇴근' | undefined =
      slots.direction === 'pm' ? '퇴근' : slots.direction === 'am' ? '출근' : undefined;
    const resolved = resolveNearestShuttleStop(input.text, routes, preferredDir);
    if (resolved) {
      slots.direction = resolved.direction;
      slots.route = resolved.route.routeId;
      slots.stop = resolved.station;
      if (!resolved.isExact) {
        slots.nearestPlace = resolved.placeLabel || input.text;
        slots.nearestNote = resolved.note || '';
      }
      return progress('shuttle', slots, docs);
    }
  }

  // 건강검진 시나리오에서 검사/질환 질문에 자유 텍스트(예: "유방암", "폐질환", "치매", "PET-CT")를 입력한 경우 수용
  if (session.id === 'health' && session.pending === 'exam' && input.text && !input.value) {
    const presetChosen = pickByText(q.options({ slots, docs }), input.text);
    if (presetChosen) {
      slots.exam = presetChosen.value;
      return progress('health', slots, docs);
    }
    const custom = extractCustomExamFromText(input.text);
    const label = custom?.label || input.text.trim();
    const terms = custom?.terms || [input.text.trim()];
    slots.exam = 'custom';
    slots.customExamLabel = label;
    slots.customExamTerms = terms.join('|');
    return progress('health', slots, docs);
  }

  const opts = q.options({ slots, docs });
  const chosen =
    input.value !== undefined
      ? opts.find((o) => o.value === input.value) ?? null
      : pickByText(opts, input.text ?? '');
  if (!chosen) return null;
  slots[q.id] = chosen.value;
  return progress(session.id, slots, docs);
}

export function repromptQuestion(
  session: ScenarioSession,
  docs: WelfareDocument[],
  unmatchedText?: string
): TurnResult {
  const slots = { ...session.slots };
  const quoted = unmatchedText?.trim() ? `**'${unmatchedText.trim()}'**` : '입력하신 내용';

  if (session.id === 'health' && session.pending === 'health_all') {
    return buildHealthFilterTurn(
      slots,
      docs,
      `${quoted}은(는) 현재 건강검진 안내에서 확인할 수 없어요.\n아래 카드에서 조건을 직접 클릭하시거나, 다른 복지 분야를 원하시면 [🏠 처음으로]를 눌러 주세요.\n\n`
    );
  }

  if (session.id === 'shuttle') {
    const cleanQuery = unmatchedText?.trim() || '';
    const turn = progress(
      session.id,
      slots,
      docs,
      cleanQuery
        ? `등록된 2027년 통근버스 정류장 목록에 ${quoted}이(가) 직접 포함되어 있지는 않습니다.\n대신 아래 지도에서 ${quoted} 위치를 찾아 **가장 가까운 정류장과 구글맵 도보 길찾기**를 바로 확인해 보세요! (지도에서 직접 클릭하셔도 됩니다.)\n\n`
        : `등록된 2027년 통근버스 노선 자료에서 입력하신 위치를 찾지 못했어요. 아래 지도에서 위치를 직접 클릭하시거나 가까운 동·마을·역 이름을 말씀해 주세요.\n\n`
    );
    const mapCard = buildShuttleMapCard(docs, 'destination', cleanQuery || undefined);
    return mapCard ? { ...turn, richCard: mapCard } : turn;
  }

  return progress(
    session.id,
    slots,
    docs,
    `${quoted}은(는) 현재 진행 중인 **${SCENARIOS[session.id].label}** 안내 자료에서 확인할 수 없습니다. 아래 선택지 중에서 골라 주시거나 [🏠 처음으로]를 눌러 주세요.\n\n`
  );
}
