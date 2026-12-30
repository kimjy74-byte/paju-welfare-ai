import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Lock,
  ArrowLeft,
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Trash2,
  Edit3,
  Eye,
  Plus,
  Rocket,
  Settings,
  RotateCcw,
  LogOut,
  Database,
  Clock,
  Power,
  X,
  FileCheck2,
} from 'lucide-react';
import {
  CORE_CATEGORIES,
  CoreWelfareCategory,
  ExtractedDraftDocument,
  HealthHospitalItem,
  UPLOAD_CATEGORY_OPTIONS,
  UploadCategoryOption,
  WelfareDocument,
} from '../types/welfare';
import {
  LEGACY_HWP_ERROR_MESSAGE,
  parseUploadedWelfareFile,
} from '../services/fileParser';
import {
  getAiRuntimeConfig,
  saveRuntimeAiOverride,
  structureUploadedDocument,
} from '../services/geminiService';
import {
  publishWelfareDocument,
  removeWelfareDocument,
  resetToInitialSampleData,
  StorageBackendMode,
  toggleWelfareDocumentStatus,
} from '../services/welfareStore';
import { FormattedText } from './FormattedText';
import { RichCardRenderer } from './RichActionCards';

interface AdminDashboardViewProps {
  documents: WelfareDocument[];
  storageMode: StorageBackendMode;
  onNavigateGuest: () => void;
}

const ADMIN_AUTH_SESSION_KEY = 'paju_welfare_admin_authenticated';
const EXPECTED_PIN = (import.meta.env.VITE_ADMIN_PIN || '123456').trim();
const IS_DEFAULT_DEMO_PIN = !import.meta.env.VITE_ADMIN_PIN || EXPECTED_PIN === '123456';

function formatKoreanDateTime(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return new Intl.DateTimeFormat('ko-KR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return isoString;
  }
}

