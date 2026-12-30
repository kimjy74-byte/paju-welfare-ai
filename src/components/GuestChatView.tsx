import React, { useState, useRef, useEffect } from 'react';
import { Lock, Send, RotateCcw, Database, FileText } from 'lucide-react';
import { ChatMessage, HealthFilterSelection, QuickReply, WelfareDocument } from '../types/welfare';
import { askWelfareAssistant, getAiRuntimeConfig } from '../services/geminiService';
import {
  ScenarioId,
  ScenarioSession,
  TurnResult,
  answerQuestion,
  buildAllHospitalsCompareTurn,
  detectExplicitScenarioSwitch,
  detectScenario,
  homeTurn,
  isGreetingOrHome,
  repromptQuestion,
  startScenario,
  submitHealthFilter,
} from '../services/scenarioEngine';
import { StorageBackendMode } from '../services/welfareStore';
import { FormattedText } from './FormattedText';
import { RichCardRenderer } from './RichActionCards';

interface GuestChatViewProps {
  documents: WelfareDocument[];
  storageMode: StorageBackendMode;
  onNavigateAdmin: () => void;
}

let msgCounter = 0;
const nextId = (p: string) => `${p}-${Date.now()}-${msgCounter++}`;

function turnToMessage(turn: TurnResult): ChatMessage {
  return {
    id: nextId('ai'),
    role: 'assistant',
    content: turn.text,
    createdAt: new Date().toISOString(),
    richCard: turn.richCard,
    sourceTitles: turn.sourceTitles,
    quickReplies: turn.quickReplies,
  };
}

