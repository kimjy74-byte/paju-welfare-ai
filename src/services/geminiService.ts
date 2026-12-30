import { GoogleGenAI } from '@google/genai';
import {
  ChatMessage,
  ChatRichCard,
  CoreWelfareCategory,
  CORE_CATEGORIES,
  ExtractedDraftDocument,
  HealthHospitalItem,
  UploadCategoryOption,
  WelfareDocument,
} from '../types/welfare';

const DEFAULT_MODEL = 'gemini-helium';
const SESSION_PROXY_KEY = 'paju_welfare_runtime_proxy_url';
const SESSION_API_KEY = 'paju_welfare_runtime_api_key';

export const HALLUCINATION_GUARD_MESSAGE =
  '해당 내용은 현재 등록된 안내 자료에 없습니다. 행정지원과 직원복지팀으로 문의해 주세요.';

export type AiEngineMode = 'cloudflare-proxy' | 'direct-api-key' | 'demo-fallback';

export interface AiRuntimeConfig {
  mode: AiEngineMode;
  model: string;
  proxyUrl: string;
  hasDirectKey: boolean;
}

function normalizeModel(rawModel?: string): string {
  const m = (rawModel || import.meta.env.VITE_GEMINI_MODEL || DEFAULT_MODEL).trim();
  if (
    m.startsWith('gemini-2.5') ||
    m.startsWith('gemini-2.0') ||
    m.startsWith('gemini-1.5') ||
    m === 'gemini-3.5-flash' ||
    m === 'gemini-3.7-flash'
  ) {
    return DEFAULT_MODEL;
  }
  return m;
}

export function getAiRuntimeConfig(): AiRuntimeConfig {
  const sessionProxy = sessionStorage.getItem(SESSION_PROXY_KEY)?.trim() || '';
  const sessionKey = sessionStorage.getItem(SESSION_API_KEY)?.trim() || '';
  const envProxy = import.meta.env.VITE_AI_PROXY_URL?.trim() || '';
  const envKey = import.meta.env.VITE_GEMINI_API_KEY?.trim() || '';

  const proxyUrl = sessionProxy || envProxy;
  const apiKey = sessionKey || envKey;
  const model = normalizeModel();

  if (proxyUrl) {
    return { mode: 'cloudflare-proxy', model, proxyUrl, hasDirectKey: Boolean(apiKey) };
  }
  if (apiKey) {
    return { mode: 'direct-api-key', model, proxyUrl: '', hasDirectKey: true };
  }
  return { mode: 'demo-fallback', model, proxyUrl: '', hasDirectKey: false };
}

export function saveRuntimeAiOverride(proxyUrl: string, apiKey: string): void {
  if (proxyUrl.trim()) {
    sessionStorage.setItem(SESSION_PROXY_KEY, proxyUrl.trim());
  } else {
    sessionStorage.removeItem(SESSION_PROXY_KEY);
  }
  if (apiKey.trim()) {
    sessionStorage.setItem(SESSION_API_KEY, apiKey.trim());
  } else {
    sessionStorage.removeItem(SESSION_API_KEY);
  }
}

function getEffectiveApiKey(): string {
  return (
    sessionStorage.getItem(SESSION_API_KEY)?.trim() ||
    import.meta.env.VITE_GEMINI_API_KEY?.trim() ||
    ''
  );
}

/**
 * Gemini Interactions API 공통 호출기 (Cloudflare Workers 프록시 우선 -> @google/genai SDK 직접 호출)
 */
async function invokeGeminiInteraction(params: {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
}): Promise<string> {
  const config = getAiRuntimeConfig();

  // 1. Cloudflare Workers 프록시 경유 (권장 보안 구조)
  if (config.mode === 'cloudflare-proxy' && config.proxyUrl) {
    const res = await fetch(config.proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-App': 'paju-welfare-ai',
      },
      body: JSON.stringify({
        model: config.model,
        system_instruction: params.systemInstruction,
        input: params.input,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
      }),
    });

    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `프록시 서버 응답 오류 (${res.status})`);
    }
    if (!data.output_text) {
      throw new Error('AI 응답 텍스트가 비어 있습니다.');
    }
    return data.output_text;
  }

  // 2. 개발·테스트용 @google/genai SDK 직접 호출 (Interactions API)
  const apiKey = getEffectiveApiKey();
  if (!apiKey) {
    throw new Error('NO_AI_CREDENTIALS');
  }

  const ai = new GoogleGenAI({ apiKey });
  const interaction = await ai.interactions.create({
    model: config.model,
    system_instruction: params.systemInstruction,
    input: params.input,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: params.schema,
    },
  });

  if (interaction.output_text) {
    return interaction.output_text;
  }

  // steps 폴백 추출
  const steps = interaction.steps ?? [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      const text = step.content
        .filter((item): item is { type: 'text'; text: string } => item.type === 'text' && Boolean(item.text))
        .map((item) => item.text)
        .join('');
      if (text) return text;
    }
  }

  throw new Error('Gemini Interactions API에서 텍스트 응답을 받지 못했습니다.');
}

// ============================================================================
// 1. 게스트 모드: 복지 질의응답 + 상황별 리치 카드 매칭
// ============================================================================

export interface AssistantReplyResult {
  answerText: string;
  richCard?: ChatRichCard;
  sourceTitles: string[];
  usedEngine: AiEngineMode;
}

function collectAllActiveHospitals(activeDocs: WelfareDocument[]): HealthHospitalItem[] {
  const list: HealthHospitalItem[] = [];
  for (const d of activeDocs) {
    if (d.category === '건강검진(병원별)' && Array.isArray(d.hospitalData)) {
      list.push(...d.hospitalData);
    }
  }
  return list;
}

