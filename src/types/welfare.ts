export type CoreWelfareCategory =
  | '장례 서비스'
  | '건강검진(병원별)'
  | '출산·육아'
  | '독감 예방접종'
  | '휴양시설'
  | '통근 셔틀버스'
  | '직원 단체보험';

export type UploadCategoryOption = CoreWelfareCategory | '기타(AI 자동 분류)';

export const CORE_CATEGORIES: CoreWelfareCategory[] = [
  '장례 서비스',
  '건강검진(병원별)',
  '출산·육아',
  '독감 예방접종',
  '휴양시설',
  '통근 셔틀버스',
  '직원 단체보험',
];

export const UPLOAD_CATEGORY_OPTIONS: UploadCategoryOption[] = [
  ...CORE_CATEGORIES,
  '기타(AI 자동 분류)',
];

/**
 * 건강검진(병원별) 표준 정규화 필드
 */
export interface HealthHospitalItem {
  hospitalName: string; // 병원명
  region: string; // 파주/일산/서울 등
  phone: string; // 예약 전화번호
  basicItems: string; // 기본 항목
  optionalItems: string; // 선택 항목 및 특화 검사: 수면내시경, 초음파, MRI/CT 등
  costInfo: string; // 추가비용/지원금 정보
  weekendAvailable: string; // 주말 검진 여부
  highlights: string; // 핵심 장단점 요약
}

/**
 * 긴급 장례 서비스 구조화 필드
 */
export interface FuneralChecklistStep {
  step: string;
  title: string;
  detail: string;
  urgent?: boolean;
}

export interface FuneralSupportData {
  providerName: string; // 협약 상조업체명
  emergencyPhone: string; // 24시간 긴급출동 직통번호
  departmentPhone: string; // 행정지원과 직원복지팀 번호
  supportSummary: string; // 핵심 지원 요약
  benefits: string[]; // 지원 물품·인력·휴가·조의금 내역
  checklist: FuneralChecklistStep[]; // 지금 해야 할 일 체크리스트
}

/**
 * 출산·육아 시기별 구조화 필드
 */
export interface ChildcarePhaseItem {
  id: string;
  title: string;
  benefit: string;
  targetAndHow: string;
}

export interface ChildcarePhaseGroup {
  phase: '출산 전' | '출산 직후' | '복직 전';
  subtitle: string;
  items: ChildcarePhaseItem[];
}

export interface ChildcareSupportData {
  contactPhone: string;
  phases: ChildcarePhaseGroup[];
}

/**
 * 통근 셔틀버스 노선·정류장 구조화 필드
 */
export interface ShuttleStop {
  station: string;
  time: string; // "HH:MM" 24시간 형식
  landmark: string;
}

export interface ShuttleRoute {
  routeId: string;
  routeName: string;
  direction: '출근' | '퇴근';
  badgeColor?: string;
  vehicleInfo: string;
  stops: ShuttleStop[];
}

export interface ShuttleRouteData {
  contactPhone: string;
  notice: string;
  routes: ShuttleRoute[];
}

/**
 * 독감·휴양시설 등 일반 복지 요약 카드 데이터
 */
export interface GeneralKeyPoint {
  label: string;
  value: string;
}

export interface GeneralWelfareData {
  badge: string;
  contactPhone?: string;
  portalName?: string;
  keyPoints: GeneralKeyPoint[];
}

/**
 * Firestore `welfare_knowledge` 컬렉션에 저장되는 단일 복지 지식 문서
 */
export interface WelfareDocument {
  id: string;
  category: CoreWelfareCategory;
  title: string;
  summaryMarkdown: string;
  tags: string[];
  isActive: boolean;
  sourceFileName?: string;
  updatedAt: string; // ISO 8601
  hospitalData?: HealthHospitalItem[];
  funeralData?: FuneralSupportData;
  childcareData?: ChildcareSupportData;
  shuttleData?: ShuttleRouteData;
  generalData?: GeneralWelfareData;
}

/**
 * 게스트 채팅 화면에서 AI 응답과 함께 렌더링되는 상황별 리치 카드
 */
export interface HealthFilterSelection {
  region: string;
  exam: string;
  customExamText?: string;
  weekend: string;
}

export interface HealthFilterCardData {
  initialRegion?: string;
  initialExam?: string;
  initialCustomExamText?: string;
  initialWeekend?: string;
  totalHospitalCount: number;
}

export type RichCardType =
  | 'none'
  | 'funeral'
  | 'health_checkup'
  | 'health_filter'
  | 'childcare'
  | 'shuttle'
  | 'shuttle_map'
  | 'general';

export interface ChatRichCard {
  cardType: RichCardType;
  funeral?: FuneralSupportData;
  hospitals?: HealthHospitalItem[];
  healthComparisonMeta?: {
    title?: string;
    isCompareAll?: boolean;
    defaultView?: 'table' | 'cards';
  };
  healthFilter?: HealthFilterCardData;
  childcare?: ChildcareSupportData;
  shuttle?: {
    routes: ShuttleRoute[];
    notice?: string;
    contactPhone?: string;
    boardingStation?: string;
  };
  shuttleMap?: {
    routes: ShuttleRoute[];
    notice?: string;
    contactPhone?: string;
    defaultMode?: 'my_location' | 'destination';
    initialQuery?: string;
  };
  general?: {
    title: string;
    category: CoreWelfareCategory;
    data: GeneralWelfareData;
  };
}

export interface QuickReply {
  label: string;
  value: string;
  kind: 'answer' | 'start' | 'home' | 'health_compare_all';
}

export interface ChatMessage {
  quickReplies?: QuickReply[];
  id: string;
  role: 'assistant' | 'user';
  content: string;
  createdAt: string;
  richCard?: ChatRichCard;
  sourceTitles?: string[];
  isFallbackNotice?: boolean;
}

/**
 * 관리자 파일 업로드 후 AI가 추출한 검수용 초안
 */
export interface ExtractedDraftDocument {
  category: CoreWelfareCategory;
  title: string;
  summaryMarkdown: string;
  tags: string[];
  sourceFileName: string;
  rawExtractedPreview: string;
  hospitalData?: HealthHospitalItem[];
  funeralData?: FuneralSupportData;
  childcareData?: ChildcareSupportData;
  shuttleData?: ShuttleRouteData;
  generalData?: GeneralWelfareData;
}