export const GuestChatView: React.FC<GuestChatViewProps> = ({
  documents,
  storageMode,
  onNavigateAdmin,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [turnToMessage(homeTurn())]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const sessionRef = useRef<ScenarioSession | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeDocs = documents.filter((d) => d.isActive);
  const aiConfig = getAiRuntimeConfig();
  const aiConnected = aiConfig.mode !== 'demo-fallback';
  const parangiUrl = `${import.meta.env.BASE_URL}parangi.png`;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const pushUser = (text: string) =>
    setMessages((prev) => [
      ...prev,
      { id: nextId('user'), role: 'user', content: text, createdAt: new Date().toISOString() },
    ]);

  const applyTurn = (turn: TurnResult) => {
    sessionRef.current = turn.session;
    setMessages((prev) => [...prev, turnToMessage(turn)]);
  };

  const goHome = () => applyTurn(homeTurn());

  const handleHealthFilterSubmit = (selection: HealthFilterSelection) => {
    if (isLoading) return;
    const { userSummary, turn } = submitHealthFilter(selection, activeDocs);
    pushUser(userSummary);
    applyTurn(turn);
  };

  const handleCompareAllHospitals = () => {
    if (isLoading) return;
    pushUser('📊 전체 협약병원 장점 한눈에 비교');
    applyTurn(buildAllHospitalsCompareTurn(activeDocs));
  };

  const handleQuickReply = (qr: QuickReply) => {
    if (isLoading) return;
    pushUser(qr.label);
    if (qr.kind === 'home') return goHome();
    if (qr.kind === 'health_compare_all') return applyTurn(buildAllHospitalsCompareTurn(activeDocs));
    if (qr.kind === 'start') return applyTurn(startScenario(qr.value as ScenarioId, activeDocs));
    const session = sessionRef.current;
    if (!session) return goHome();
    const turn = answerQuestion(session, { value: qr.value }, activeDocs);
    applyTurn(turn ?? repromptQuestion(session, activeDocs));
  };

  const handleSend = async () => {
    const text = inputText.trim();
    if (!text || isLoading) return;
    setInputText('');
    pushUser(text);

    if (isGreetingOrHome(text)) return goHome();

    // 1) 진행 중인 시나리오가 있으면 해당 분야 안에서만 처리 (다른 서비스명을 명시한 경우에만 전환)
    const session = sessionRef.current;
    if (session) {
      const turn = answerQuestion(session, { text }, activeDocs);
      if (turn) return applyTurn(turn);

      const explicitSwitch = detectExplicitScenarioSwitch(text, session.id);
      if (explicitSwitch) return applyTurn(startScenario(explicitSwitch, activeDocs, text));

      return applyTurn(repromptQuestion(session, activeDocs, text));
    }

    // 2) 대기 상태(홈)에서 새로운 서비스 문의로 시작할 수 있는지 확인
    const intent = detectScenario(text);
    if (intent) return applyTurn(startScenario(intent, activeDocs, text));

    // 4) 시나리오에 없는 자유 질문 → Gemini AI (미연결 시 기본 안내 엔진)
    sessionRef.current = null;
    setIsLoading(true);
    try {
      const reply = await askWelfareAssistant(text, documents, messages);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId('ai'),
          role: 'assistant',
          content: reply.answerText,
          createdAt: new Date().toISOString(),
          richCard: reply.richCard,
          sourceTitles: reply.sourceTitles,
          quickReplies: homeTurn().quickReplies,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId('err'),
          role: 'assistant',
          content:
            '일시적인 통신 오류가 발생했습니다. 잠시 후 다시 시도하시거나 행정지원과 직원복지팀(031-940-4152)으로 문의해 주세요.',
          createdAt: new Date().toISOString(),
          quickReplies: homeTurn().quickReplies,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = () => {
    sessionRef.current = null;
    setMessages([turnToMessage(homeTurn())]);
    setInputText('');
  };

  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#0F4C81]/15 bg-sky-50/70 p-0.5 shadow-xs">
              <img
                src={parangiUrl}
                alt="파주시 마스코트 파랑이"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-[17px] font-extrabold tracking-tight text-slate-900">파주 복지비서</h1>
                <span className="rounded-full bg-[#0F4C81]/10 px-2 py-0.5 text-[11px] font-bold text-[#0F4C81]">
                  파주시청 직원전용
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11.5px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
                  안내자료 {activeDocs.length}건
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5">
                  <Database className="h-3 w-3" />
                  {storageMode === 'firebase' ? '실시간 DB' : '데모 DB'}
                </span>
                <span>·</span>
                <span className={aiConnected ? 'font-medium text-teal-700' : 'text-slate-400'}>
                  {aiConnected ? 'Gemini AI 연결' : 'AI 미연결'}
                </span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleReset}
              title="처음부터 다시"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onNavigateAdmin}
              aria-label="관리자 모드 진입"
              title="관리자 모드 (/admin)"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-[#0F4C81]"
            >
              <Lock className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-4 pb-32">
        <div className="space-y-5">
          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="animate-fade-slide-up flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[#0F4C81] px-4 py-3 text-[15.5px] font-medium leading-relaxed text-white">
                    {msg.content}
                  </div>
                </div>
              );
            }
            const showReplies = msg.id === lastAssistantId && !isLoading && msg.quickReplies?.length;
            return (
              <div key={msg.id} className="animate-fade-slide-up flex flex-col items-start">
                <div className="mb-1.5 flex items-center gap-1.5 pl-1">
                  <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-[#0F4C81]/15 bg-sky-50 p-0.5">
                    <img
                      src={parangiUrl}
                      alt="파랑이"
                      className="h-full w-full object-contain"
                    />
                  </span>
                  <span className="text-xs font-bold text-slate-700">파주 복지비서</span>
                </div>
                <div className="w-full rounded-2xl rounded-tl-sm border border-slate-200 bg-white p-4">
                  <FormattedText text={msg.content} />
                  <RichCardRenderer
                    richCard={msg.richCard}
                    isInteractive={msg.id === lastAssistantId && !isLoading}
                    onSubmitHealthFilter={handleHealthFilterSubmit}
                    onCompareAllHospitals={handleCompareAllHospitals}
                  />
                  {msg.sourceTitles && msg.sourceTitles.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-400">
                        <FileText className="h-3 w-3" />
                        근거 자료:
                      </span>
                      {msg.sourceTitles.map((t, i) => (
                        <span key={i} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] text-slate-600">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {showReplies ? (
                  <div className="mt-2.5 flex w-full flex-wrap gap-2">
                    {msg.quickReplies!.map((qr) => (
                      <button
                        key={`${qr.kind}-${qr.value}`}
                        type="button"
                        onClick={() => handleQuickReply(qr)}
                        className={`min-h-[44px] rounded-full border px-4 py-2 text-[14.5px] font-bold transition active:scale-[0.98] ${
                          qr.kind === 'home'
                            ? 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            : 'border-[#0F4C81]/30 bg-white text-[#0F4C81] hover:border-[#0F4C81] hover:bg-[#0F4C81]/5'
                        }`}
                      >
                        {qr.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}

          {isLoading && (
            <div className="animate-fade-slide-up flex items-start gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#0F4C81]/15 bg-sky-50 p-0.5">
                <img
                  src={parangiUrl}
                  alt="파랑이"
                  className="h-full w-full animate-bounce object-contain"
                />
              </span>
              <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-[14.5px] text-slate-600">
                안내자료를 확인하고 있습니다...
              </div>
            </div>
          )}
        </div>
        <div ref={bottomRef} />
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="mx-auto flex max-w-2xl items-center gap-2 px-3 py-2.5 sm:px-4"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isLoading}
            placeholder="궁금한 내용을 편하게 말씀해 주세요"
            className="min-h-[48px] flex-1 rounded-2xl border border-slate-300 bg-slate-50 px-4 text-[15.5px] text-slate-900 placeholder:text-slate-400 focus:border-[#0F4C81] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/15 disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || isLoading}
            aria-label="전송"
            className="flex min-h-[48px] min-w-[52px] items-center justify-center rounded-2xl bg-[#0F4C81] px-4 text-white transition active:scale-95 hover:bg-[#0c3e6a] disabled:bg-slate-300"
          >
            <Send className="h-5 w-5" />
          </button>
        </form>
      </footer>
    </div>
  );
};