function buildHospitalMarkdown(hospitals: HealthHospitalItem[]): string {
  return hospitals
    .map(
      (h) => `### ${h.hospitalName} (${h.region})
- **예약 전화:** \`${h.phone}\`
- **기본 항목:** ${h.basicItems}
- **선택·특화 항목:** ${h.optionalItems}
- **비용·지원금:** ${h.costInfo}
- **주말 검진:** ${h.weekendAvailable}
- **핵심 요약:** ${h.highlights}`
    )
    .join('\n\n');
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  documents,
  storageMode,
  onNavigateGuest,
}) => {
  // 1. PIN 인증 상태
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return sessionStorage.getItem(ADMIN_AUTH_SESSION_KEY) === 'true';
  });
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  // 2. 업로더 & AI 추출 파이프라인 상태
  const [selectedCategory, setSelectedCategory] =
    useState<UploadCategoryOption>('건강검진(병원별)');
  const [uploadTab, setUploadTab] = useState<'file' | 'paste'>('file');
  const [pasteTitle, setPasteTitle] = useState<string>('');
  const [pasteText, setPasteText] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [pipelineStep, setPipelineStep] = useState<
    'idle' | 'parsing-file' | 'structuring-ai'
  >('idle');
  const [uploadError, setUploadError] = useState<string>('');
  const [isLegacyHwpError, setIsLegacyHwpError] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 3. 검수 및 수정 에디터 상태
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtractedDraftDocument | null>(null);
  const [tagsInput, setTagsInput] = useState<string>('');
  const [previewTab, setPreviewTab] = useState<'edit' | 'preview' | 'raw'>('edit');
  const [isPublishing, setIsPublishing] = useState<boolean>(false);

  // 4. 문서 목록 필터 & 알림 토스트 & 런타임 AI 설정 모달
  const [filterCategory, setFilterCategory] = useState<'전체' | CoreWelfareCategory>('전체');
  const [toastMessage, setToastMessage] = useState<string>('');
  const [showAiModal, setShowAiModal] = useState<boolean>(false);
  const [runtimeProxyInput, setRuntimeProxyInput] = useState<string>(
    () => getAiRuntimeConfig().proxyUrl
  );
  const [runtimeApiKeyInput, setRuntimeApiKeyInput] = useState<string>('');

  const aiConfig = getAiRuntimeConfig();

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? '' : prev));
    }, 3800);
  };

  // ---------- PIN 인증 처리 ----------
  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim() === EXPECTED_PIN) {
      sessionStorage.setItem(ADMIN_AUTH_SESSION_KEY, 'true');
      setIsAuthenticated(true);
      setPinError('');
      setPinInput('');
    } else {
      setPinError('관리자 PIN 번호가 일치하지 않습니다. 다시 확인해 주세요.');
    }
  };

  const handleLogout = () => {
    sessionStorage.removeItem(ADMIN_AUTH_SESSION_KEY);
    setIsAuthenticated(false);
  };

  // ---------- 파일 업로드 -> 추출 -> AI 정규화 ----------
  const processFile = async (file: File) => {
    setUploadError('');
    setIsLegacyHwpError(false);

    // 구형 .hwp 즉시 체크
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext === 'hwp') {
      setIsLegacyHwpError(true);
      setUploadError(LEGACY_HWP_ERROR_MESSAGE);
      return;
    }

    try {
      setPipelineStep('parsing-file');
      const parsed = await parseUploadedWelfareFile(file);

      setPipelineStep('structuring-ai');
      const { draft: structured, usedEngine } = await structureUploadedDocument(
        parsed.extractedText,
        parsed.fileName,
        selectedCategory
      );

      setEditingDocId(null);
      setDraft(structured);
      setTagsInput(structured.tags.join(', '));
      setPreviewTab('edit');
      showToast(
        usedEngine === 'demo-fallback'
          ? `문서 구조화 완료 (${parsed.fileName}) — 내용을 검수한 뒤 배포해 주세요.`
          : `Gemini AI 자동 정규화 완료 (${parsed.fileName}) — 검수 후 배포해 주세요.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '파일 처리 중 오류가 발생했습니다.';
      if (msg.includes('구형 한글')) {
        setIsLegacyHwpError(true);
      }
      setUploadError(msg);
    } finally {
      setPipelineStep('idle');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleProcessPastedText = async () => {
    const cleaned = pasteText.trim();
    if (!cleaned) {
      setUploadError('붙여넣을 안내문이나 표 내용을 입력해 주세요.');
      return;
    }
    setUploadError('');
    setIsLegacyHwpError(false);
    try {
      setPipelineStep('structuring-ai');
      const virtualName = pasteTitle.trim()
        ? `${pasteTitle.trim()}.txt`
        : `${selectedCategory.replace(/[()]/g, '')}_직접입력.txt`;
      const { draft: structured, usedEngine } = await structureUploadedDocument(
        cleaned,
        virtualName,
        selectedCategory
      );
      setEditingDocId(null);
      setDraft(structured);
      setTagsInput(structured.tags.join(', '));
      setPreviewTab('edit');
      showToast(
        usedEngine === 'demo-fallback'
          ? '붙여넣은 내용 구조화 완료 — 내용을 검수한 뒤 배포해 주세요.'
          : 'Gemini AI 자동 정규화 완료 — 검수 후 배포해 주세요.'
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '내용 분석 중 오류가 발생했습니다.');
    } finally {
      setPipelineStep('idle');
    }
  };

  /**
   * 파일이 없는 환경에서도 즉시 파이프라인을 검증할 수 있도록 실제 .xlsx 바이너리를 생성해 파싱·AI 정규화 실행
   */
  const handleRunSampleExcelPipeline = async () => {
    const rows = [
      ['기관명', '권역위치', '예약연락처', '기본검진항목', '특화선택검사', '협약비용안내', '주말검진여부', '비고특징'],
      [
        '명지병원 종합건진센터',
        '고양(화정·일산인접)',
        '031-810-5300',
        '정밀혈액 65종, 상복부초음파, 위 수면내시경, 흉부X선',
        '위·대장 동시 수면내시경, 심장·경동맥초음파, 뇌·폐 CT 택2',
        '협약가 30만원 (대장 수면 추가 시 본인부담 6만원)',
        '토요일 오전 가능 (08:00~12:00)',
        '고양·파주권 대형 종합병원, 심뇌혈관 및 소화기 협진 우수',
      ],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '신규협약병원');
    const xlsxBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const sampleFile = new File(
      [xlsxBuffer],
      '2026_추가협약병원_명지병원_검진항목표.xlsx',
      { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
    );
    setSelectedCategory('건강검진(병원별)');
    await processFile(sampleFile);
  };

  // ---------- 기존 문서 편집기로 불러오기 ----------
  const handleLoadExistingForEdit = (docItem: WelfareDocument) => {
    setEditingDocId(docItem.id);
    setDraft({
      category: docItem.category,
      title: docItem.title,
      summaryMarkdown: docItem.summaryMarkdown,
      tags: docItem.tags,
      sourceFileName: docItem.sourceFileName || '직접 등록/수정 문서',
      rawExtractedPreview: docItem.summaryMarkdown,
      hospitalData: docItem.hospitalData
        ? JSON.parse(JSON.stringify(docItem.hospitalData))
        : undefined,
      funeralData: docItem.funeralData,
      childcareData: docItem.childcareData,
      shuttleData: docItem.shuttleData,
      generalData: docItem.generalData,
    });
    setTagsInput(docItem.tags.join(', '));
    setPreviewTab('edit');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // ---------- 건강검진 병원 필드 수정 헬퍼 ----------
  const updateHospitalField = (
    idx: number,
    field: keyof HealthHospitalItem,
    value: string
  ) => {
    if (!draft) return;
    const list = [...(draft.hospitalData || [])];
    list[idx] = { ...list[idx], [field]: value };
    setDraft({
      ...draft,
      hospitalData: list,
    });
  };

  const handleAddHospitalRow = () => {
    if (!draft) return;
    const nextList: HealthHospitalItem[] = [
      ...(draft.hospitalData || []),
      {
        hospitalName: '',
        region: '파주/일산',
        phone: '031-000-0000',
        basicItems: '기초계측, 정밀혈액, 상복부초음파, 위 수면내시경',
        optionalItems: '대장 수면내시경, 갑상선·경동맥 초음파, CT 중 선택',
        costInfo: '공무원 협약가 30만원',
        weekendAvailable: '토요일 오전 가능',
        highlights: '',
      },
    ];
    setDraft({ ...draft, hospitalData: nextList });
  };

  const handleRemoveHospitalRow = (idx: number) => {
    if (!draft?.hospitalData) return;
    const nextList = draft.hospitalData.filter((_, i) => i !== idx);
    setDraft({ ...draft, hospitalData: nextList });
  };

  const handleSyncMarkdownFromHospitals = () => {
    if (!draft?.hospitalData || draft.hospitalData.length === 0) return;
    setDraft({
      ...draft,
      summaryMarkdown: buildHospitalMarkdown(draft.hospitalData),
    });
    showToast('표에 입력된 병원 정보로 요약 마크다운을 자동 갱신했습니다.');
  };

  // ---------- 실서비스 반영(배포) ----------
  const handlePublishDraft = async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      alert('문서 제목을 입력해 주세요.');
      return;
    }

    setIsPublishing(true);
    try {
      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      // 건강검진 카테고리인데 요약 마크다운 동기화가 필요한 경우 보정
      let finalSummary = draft.summaryMarkdown.trim();
      if (
        draft.category === '건강검진(병원별)' &&
        draft.hospitalData &&
        draft.hospitalData.length > 0 &&
        !finalSummary
      ) {
        finalSummary = buildHospitalMarkdown(draft.hospitalData);
      }

      const docToSave: WelfareDocument = {
        id: editingDocId || `doc-${Date.now()}`,
        category: draft.category,
        title: draft.title.trim(),
        summaryMarkdown: finalSummary,
        tags: parsedTags.length > 0 ? parsedTags : [draft.category],
        isActive: true,
        sourceFileName: draft.sourceFileName,
        updatedAt: new Date().toISOString(),
        hospitalData:
          draft.category === '건강검진(병원별)' ? draft.hospitalData : undefined,
        funeralData: draft.funeralData,
        childcareData: draft.childcareData,
        shuttleData: draft.shuttleData,
        generalData: draft.generalData,
      };

      const targetMode = await publishWelfareDocument(docToSave);
      setDraft(null);
      setEditingDocId(null);
      showToast(
        targetMode === 'firebase'
          ? 'Firestore welfare_knowledge 컬렉션에 즉시 반영(배포)되었습니다!'
          : '실서비스 지식베이스(데모 저장소)에 즉시 반영(배포)되었습니다!'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  // ============================================================================
  // 화면 A: 관리자 PIN 6자리 인증 게이트
  // ============================================================================
  if (!isAuthenticated) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-100 px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-md sm:p-8">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F4C81]/10 px-3 py-1 text-xs font-bold text-[#0F4C81]">
              <Lock className="h-3.5 w-3.5" />
              행정지원과 직원복지팀 전용
            </span>
            <button
              type="button"
              onClick={onNavigateGuest}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              게스트 화면
            </button>
          </div>

          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            파주 복지비서 관리자 인증
          </h1>
          <p className="mt-1.5 text-[14.5px] text-slate-600">
            복지 안내 문서 업로드 및 실서비스 배포를 위해 관리자 비밀번호(PIN)를 입력해 주세요.
          </p>

          {IS_DEFAULT_DEMO_PIN && (
            <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50/70 px-3.5 py-2.5 text-xs text-teal-900">
              <strong>데모 테스트 안내:</strong> 현재 기본 PIN은{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">123456</code>{' '}
              입니다. 운영 배포 시 <code className="font-mono">.env</code>의{' '}
              <code className="font-mono">VITE_ADMIN_PIN</code>을 변경하세요.
            </div>
          )}

          <form onSubmit={handlePinSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="admin-pin"
                className="block text-xs font-bold uppercase tracking-wider text-slate-500"
              >
                관리자 PIN 번호
              </label>
              <input
                id="admin-pin"
                type="password"
                inputMode="numeric"
                maxLength={12}
                autoFocus
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  setPinError('');
                }}
                placeholder="PIN 6자리 입력"
                className="mt-1.5 min-h-[52px] w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 text-center font-mono text-xl tracking-[0.35em] text-slate-900 focus:border-[#0F4C81] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20"
              />
              {pinError && (
                <p className="mt-2 text-xs font-semibold text-rose-600">{pinError}</p>
              )}
            </div>

            <button
              type="submit"
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#0F4C81] px-4 py-3 text-[15.5px] font-bold text-white shadow-sm transition hover:bg-[#0c3e6a]"
            >
              <Lock className="h-4 w-4" />
              <span>관리자 대시보드 입장</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 화면 B: 반응형 관리자 대시보드 (/admin)
  // ============================================================================
  const filteredDocs =
    filterCategory === '전체'
      ? documents
      : documents.filter((d) => d.category === filterCategory);

  return (
    <div className="min-h-dvh bg-slate-100 pb-20">
      {/* 상단 알림 토스트 */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 flex max-w-md items-center gap-2.5 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-xl">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 대시보드 헤더 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F4C81] text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold text-slate-900">
                  파주 복지비서 관리자 센터
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    storageMode === 'firebase'
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                      : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
                  }`}
                >
                  <Database className="h-3 w-3" />
                  {storageMode === 'firebase'
                    ? 'Firestore 실시간 연동'
                    : '데모 모드 (LocalStorage)'}
                </span>
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  AI 엔진:{' '}
                  {aiConfig.mode === 'cloudflare-proxy'
                    ? 'Cloudflare 프록시'
                    : aiConfig.mode === 'direct-api-key'
                    ? `Gemini 직접 연결 (${aiConfig.model})`
                    : '로컬 스마트 파서 (API 미설정)'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                내부 문서(.pdf, .xlsx, .csv, .hwpx)를 올리면 AI가 표준 데이터로 자동 정규화하여 게스트 챗봇에 즉시 배포합니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAiModal(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              <Settings className="h-4 w-4 text-slate-500" />
              <span>AI 연결 설정</span>
            </button>
            <button
              type="button"
              onClick={onNavigateGuest}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700"
            >
              <Eye className="h-4 w-4" />
              <span>게스트 챗봇(/) 보기</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="관리자 잠금"
              className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">잠금</span>
            </button>
          </div>
        </div>
      </header>

      {/* 런타임 AI 프록시 / API 키 테스트 설정 모달 */}
      {showAiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                Gemini AI / Cloudflare 프록시 연결 설정
              </h3>
              <button
                type="button"
                onClick={() => setShowAiModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              운영 환경에서는 <code className="font-mono">.env</code> 파일에 설정하며, 지금 브라우저에서 즉시 테스트하려면 아래에 Cloudflare Workers URL 또는 테스트용 Gemini API 키를 입력할 수 있습니다. (현재 세션에만 보관)
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  1순위: Cloudflare Workers 프록시 URL (권장)
                </label>
                <input
                  type="url"
                  value={runtimeProxyInput}
                  onChange={(e) => setRuntimeProxyInput(e.target.value)}
                  placeholder="https://paju-welfare-ai-proxy.your-name.workers.dev"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  2순위: 로컬 테스트용 Gemini API Key (프록시 미사용 시)
                </label>
                <input
                  type="password"
                  value={runtimeApiKeyInput}
                  onChange={(e) => setRuntimeApiKeyInput(e.target.value)}
                  placeholder="AIzaSy... (세션 종료 시 자동 삭제)"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  saveRuntimeAiOverride('', '');
                  setRuntimeProxyInput('');
                  setRuntimeApiKeyInput('');
                  setShowAiModal(false);
                  showToast('런타임 AI 연결 오버라이드를 초기화했습니다.');
                }}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                초기화
              </button>
              <button
                type="button"
                onClick={() => {
                  saveRuntimeAiOverride(runtimeProxyInput, runtimeApiKeyInput);
                  setShowAiModal(false);
                  showToast('AI 연결 설정이 현재 세션에 적용되었습니다.');
                }}
                className="min-h-[44px] rounded-xl bg-[#0F4C81] px-5 text-xs font-bold text-white hover:bg-[#0c3e6a]"
              >
                적용하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 메인 대시보드 그리드 */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 sm:px-6">
        {/* 섹션 1: 멀티 포맷 파일 업로더 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-teal-700">
                STEP 1 · 문서 업로드 및 AI 자동 정규화
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold text-slate-900">
                내부 복지 문서 드래그 앤 드롭 업로더
              </h2>
            </div>

            <button
              type="button"
              disabled={pipelineStep !== 'idle'}
              onClick={handleRunSampleExcelPipeline}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>샘플 병원 엑셀(.xlsx)로 자동 정규화 테스트</span>
            </button>
          </div>

          {/* 카테고리 선택 + 드롭존 */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <label
                htmlFor="welfare-category-select"
                className="block text-xs font-bold text-slate-700"
              >
                복지 카테고리 선택
              </label>
              <select
                id="welfare-category-select"
                value={selectedCategory}
                onChange={(e) =>
                  setSelectedCategory(e.target.value as UploadCategoryOption)
                }
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-[14.5px] font-semibold text-slate-900 focus:border-[#0F4C81] focus:bg-white focus:outline-none"
              >
                {UPLOAD_CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                • <strong>건강검진(병원별)</strong> 선택 시 병원명, 지역, 예약번호, 기본/선택항목, 비용, 주말 여부, 장단점 8개 표준 필드로 자동 정규화됩니다.
                <br />• 카테고리가 애매하면 <strong>기타(AI 자동 분류)</strong>를 선택하세요.
              </p>
            </div>

            <div className="lg:col-span-8">
              {/* 파일 업로드 / 직접 붙여넣기 전환 탭 */}
              <div className="mb-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setUploadTab('file');
                    setUploadError('');
                  }}
                  className={`min-h-[38px] rounded-xl px-3.5 text-xs font-bold transition ${
                    uploadTab === 'file'
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  파일 업로드 (.pdf, .xlsx, .hwpx, .docx)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadTab('paste');
                    setUploadError('');
                  }}
                  className={`min-h-[38px] rounded-xl px-3.5 text-xs font-bold transition ${
                    uploadTab === 'paste'
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  텍스트·표 직접 붙여넣기 (오류 시 추천)
                </button>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.xlsx,.xls,.csv,.hwpx,.hwp,.docx,.txt,.md"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                }}
                className="hidden"
              />

              {uploadTab === 'file' ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) processFile(file);
                  }}
                  onClick={() => {
                    if (pipelineStep === 'idle') fileInputRef.current?.click();
                  }}
                  className={`flex min-h-[168px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
                    isDragging
                      ? 'border-teal-500 bg-teal-50/70'
                      : pipelineStep !== 'idle'
                      ? 'border-[#0F4C81]/40 bg-sky-50/40'
                      : 'border-slate-300 bg-slate-50/60 hover:border-[#0F4C81] hover:bg-slate-50'
                  }`}
                >
                  {pipelineStep === 'idle' ? (
                    <>
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0F4C81]/10 text-[#0F4C81]">
                        <UploadCloud className="h-6 w-6" />
                      </div>
                      <p className="mt-3 text-[15px] font-bold text-slate-800">
                        여기로 파일을 끌어다 놓거나 클릭하여 선택하세요
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        지원 형식: <strong>.pdf, .xlsx, .xls, .csv, .hwpx, .docx, .txt</strong> (구형 .hwp는 위 [직접 붙여넣기] 이용)
                      </p>
                    </>
                  ) : (
                    <div className="space-y-2 py-2">
                      <Sparkles className="mx-auto h-8 w-8 animate-spin text-[#0F4C81]" />
                      <p className="text-[15px] font-bold text-[#0F4C81]">
                        {pipelineStep === 'parsing-file'
                          ? '1/2단계: 브라우저에서 문서 텍스트 및 표 데이터를 추출하고 있습니다...'
                          : '2/2단계: AI가 표준 JSON 및 검색용 마크다운으로 정규화하고 있습니다...'}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <input
                    type="text"
                    value={pasteTitle}
                    onChange={(e) => setPasteTitle(e.target.value)}
                    placeholder="문서 제목 (예: 2026 파주시청 장제서비스 지원 기준)"
                    className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold"
                  />
                  <textarea
                    rows={5}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="한글(.hwp), 공문, 엑셀에서 복사한 텍스트나 표를 그대로 붙여넣으세요..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm leading-relaxed"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={pipelineStep !== 'idle' || !pasteText.trim()}
                      onClick={handleProcessPastedText}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 text-xs font-bold text-white hover:bg-[#0c3e6a] disabled:opacity-50"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>{pipelineStep === 'idle' ? '붙여넣은 내용 자동 정리하기' : '정리 중...'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* 구형 .hwp 업로드 안내 및 일반 오류 배너 */}
              {uploadError && (
                <div
                  className={`mt-3 flex items-start gap-3 rounded-xl border p-3.5 ${
                    isLegacyHwpError
                      ? 'border-amber-300 bg-amber-50 text-amber-950'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-5 w-5 shrink-0 ${
                      isLegacyHwpError ? 'text-amber-600' : 'text-rose-600'
                    }`}
                  />
                  <div className="text-sm">
                    <p className="font-bold">{uploadError}</p>
                    {isLegacyHwpError && (
                      <p className="mt-0.5 text-xs text-amber-800">
                        한컴오피스 한글에서 <strong>[파일 → 다른 이름으로 저장하기]</strong>를 누른 뒤 파일 형식을{' '}
                        <strong>HWPX(*.hwpx)</strong> 또는 <strong>PDF(*.pdf)</strong>로 선택해 저장 후 다시 올려주세요.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 섹션 2: AI 정규화 결과 검수 에디터 및 원클릭 배포 (Preview & Publish) */}
        {draft && (
          <section className="animate-fade-slide-up rounded-2xl border-2 border-[#0F4C81] bg-white p-5 shadow-md sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#0F4C81] px-2.5 py-0.5 text-xs font-bold text-white">
                    <FileCheck2 className="h-3.5 w-3.5" />
                    STEP 2 · 검수 및 원클릭 배포
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    원본: {draft.sourceFileName}
                  </span>
                </div>
                <h2 className="mt-1 text-lg font-extrabold text-slate-900">
                  {editingDocId
                    ? '기존 배포 문서 수정 및 재배포'
                    : 'AI 자동 정리 결과 미리보기 · 검수 에디터'}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('edit')}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition ${
                      previewTab === 'edit'
                        ? 'bg-white text-[#0F4C81] shadow-2xs'
                        : 'text-slate-600'
                    }`}
                  >
                    표/필드 편집
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('preview')}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition ${
                      previewTab === 'preview'
                        ? 'bg-white text-[#0F4C81] shadow-2xs'
                        : 'text-slate-600'
                    }`}
                  >
                    게스트 화면 미리보기
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('raw')}
                    className={`min-h-[38px] rounded-lg px-3 text-xs font-bold transition ${
                      previewTab === 'raw'
                        ? 'bg-white text-[#0F4C81] shadow-2xs'
                        : 'text-slate-600'
                    }`}
                  >
                    추출 원문 대조
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setEditingDocId(null);
                  }}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-500 hover:bg-slate-50"
                >
                  닫기
                </button>
              </div>
            </div>

            {previewTab === 'edit' && (
              <div className="mt-5 space-y-5">
                {/* 기본 메타데이터 수정 */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                  <div className="md:col-span-3">
                    <label className="block text-xs font-bold text-slate-700">카테고리</label>
                    <select
                      value={draft.category}
                      onChange={(e) => {
                        const nextCat = e.target.value as CoreWelfareCategory;
                        setDraft({
                          ...draft,
                          category: nextCat,
                          hospitalData:
                            nextCat === '건강검진(병원별)' && !draft.hospitalData
                              ? [
                                  {
                                    hospitalName: '',
                                    region: '파주/일산',
                                    phone: '',
                                    basicItems: '',
                                    optionalItems: '',
                                    costInfo: '',
                                    weekendAvailable: '',
                                    highlights: '',
                                  },
                                ]
                              : draft.hospitalData,
                        });
                      }}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                    >
                      {CORE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-5">
                    <label className="block text-xs font-bold text-slate-700">
                      안내 문서 제목
                    </label>
                    <input
                      type="text"
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm font-semibold"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-bold text-slate-700">
                      검색 키워드 태그 (쉼표 구분)
                    </label>
                    <input
                      type="text"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="예: 건강검진, 일산, 수면내시경"
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm"
                    />
                  </div>
                </div>

                {/* 건강검진(병원별) 8대 표준 정규화 필드 에디터 */}
                {draft.category === '건강검진(병원별)' && (
                  <div className="rounded-2xl border border-teal-200 bg-teal-50/40 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900">
                          건강검진 병원별 표준 정규화 데이터 ({draft.hospitalData?.length || 0}개 병원)
                        </h3>
                        <p className="text-xs text-slate-600">
                          오탈자, 예약 직통 전화번호, 본인부담금 등을 바로 수정할 수 있습니다.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleSyncMarkdownFromHospitals}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-teal-300 bg-white px-3 text-xs font-bold text-teal-800 hover:bg-teal-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>표 내용으로 마크다운 자동 갱신</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleAddHospitalRow}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#0F4C81] px-3 text-xs font-bold text-white hover:bg-[#0c3e6a]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>병원 추가</span>
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 space-y-4">
                      {(draft.hospitalData || []).map((hosp, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                        >
                          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                            <span className="text-xs font-extrabold text-[#0F4C81]">
                              협약병원 #{idx + 1} 정규화 필드
                            </span>
                            {(draft.hospitalData?.length || 0) > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveHospitalRow(idx)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                삭제
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                병원명 (hospitalName)
                              </label>
                              <input
                                type="text"
                                value={hosp.hospitalName}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'hospitalName', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                지역 (region: 파주/일산/서울)
                              </label>
                              <input
                                type="text"
                                value={hosp.region}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'region', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                예약 전화번호 (phone)
                              </label>
                              <input
                                type="text"
                                value={hosp.phone}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'phone', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm font-semibold text-[#0F4C81]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                주말 검진 여부 (weekendAvailable)
                              </label>
                              <input
                                type="text"
                                value={hosp.weekendAvailable}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'weekendAvailable', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                          </div>

                          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                기본 항목 (basicItems)
                              </label>
                              <input
                                type="text"
                                value={hosp.basicItems}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'basicItems', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                선택·특화 검사 (optionalItems: 수면내시경·초음파·MRI/CT)
                              </label>
                              <input
                                type="text"
                                value={hosp.optionalItems}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'optionalItems', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                추가비용 / 지원금 정보 (costInfo)
                              </label>
                              <input
                                type="text"
                                value={hosp.costInfo}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'costInfo', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-[11.5px] font-bold text-slate-600">
                                핵심 장단점 요약 (highlights)
                              </label>
                              <input
                                type="text"
                                value={hosp.highlights}
                                onChange={(e) =>
                                  updateHospitalField(idx, 'highlights', e.target.value)
                                }
                                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI 검색용 요약 마크다운 편집기 */}
                <div>
                  <label className="block text-xs font-bold text-slate-700">
                    검색 및 AI 답변 컨텍스트용 요약 마크다운 (직접 수정 가능)
                  </label>
                  <textarea
                    rows={8}
                    value={draft.summaryMarkdown}
                    onChange={(e) =>
                      setDraft({ ...draft, summaryMarkdown: e.target.value })
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50/50 p-3.5 font-mono text-[13.5px] leading-relaxed text-slate-800 focus:border-[#0F4C81] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            )}

            {previewTab === 'preview' && (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-6">
                <p className="mb-3 text-xs font-bold text-slate-500">
                  게스트 모드(/)에서 직원에게 실제로 표시되는 답변 및 리치 카드 미리보기
                </p>
                <div className="max-w-xl rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <FormattedText text={draft.summaryMarkdown} />
                  {draft.category === '건강검진(병원별)' && draft.hospitalData && (
                    <RichCardRenderer
                      richCard={{
                        cardType: 'health_checkup',
                        hospitals: draft.hospitalData,
                      }}
                    />
                  )}
                  {draft.generalData && draft.category !== '건강검진(병원별)' && (
                    <RichCardRenderer
                      richCard={{
                        cardType: 'general',
                        general: {
                          title: draft.title,
                          category: draft.category,
                          data: draft.generalData,
                        },
                      }}
                    />
                  )}
                </div>
              </div>
            )}

            {previewTab === 'raw' && (
              <div className="mt-5">
                <p className="mb-2 text-xs font-bold text-slate-500">
                  업로드 파일에서 추출된 1차 원문 텍스트 (최대 2,500자 미리보기)
                </p>
                <pre className="max-h-80 overflow-auto rounded-xl bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {draft.rawExtractedPreview}
                </pre>
              </div>
            )}

            {/* 하단 원클릭 배포 액션 바 */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <span className="text-xs text-slate-500">
                배포 즉시 게스트 챗봇의 실시간 답변 컨텍스트(`welfare_knowledge`)에 반영됩니다.
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null);
                    setEditingDocId(null);
                  }}
                  className="min-h-[48px] rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isPublishing}
                  onClick={handlePublishDraft}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-[15px] font-extrabold text-white shadow-sm transition hover:bg-[#0c3e6a] disabled:opacity-60"
                >
                  <Rocket className="h-4 w-4" />
                  <span>{isPublishing ? '배포 중...' : '실서비스 반영(배포)'}</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 섹션 3: 기존 배포 문서 목록 관리 (활성화/비활성화, 수정, 삭제, 업데이트 일시) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                KNOWLEDGE BASE · welfare_knowledge 컬렉션
              </span>
              <h2 className="mt-0.5 text-lg font-extrabold text-slate-900">
                배포된 복지 지식베이스 문서 관리 ({documents.length}건)
              </h2>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (
                  window.confirm(
                    '파주시청 초기 6대 복지 샘플 데이터(10건) 상태로 복원하시겠습니까?'
                  )
                ) {
                  await resetToInitialSampleData();
                  showToast('초기 6대 복지 샘플 데이터로 복원되었습니다.');
                }
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>초기 샘플 데이터 복원</span>
            </button>
          </div>

          {/* 카테고리 필터 탭 */}
          <div className="no-scrollbar mt-4 flex gap-1.5 overflow-x-auto pb-1">
            {(['전체', ...CORE_CATEGORIES] as const).map((cat) => {
              const active = filterCategory === cat;
              const count =
                cat === '전체'
                  ? documents.length
                  : documents.filter((d) => d.category === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilterCategory(cat)}
                  className={`min-h-[40px] shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>

          {/* 문서 리스트 */}
          <div className="mt-4 divide-y divide-slate-100">
            {filteredDocs.map((docItem) => (
              <div
                key={docItem.id}
                className={`flex flex-col justify-between gap-3 py-4 transition sm:flex-row sm:items-center ${
                  docItem.isActive ? '' : 'opacity-55'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        docItem.isActive
                          ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {docItem.isActive ? '● 서비스 활성' : '○ 비활성 (답변 제외)'}
                    </span>
                    <span className="rounded-md bg-[#0F4C81]/10 px-2 py-0.5 text-xs font-bold text-[#0F4C81]">
                      {docItem.category}
                    </span>
                    {docItem.hospitalData && docItem.hospitalData.length > 0 && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                        정규화 병원 {docItem.hospitalData.length}개소
                      </span>
                    )}
                  </div>

                  <h3 className="text-[15.5px] font-bold text-slate-900">{docItem.title}</h3>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      최종 업데이트: {formatKoreanDateTime(docItem.updatedAt)}
                    </span>
                    {docItem.sourceFileName && (
                      <span>원본 파일: {docItem.sourceFileName}</span>
                    )}
                  </div>
                </div>

                {/* 문서 액션 버튼 */}
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await toggleWelfareDocumentStatus(docItem.id, !docItem.isActive);
                      showToast(
                        !docItem.isActive
                          ? `'${docItem.title}' 문서가 활성화되었습니다.`
                          : `'${docItem.title}' 문서가 비활성화되어 AI 답변에서 제외됩니다.`
                      );
                    }}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                      docItem.isActive
                        ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        : 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    <span>{docItem.isActive ? '비활성화' : '활성화'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleLoadExistingForEdit(docItem)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-[#0F4C81] hover:bg-slate-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>검수·수정</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        window.confirm(
                          `'${docItem.title}' 문서를 영구 삭제하시겠습니까?`
                        )
                      ) {
                        await removeWelfareDocument(docItem.id);
                        showToast('문서가 삭제되었습니다.');
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-rose-200 bg-rose-50/60 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100"
                    title="문서 삭제"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}

            {filteredDocs.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-500">
                선택한 카테고리에 등록된 문서가 없습니다.
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