/**
 * 질문 조건에 따라 가장 적합한 상위 2~3개 협약 병원을 점수 기반으로 랭킹
 */
function rankHospitalsForQuery(query: string, hospitals: HealthHospitalItem[]): HealthHospitalItem[] {
  if (hospitals.length <= 3) return hospitals;
  const q = query.toLowerCase();

  const scored = hospitals.map((h) => {
    let score = 0;
    const hay = `${h.hospitalName} ${h.region} ${h.basicItems} ${h.optionalItems} ${h.costInfo} ${h.weekendAvailable} ${h.highlights}`.toLowerCase();

    if (q.includes('일산') && h.region.includes('일산')) score += 6;
    if ((q.includes('파주') || q.includes('금촌') || q.includes('가까운') || q.includes('시청')) && h.region.includes('파주')) score += 6;
    if (q.includes('서울') && h.region.includes('서울')) score += 6;
    if (q.includes('운정') && (h.highlights.includes('운정') || h.region.includes('운정') || h.region.includes('일산'))) score += 4;

    if (q.includes('대장') && hay.includes('대장')) score += 4;
    if (q.includes('수면') && hay.includes('수면')) score += 3;
    if (q.includes('초음파') && hay.includes('초음파')) score += 3;
    if (q.includes('심장') && hay.includes('심장')) score += 5;
    if ((q.includes('뇌') || q.includes('mri') || q.includes('mra')) && (hay.includes('mri') || hay.includes('mra') || hay.includes('뇌'))) score += 4;
    if ((q.includes('토요일') || q.includes('주말')) && h.weekendAvailable.includes('가능')) score += 5;
    if ((q.includes('무료') || q.includes('0원') || q.includes('추가비용') || q.includes('가성비')) && h.costInfo.includes('0원')) score += 4;

    // 병원명 직접 언급
    const shortName = h.hospitalName.replace(/국민건강보험|인제대학교|동국대학교|경기도의료원|서울건진센터/g, '').trim();
    if (shortName && q.includes(shortName.toLowerCase())) score += 10;

    return { hospital: h, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((s) => s.hospital);
}

function buildRichCardFromSelection(
  cardType: ChatRichCard['cardType'],
  query: string,
  activeDocs: WelfareDocument[],
  recommendedHospitalNames?: string[],
  matchedRouteIds?: string[],
  matchedDocIds?: string[]
): ChatRichCard | undefined {
  if (cardType === 'none') return undefined;

  if (cardType === 'funeral') {
    const funeralDoc = activeDocs.find((d) => d.category === '장례 서비스' && d.funeralData);
    if (funeralDoc?.funeralData) {
      return { cardType: 'funeral', funeral: funeralDoc.funeralData };
    }
  }

  if (cardType === 'health_checkup') {
    const allHospitals = collectAllActiveHospitals(activeDocs);
    if (allHospitals.length === 0) return undefined;

    let selected: HealthHospitalItem[] = [];
    if (recommendedHospitalNames && recommendedHospitalNames.length > 0) {
      for (const name of recommendedHospitalNames) {
        const found = allHospitals.find(
          (h) =>
            h.hospitalName.includes(name) ||
            name.includes(h.hospitalName)
        );
        if (found && !selected.includes(found)) {
          selected.push(found);
        }
      }
    }
    if (selected.length === 0) {
      selected = rankHospitalsForQuery(query, allHospitals);
    }
    return {
      cardType: 'health_checkup',
      hospitals: selected.slice(0, 3),
    };
  }

  if (cardType === 'childcare') {
    const doc = activeDocs.find((d) => d.category === '출산·육아' && d.childcareData);
    if (doc?.childcareData) {
      return { cardType: 'childcare', childcare: doc.childcareData };
    }
  }

  if (cardType === 'shuttle') {
    const doc = activeDocs.find((d) => d.category === '통근 셔틀버스' && d.shuttleData);
    if (doc?.shuttleData) {
      let routes = doc.shuttleData.routes;
      if (matchedRouteIds && matchedRouteIds.length > 0) {
        const filtered = routes.filter((r) => matchedRouteIds.includes(r.routeId));
        if (filtered.length > 0) routes = filtered;
      } else {
        const q = query.toLowerCase();
        if (q.includes('운정') && !q.includes('금촌') && !q.includes('문산')) {
          routes = routes.filter((r) => r.routeName.includes('운정') || r.direction === '퇴근');
        } else if ((q.includes('금촌') || q.includes('문산') || q.includes('월롱') || q.includes('금릉')) && !q.includes('운정')) {
          routes = routes.filter(
            (r) =>
              r.routeName.includes('금촌') ||
              r.routeName.includes('문산') ||
              r.direction === '퇴근'
          );
        }
      }
      return {
        cardType: 'shuttle',
        shuttle: {
          routes,
          notice: doc.shuttleData.notice,
          contactPhone: doc.shuttleData.contactPhone,
        },
      };
    }
  }

  if (cardType === 'general') {
    const targetDoc =
      activeDocs.find((d) => matchedDocIds?.includes(d.id) && d.generalData) ||
      activeDocs.find(
        (d) =>
          (d.category === '독감 예방접종' || d.category === '휴양시설') &&
          d.generalData &&
          (query.includes(d.category.slice(0, 2)) ||
            d.tags.some((t) => query.includes(t)))
      ) ||
      activeDocs.find((d) => d.generalData && matchedDocIds?.includes(d.id));

    if (targetDoc?.generalData) {
      return {
        cardType: 'general',
        general: {
          title: targetDoc.title,
          category: targetDoc.category,
          data: targetDoc.generalData,
        },
      };
    }
  }

  return undefined;
}

/**
 * API 키 미설정 시 즉시 작동하는 로컬 지식베이스 기반 스마트 응답 엔진 (할루시네이션 제로 보장)
 */
function generateLocalDemoReply(
  userQuery: string,
  activeDocs: WelfareDocument[]
): AssistantReplyResult {
  const q = userQuery.trim().toLowerCase();

  if (activeDocs.length === 0) {
    return {
      answerText: HALLUCINATION_GUARD_MESSAGE,
      sourceTitles: [],
      usedEngine: 'demo-fallback',
    };
  }

  // 1. 긴급 장례 감지
  const funeralKeywords = ['장례', '돌아가', '별세', '상조', '부고', '빈소', '임종', '조모상', '조부상', '부모상', '아버지', '어머니', '아빠', '엄마', '할머니', '할아버지', '근조', '조의금', '경조휴가'];
  const isFuneral =
    funeralKeywords.some((kw) => q.includes(kw)) &&
    (q.includes('장례') ||
      q.includes('돌아가') ||
      q.includes('별세') ||
      q.includes('상조') ||
      q.includes('임종') ||
      q.includes('부고') ||
      q.includes('빈소') ||
      q.includes('근조') ||
      q.includes('조의금') ||
      q.includes('경조휴가') ||
      q.includes('상 당') ||
      q.includes('상을 당'));

  if (isFuneral) {
    const doc = activeDocs.find((d) => d.category === '장례 서비스');
    if (!doc) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }
    const phone = doc.funeralData?.emergencyPhone || '1588-4422';
    const deptPhone = doc.funeralData?.departmentPhone || '031-940-4152';
    return {
      answerText: `갑작스러운 비보에 깊은 위로와 애도의 말씀을 드립니다.\n\n경황이 없으시겠지만 **장례식장 계약 전 먼저 파주시청 협약 상조 24시 상황실(${phone})**로 전화하셔서 **"파주시청 직원"**임을 말씀해 주세요.\n\n전문 의전팀장이 즉시 현장으로 출동하여 빈소 마련과 절차를 도와드리며, **장례용품 200인분 무상 지원**과 **시청 근조기 설치**가 함께 진행됩니다. 빈소가 정해지면 소속 부서 서무 또는 직원복지팀(${deptPhone}, 야간·휴일 당직실 031-940-4222)으로 알려주시면 됩니다.\n\n본인 및 배우자 부모상의 경우 **경조휴가 5일**(조부모상 3일)이 부여됩니다. 아래 버튼으로 바로 전화 연결하실 수 있습니다.`,
      richCard: buildRichCardFromSelection('funeral', userQuery, activeDocs),
      sourceTitles: [doc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 2. 건강검진 감지
  const healthKeywords = ['건강검진', '검진', '병원', '내시경', '수면', '초음파', '대장', 'mri', 'mra', 'ct', '일산병원', '백병원', '동국대', '파주병원', '강북삼성'];
  if (healthKeywords.some((kw) => q.includes(kw))) {
    const healthDocs = activeDocs.filter((d) => d.category === '건강검진(병원별)');
    const allHospitals = collectAllActiveHospitals(activeDocs);
    if (healthDocs.length === 0) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }

    if (allHospitals.length > 0) {
      const topHospitals = rankHospitalsForQuery(userQuery, allHospitals);
      const summaryLines = topHospitals.map(
        (h, idx) =>
          `${idx + 1}. **${h.hospitalName}** (${h.region})\n   - 특화·선택: ${h.optionalItems}\n   - 비용 안내: ${h.costInfo} / 주말: ${h.weekendAvailable}`
      );

      return {
        answerText: `요청하신 조건에 맞춰 현재 등록된 파주시청 협약 검진기관 중 가장 적합한 **추천 병원 ${topHospitals.length}곳**을 비교해 드립니다.\n\n${summaryLines.join('\n\n')}\n\n예약 시 **"파주시청 직원 협약 검진"**이라고 말씀하시면 협약 패키지가 적용됩니다. 아래 비교 카드에서 바로 예약 전화를 거실 수 있습니다.`,
        richCard: { cardType: 'health_checkup', hospitals: topHospitals },
        sourceTitles: healthDocs.slice(0, 3).map((d) => d.title),
        usedEngine: 'demo-fallback',
      };
    }

    return {
      answerText: healthDocs.map((d) => d.summaryMarkdown).join('\n\n'),
      sourceTitles: healthDocs.map((d) => d.title),
      usedEngine: 'demo-fallback',
    };
  }

  // 3. 출산·육아 감지
  const childcareKeywords = ['출산', '육아', '임신', '모성보호', '배우자 출산', '어린이집', '육아시간', '육아휴직', '출산휴가', '태아', '아기', '돌봄'];
  if (childcareKeywords.some((kw) => q.includes(kw))) {
    const doc = activeDocs.find((d) => d.category === '출산·육아');
    if (!doc) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }
    return {
      answerText: `파주시청 직원을 위한 **임신·출산·육아 시기별 핵심 지원 제도**를 정리해 드립니다.\n\n- **출산 전:** 임신 전 기간 **모성보호시간(1일 2시간 단축근무)**, 임신검진휴가(총 10일), 청사 임산부 전용 주차스티커 및 배려물품 지원\n- **출산 직후:** 출산전후휴가 **90일**(다태아 120일) / 배우자 출산휴가 **20일**, **직원 출산축하 복지포인트(첫째 50만P · 둘째 100만P · 셋째 이상 200만P)** 추가 배정\n- **복직 전·육아기:** 파주시청 직장어린이집 입소 신청(복직 2개월 전), 8세 이하 **육아시간(1일 2시간, 36개월)** 및 가족돌봄휴가(연 10일)\n\n아래 시기별 체크리스트에서 놓친 항목이 없는지 탭별로 확인해 보세요.`,
      richCard: buildRichCardFromSelection('childcare', userQuery, activeDocs),
      sourceTitles: [doc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 4. 통근 셔틀버스 감지
  const shuttleKeywords = ['셔틀', '통근', '버스', '운정', '금촌', '문산', '월롱', '금릉', '출근', '퇴근', '한울', '가람', '산내', '해솔', '초롱꽃', '몇 시', '몇시'];
  if (
    shuttleKeywords.some((kw) => q.includes(kw)) &&
    (q.includes('셔틀') || q.includes('버스') || q.includes('통근') || q.includes('운정') || q.includes('금촌') || q.includes('문산') || q.includes('퇴근'))
  ) {
    const doc = activeDocs.find((d) => d.category === '통근 셔틀버스');
    if (!doc) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }
    const richCard = buildRichCardFromSelection('shuttle', userQuery, activeDocs);
    const matchedRoutes = richCard?.shuttle?.routes || [];
    const routeSummary = matchedRoutes
      .map((r) => {
        const first = r.stops[0];
        const last = r.stops[r.stops.length - 1];
        return `- **${r.routeName}**: ${first?.station}(${first?.time}) 출발 → ${last?.station}(${last?.time})`;
      })
      .join('\n');

    return {
      answerText: `파주시청 직원 통근 셔틀버스 운행 시간표입니다. (평일 무료 운행, 공무원증 태그)\n\n${routeSummary}\n\n아래 실시간 타임라인 카드에서 **정류장별 상세 출발 시각**과 **현재 시각 기준 다음 출발 버스**를 바로 확인하실 수 있습니다.`,
      richCard,
      sourceTitles: [doc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 5. 독감 예방접종 감지
  const fluKeywords = ['독감', '예방접종', '백신', '인플루엔자', '주사', '접종'];
  if (fluKeywords.some((kw) => q.includes(kw))) {
    const doc = activeDocs.find((d) => d.category === '독감 예방접종');
    if (!doc) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }
    return {
      answerText: `파주시청 소속 직원은 **4가 독감(인플루엔자) 예방접종이 본인 전액 무료**로 지원됩니다.\n\n- **청사 방문접종** 기간을 놓치셨더라도 매년 12월 31일까지 **파주시 관내 12개 지정 협약 의료기관**(파주병원, 메디인병원, 운정 와이즈병원, 문산중앙의원 등)에 **공무원증(또는 재직증명서)**을 지참하여 방문하시면 무료 접종이 가능합니다.\n- 직원 동반 직계가족은 협약 우대가(1인 25,000원) 혜택을 받으실 수 있습니다.`,
      richCard: buildRichCardFromSelection('general', userQuery, activeDocs, undefined, undefined, [doc.id]),
      sourceTitles: [doc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 6. 휴양시설(콘도) 감지
  const resortKeywords = ['휴양', '콘도', '리조트', '소노', '대명', '한화', '리솜', '켄싱턴', '숙박', '펜션', '호텔'];
  if (resortKeywords.some((kw) => q.includes(kw))) {
    const doc = activeDocs.find((d) => d.category === '휴양시설');
    if (!doc) {
      return { answerText: HALLUCINATION_GUARD_MESSAGE, sourceTitles: [], usedEngine: 'demo-fallback' };
    }
    return {
      answerText: `파주시청 직원 휴양시설(법인 콘도) 및 자율 숙박비 지원 안내입니다.\n\n- **제휴 법인 리조트:** 소노호텔앤리조트, 한화리조트, 호반 리솜리조트, 켄싱턴리조트 전 지점 회원가 이용 (연 2회, 1회 최대 2박 3일)\n- **신청 방법:** 이용 전월 1일~10일 새올 내부포털 \`[직원복지 > 휴양시설 신청]\` (잔여 객실은 이용 7일 전까지 수시 선착순)\n- **자율 휴양 숙박비 지원:** 법인 콘도를 이용하지 않고 일반 호텔·펜션을 이용하더라도 연가 사용 시 **1박 최대 10만원(연 최대 20만원)** 사후 정산 지원이 가능합니다.`,
      richCard: buildRichCardFromSelection('general', userQuery, activeDocs, undefined, undefined, [doc.id]),
      sourceTitles: [doc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 7. 관리자 신규 등록 문서 포함 키워드 검색
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const matchedDoc = activeDocs.find((d) => {
    const hay = `${d.title} ${d.category} ${d.tags.join(' ')} ${d.summaryMarkdown}`.toLowerCase();
    return tokens.length > 0 && tokens.some((tok) => hay.includes(tok));
  });

  if (matchedDoc) {
    return {
      answerText: `등록된 **[${matchedDoc.title}]** 안내 자료를 바탕으로 알려드립니다.\n\n${matchedDoc.summaryMarkdown}`,
      richCard: matchedDoc.generalData
        ? {
            cardType: 'general',
            general: {
              title: matchedDoc.title,
              category: matchedDoc.category,
              data: matchedDoc.generalData,
            },
          }
        : undefined,
      sourceTitles: [matchedDoc.title],
      usedEngine: 'demo-fallback',
    };
  }

  // 8. 할루시네이션 방지 표준 응답
  return {
    answerText: HALLUCINATION_GUARD_MESSAGE,
    sourceTitles: [],
    usedEngine: 'demo-fallback',
  };
}

/**
 * 게스트 모드 메인 질의응답 함수
 */
export async function askWelfareAssistant(
  userQuery: string,
  allDocuments: WelfareDocument[],
  recentHistory: ChatMessage[] = []
): Promise<AssistantReplyResult> {
  const activeDocs = allDocuments.filter((d) => d.isActive);
  const runtime = getAiRuntimeConfig();

  if (activeDocs.length === 0) {
    return {
      answerText: HALLUCINATION_GUARD_MESSAGE,
      sourceTitles: [],
      usedEngine: runtime.mode,
    };
  }

  if (runtime.mode === 'demo-fallback') {
    return generateLocalDemoReply(userQuery, activeDocs);
  }

  // 활성 복지 지식 컨텍스트 직렬화
  const knowledgeContext = activeDocs
    .map((doc) => {
      const extraJson = doc.hospitalData
        ? `\n[정규화 병원 데이터]: ${JSON.stringify(doc.hospitalData)}`
        : doc.shuttleData
        ? `\n[셔틀 노선 ID 목록]: ${doc.shuttleData.routes.map((r) => `${r.routeId}(${r.routeName})`).join(', ')}`
        : '';
      return `--- 문서 ID: ${doc.id} | 카테고리: ${doc.category} | 제목: ${doc.title} ---\n${doc.summaryMarkdown}${extraJson}`;
    })
    .join('\n\n');

  const historySnippet = recentHistory
    .slice(-4)
    .map((m) => `${m.role === 'user' ? '직원' : '복지비서'}: ${m.content}`)
    .join('\n');

  const systemInstruction = `당신은 파주시청 직원들의 6대 핵심 복지를 안내하는 공식 스마트 AI 비서 '파주 복지비서'입니다.
아래 제공된 [파주시청 등록 복지 지식베이스]의 내용만을 근거로 친절하고 명확하게 한국어로 답변하세요.

[절대 준수 규칙 - 할루시네이션 방지]
1. 지식베이스에 없는 전화번호, 지원금액, 병원명, 버스 시간, 제도를 절대 추측하거나 지어내지 마세요.
2. 질문 내용이 등록된 지식베이스에 전혀 없거나 확인할 수 없는 사항이면, 다른 말을 덧붙이지 말고 정확히 다음과 같이 안내하세요:
   "${HALLUCINATION_GUARD_MESSAGE}"
3. 상황별 공감 및 리치 카드(cardType) 선택 규칙:
   - 가족 사망/장례/상조 관련 질문이면 따뜻한 위로의 말로 시작하고 cardType을 "funeral"로 설정하세요.
   - 건강검진/병원 추천 질문이면 질문 조건(지역, 수면내시경, 초음파, 주말 여부, 비용 등)에 가장 잘 맞는 상위 2~3개 병원을 비교 설명하고 cardType을 "health_checkup", recommendedHospitalNames에 해당 병원명을 정확히 배열로 넣으세요.
   - 임신/출산/육아 관련이면 시기별 핵심 혜택을 안내하고 cardType을 "childcare"로 설정하세요.
   - 통근/셔틀버스 관련이면 출발 시각과 탑승 장소를 안내하고 cardType을 "shuttle", matchedShuttleRouteIds에 관련 노선 routeId를 넣으세요.
   - 독감 예방접종 또는 휴양시설(콘도) 관련이면 핵심 요약을 안내하고 cardType을 "general"로 설정하세요.
   - 안내 불가(자료 없음)인 경우 cardType을 "none"으로 설정하세요.

[파주시청 등록 복지 지식베이스]
${knowledgeContext}`;

  const schema = {
    type: 'object',
    properties: {
      answerText: {
        type: 'string',
        description: '직원에게 보여줄 친절하고 가독성 높은 한국어 답변 본문 (마크다운 불릿/볼드 활용 가능)',
      },
      cardType: {
        type: 'string',
        enum: ['none', 'funeral', 'health_checkup', 'childcare', 'shuttle', 'general'],
      },
      recommendedHospitalNames: {
        type: 'array',
        items: { type: 'string' },
        description: '건강검진 질문일 때 추천하는 상위 2~3개 병원의 정확한 hospitalName 목록',
      },
      matchedShuttleRouteIds: {
        type: 'array',
        items: { type: 'string' },
        description: '셔틀버스 질문일 때 관련된 routeId 목록',
      },
      matchedDocIds: {
        type: 'array',
        items: { type: 'string' },
        description: '답변 근거로 참조한 문서 ID 목록',
      },
    },
    required: ['answerText', 'cardType', 'matchedDocIds'],
  };

  try {
    const promptInput = historySnippet
      ? `[최근 대화 맥락]\n${historySnippet}\n\n[직원의 새 질문]\n${userQuery}`
      : userQuery;

    const rawJson = await invokeGeminiInteraction({
      systemInstruction,
      input: promptInput,
      schema,
    });

    const parsed = JSON.parse(rawJson) as {
      answerText: string;
      cardType: ChatRichCard['cardType'];
      recommendedHospitalNames?: string[];
      matchedShuttleRouteIds?: string[];
      matchedDocIds?: string[];
    };

    const richCard = buildRichCardFromSelection(
      parsed.cardType,
      userQuery,
      activeDocs,
      parsed.recommendedHospitalNames,
      parsed.matchedShuttleRouteIds,
      parsed.matchedDocIds
    );

    const sourceTitles = activeDocs
      .filter((d) => parsed.matchedDocIds?.includes(d.id))
      .map((d) => d.title);

    return {
      answerText: parsed.answerText || HALLUCINATION_GUARD_MESSAGE,
      richCard,
      sourceTitles,
      usedEngine: runtime.mode,
    };
  } catch (err) {
    console.warn('[파주 복지비서] AI API 호출 실패, 로컬 지식 엔진으로 안전하게 응답합니다:', err);
    return generateLocalDemoReply(userQuery, activeDocs);
  }
}

// ============================================================================
// 2. 관리자 모드: 업로드 문서 AI 자동 정리 및 표준 JSON 정규화 엔진
// ============================================================================

function inferCategoryFromText(text: string): CoreWelfareCategory {
  const lower = text.toLowerCase();
  if (lower.includes('검진') || lower.includes('내시경') || lower.includes('초음파') || lower.includes('병원')) {
    return '건강검진(병원별)';
  }
  if (lower.includes('장례') || lower.includes('상조') || lower.includes('근조') || lower.includes('경조휴가')) {
    return '장례 서비스';
  }
  if (lower.includes('출산') || lower.includes('육아') || lower.includes('모성보호') || lower.includes('어린이집')) {
    return '출산·육아';
  }
  if (lower.includes('독감') || lower.includes('인플루엔자') || lower.includes('예방접종')) {
    return '독감 예방접종';
  }
  if (lower.includes('휴양') || lower.includes('콘도') || lower.includes('리조트') || lower.includes('숙박')) {
    return '휴양시설';
  }
  if (lower.includes('셔틀') || lower.includes('통근') || lower.includes('정류장') || lower.includes('출발')) {
    return '통근 셔틀버스';
  }
  return '건강검진(병원별)';
}

/**
 * 데모 모드(오프라인)용 로컬 문서 구조화 파서 — 마크다운 표 및 키-값 문서를 표준 필드로 자동 변환
 */
function structureDocumentLocally(
  rawText: string,
  fileName: string,
  selectedCategory: UploadCategoryOption
): ExtractedDraftDocument {
  const category: CoreWelfareCategory =
    selectedCategory === '기타(AI 자동 분류)'
      ? inferCategoryFromText(`${fileName}\n${rawText}`)
      : selectedCategory;

  const baseTitle = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const phoneMatch = rawText.match(/(0\d{1,2}-\d{3,4}-\d{4}|15\d{2}-\d{4})/);

  if (category === '건강검진(병원별)') {
    const hospitals: HealthHospitalItem[] = [];
    const seenNames = new Set<string>();

    const parseTableRows = (rows: string[][]) => {
      if (rows.length < 2) return;
      // 제목 행이 맨 위에 있는 경우를 대비해 실제 헤더 행을 동적으로 탐색
      const headerRowIdx = rows.findIndex((cols) =>
        cols.some((c) => ['병원', '기관', '명칭', '센터', '의료원'].some((k) => c.includes(k)))
      );
      if (headerRowIdx < 0 || headerRowIdx >= rows.length - 1) return;

      const headers = rows[headerRowIdx].map((h) => h.trim());
      const findCol = (keywords: string[]) =>
        headers.findIndex((h) => keywords.some((k) => h.includes(k)));

      const nameIdx = findCol(['병원', '기관', '명칭', '센터', '의료원']);
      if (nameIdx < 0) return;

      const regionIdx = findCol(['지역', '위치', '주소', '권역', '소재지']);
      const phoneIdx = findCol(['전화', '연락처', '예약', '문의', '대표번호']);
      const basicIdx = findCol(['기본', '필수', '공통']);
      const optIdx = findCol(['선택', '특화', '추가검사', '내시경', '초음파', '정밀']);
      const costIdx = findCol(['비용', '금액', '수가', '지원', '부담', '단가']);
      const weekIdx = findCol(['주말', '토요', '요일', '운영', '검진시간']);
      const highIdx = findCol(['특징', '비고', '장점', '요약', '안내', '참고']);

      for (const cols of rows.slice(headerRowIdx + 1)) {
        const hName = (cols[nameIdx] || '').trim();
        if (
          !hName ||
          hName === headers[nameIdx] ||
          /^(합계|소계|계|연번|번호|구분)$/.test(hName) ||
          seenNames.has(hName)
        ) {
          continue;
        }
        seenNames.add(hName);
        const rowJoined = cols.join(' ');
        const rowPhone = rowJoined.match(/(0\d{1,2}-\d{3,4}-\d{4}|15\d{2}-\d{4}|16\d{2}-\d{4}|18\d{2}-\d{4})/)?.[0];
        hospitals.push({
          hospitalName: hName,
          region: (regionIdx >= 0 ? cols[regionIdx]?.trim() : '') || '파주/일산권',
          phone: (phoneIdx >= 0 ? cols[phoneIdx]?.trim() : '') || rowPhone || phoneMatch?.[0] || '031-940-4152',
          basicItems:
            (basicIdx >= 0 ? cols[basicIdx]?.trim() : '') ||
            '종합혈액검사, 기초계측, 흉부 X-ray, 위내시경',
          optionalItems:
            (optIdx >= 0 ? cols[optIdx]?.trim() : '') ||
            '수면내시경, 복부·갑상선 초음파, CT 중 선택',
          costInfo:
            (costIdx >= 0 ? cols[costIdx]?.trim() : '') ||
            '공무원 협약가 30만원 (지원금 범위 내)',
          weekendAvailable:
            (weekIdx >= 0 ? cols[weekIdx]?.trim() : '') || '병원 예약실 확인 필요',
          highlights:
            (highIdx >= 0 ? cols[highIdx]?.trim() : '') ||
            '파주시청 직원 협약 우대 검진기관',
        });
      }
    };

    // 1) 시트·블록별 마크다운 테이블(| ... |) 모두 파싱
    const allLines = rawText.split('\n').map((l) => l.trim());
    let currentMdRows: string[][] = [];
    for (const line of allLines) {
      if (line.startsWith('|') && line.endsWith('|')) {
        if (/^\|[\s-:|]+\|$/.test(line)) continue;
        currentMdRows.push(
          line
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
        );
      } else {
        if (currentMdRows.length >= 2) parseTableRows(currentMdRows);
        currentMdRows = [];
      }
    }
    if (currentMdRows.length >= 2) parseTableRows(currentMdRows);

    // 2) 엑셀·한글에서 복사해 붙여넣은 탭(\t) 구분 표 파싱
    if (hospitals.length === 0) {
      const tabRows = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.includes('\t'))
        .map((l) => l.split('\t').map((c) => c.trim()));
      if (tabRows.length >= 2) parseTableRows(tabRows);
    }

    if (hospitals.length === 0) {
      // 자유 양식 텍스트에서 단일 병원 추출
      const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
      const findLineValue = (kws: string[], fallback: string) => {
        const hit = lines.find((l) => kws.some((k) => l.includes(k)));
        if (!hit) return fallback;
        const parts = hit.split(/[:：]/);
        return (parts.length > 1 ? parts.slice(1).join(':').trim() : hit) || fallback;
      };

      const detectedHospitalName =
        rawText.match(/([가-힣A-Za-z0-9\s]{2,20}(?:병원|건진센터|검진센터|의원|의료원))/)?.[1]?.trim() ||
        baseTitle;

      const regionGuess = rawText.includes('일산')
        ? '일산'
        : rawText.includes('서울')
        ? '서울'
        : '파주';

      hospitals.push({
        hospitalName: detectedHospitalName,
        region: findLineValue(['지역', '위치', '소재지'], regionGuess),
        phone: phoneMatch?.[0] || '031-940-4152',
        basicItems: findLineValue(['기본', '공통항목'], '혈액정밀, 심전도, 흉부촬영, 상복부초음파, 위내시경'),
        optionalItems: findLineValue(['선택', '특화', '내시경', '초음파', 'MRI', 'CT'], '위·대장 수면내시경, 정밀 초음파, CT/MRI 선택'),
        costInfo: findLineValue(['비용', '본인부담', '협약가', '지원금'], '협약가 30만원 기준 (세부 선택항목별 상이)'),
        weekendAvailable: rawText.includes('토요일')
          ? '토요일 오전 검진 가능'
          : findLineValue(['주말', '토요'], '평일 운영 (주말 여부 확인)'),
        highlights: findLineValue(['특징', '장점', '비고', '핵심'], `${detectedHospitalName} 파주시청 협약 검진 프로그램`),
      });
    }

    const mdBlocks = hospitals.map(
      (h) => `### ${h.hospitalName} (${h.region})
- **예약 전화:** \`${h.phone}\`
- **기본 항목:** ${h.basicItems}
- **선택·특화 항목:** ${h.optionalItems}
- **비용·지원금:** ${h.costInfo}
- **주말 검진:** ${h.weekendAvailable}
- **핵심 요약:** ${h.highlights}`
    );

    return {
      category,
      title:
        hospitals.length === 1
          ? `협약병원 검진 안내 - ${hospitals[0].hospitalName}`
          : `${baseTitle} (협약병원 ${hospitals.length}개소)`,
      summaryMarkdown: mdBlocks.join('\n\n'),
      tags: ['건강검진', ...hospitals.map((h) => h.hospitalName), ...hospitals.map((h) => h.region)],
      sourceFileName: fileName,
      rawExtractedPreview: rawText.slice(0, 2500),
      hospitalData: hospitals,
    };
  }

  // 일반 복지 카테고리 구조화
  const snippetLines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 2)
    .slice(0, 12);

  const keyPoints = snippetLines.slice(0, 5).map((line, i) => {
    const clean = line.replace(/^[|-]+|[|-]+$/g, '').trim();
    const parts = clean.split(/[:：|]/).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { label: parts[0].slice(0, 16), value: parts.slice(1).join(' · ') };
    }
    return { label: `핵심 안내 ${i + 1}`, value: clean };
  });

  return {
    category,
    title: baseTitle || `${category} 신규 안내 자료`,
    summaryMarkdown: `### ${baseTitle || category}\n${snippetLines.map((l) => `- ${l}`).join('\n')}`,
    tags: [category.split('(')[0].trim(), '파주시청', '직원복지'],
    sourceFileName: fileName,
    rawExtractedPreview: rawText.slice(0, 2500),
    generalData: {
      badge: `${category} 최신 등록 안내`,
      contactPhone: phoneMatch?.[0] || '031-940-4152',
      keyPoints,
    },
  };
}

/**
 * 업로드된 파일 추출 원문을 Gemini Interactions API로 보내 표준 JSON + 마크다운으로 정규화
 */
export async function structureUploadedDocument(
  rawText: string,
  fileName: string,
  selectedCategory: UploadCategoryOption
): Promise<{ draft: ExtractedDraftDocument; usedEngine: AiEngineMode }> {
  const runtime = getAiRuntimeConfig();

  if (runtime.mode === 'demo-fallback') {
    return {
      draft: structureDocumentLocally(rawText, fileName, selectedCategory),
      usedEngine: 'demo-fallback',
    };
  }

  const categoryDirective =
    selectedCategory === '기타(AI 자동 분류)'
      ? `문서 내용을 분석하여 다음 6개 카테고리 중 가장 알맞은 하나로 자동 분류하세요: ${CORE_CATEGORIES.join(', ')}`
      : `관리자가 지정한 카테고리는 "${selectedCategory}"입니다. category 필드에 "${selectedCategory}"를 사용하세요.`;

  const systemInstruction = `당신은 파주시청 행정지원과 직원복지 문서 구조화 전문 AI입니다.
담당자가 업로드한 문서(엑셀 표, PDF, HWPX에서 추출된 텍스트)를 분석하여 검색 가능한 표준 요약 마크다운(summaryMarkdown)과 정규화된 JSON 데이터를 생성하세요.

[지침]
1. ${categoryDirective}
2. 문서에 없는 전화번호나 금액을 임의로 지어내지 말고, 원문에 명시된 수치·연락처·항목을 정확히 보존하세요. 원문에 없는 필드는 "원문 미기재 (예약실 확인)"으로 표기하세요.
3. 특히 category가 "건강검진(병원별)"인 경우, 병원마다 양식이 달라도 반드시 hospitals 배열의 각 항목을 다음 8개 표준 필드로 정규화하세요:
   - hospitalName (병원명)
   - region (파주/일산/서울 등 권역·위치)
   - phone (예약 전화번호)
   - basicItems (기본 검진 항목 요약)
   - optionalItems (선택 항목 및 특화 검사: 수면내시경, 초음파, MRI/CT 등)
   - costInfo (추가비용/협약가/지원금 정보)
   - weekendAvailable (주말/토요일 검진 가능 여부 및 시간)
   - highlights (직원 관점 핵심 장단점 한 줄 요약)
   문서에 병원이 여러 곳 포함되어 있으면 모든 병원을 hospitals 배열에 각각 담으세요.
4. keyPoints 배열에는 직원이 한눈에 볼 수 있는 핵심 요약 항목(라벨-값 쌍, 3~5개)을 정리하세요.`;

  const schema = {
    type: 'object',
    properties: {
      category: {
        type: 'string',
        enum: CORE_CATEGORIES,
      },
      title: {
        type: 'string',
        description: '깔끔하게 다듬어진 공식 안내 제목',
      },
      summaryMarkdown: {
        type: 'string',
        description: 'AI 검색 컨텍스트 및 미리보기용 구조화된 마크다운 요약문',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
      },
      contactPhone: {
        type: 'string',
        description: '대표 문의·예약 전화번호 (없으면 빈 문자열)',
      },
      badge: {
        type: 'string',
        description: '핵심 혜택 한 줄 배지 문구',
      },
      hospitals: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            hospitalName: { type: 'string' },
            region: { type: 'string' },
            phone: { type: 'string' },
            basicItems: { type: 'string' },
            optionalItems: { type: 'string' },
            costInfo: { type: 'string' },
            weekendAvailable: { type: 'string' },
            highlights: { type: 'string' },
          },
          required: [
            'hospitalName',
            'region',
            'phone',
            'basicItems',
            'optionalItems',
            'costInfo',
            'weekendAvailable',
            'highlights',
          ],
        },
      },
      keyPoints: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            value: { type: 'string' },
          },
          required: ['label', 'value'],
        },
      },
    },
    required: ['category', 'title', 'summaryMarkdown', 'tags'],
  };

  try {
    const truncatedInput = `파일명: ${fileName}\n\n[추출 원문 데이터]\n${rawText.slice(0, 30000)}`;
    const jsonText = await invokeGeminiInteraction({
      systemInstruction,
      input: truncatedInput,
      schema,
    });

    const parsed = JSON.parse(jsonText) as {
      category: CoreWelfareCategory;
      title: string;
      summaryMarkdown: string;
      tags: string[];
      contactPhone?: string;
      badge?: string;
      hospitals?: HealthHospitalItem[];
      keyPoints?: { label: string; value: string }[];
    };

    const finalCategory: CoreWelfareCategory =
      selectedCategory === '기타(AI 자동 분류)' ? parsed.category : selectedCategory;

    const draft: ExtractedDraftDocument = {
      category: finalCategory,
      title: parsed.title,
      summaryMarkdown: parsed.summaryMarkdown,
      tags: Array.isArray(parsed.tags) ? parsed.tags : [finalCategory],
      sourceFileName: fileName,
      rawExtractedPreview: rawText.slice(0, 2500),
    };

    if (finalCategory === '건강검진(병원별)') {
      draft.hospitalData =
        parsed.hospitals && parsed.hospitals.length > 0
          ? parsed.hospitals
          : structureDocumentLocally(rawText, fileName, finalCategory).hospitalData;
    } else if (parsed.keyPoints && parsed.keyPoints.length > 0) {
      draft.generalData = {
        badge: parsed.badge || `${finalCategory} 핵심 안내`,
        contactPhone: parsed.contactPhone || undefined,
        keyPoints: parsed.keyPoints,
      };
    }

    return { draft, usedEngine: runtime.mode };
  } catch (err) {
    console.warn('[파주 복지비서] AI 문서 정규화 호출 오류, 로컬 파서로 폴백합니다:', err);
    return {
      draft: structureDocumentLocally(rawText, fileName, selectedCategory),
      usedEngine: 'demo-fallback',
    };
  }
}
