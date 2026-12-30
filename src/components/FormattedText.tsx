import React from 'react';

interface FormattedTextProps {
  text: string;
  className?: string;
}

function renderInline(line: string): React.ReactNode[] {
  // **굵게** 및 `코드/전화번호` 인라인 파싱
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      const inner = part.slice(1, -1);
      // 전화번호 패턴이면 클릭 시 바로 통화 연결
      if (/^(0\d{1,2}-\d{3,4}-\d{4}|15\d{2}-\d{4})$/.test(inner)) {
        return (
          <a
            key={idx}
            href={`tel:${inner.replace(/-/g, '')}`}
            className="inline-flex items-center rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[14px] font-semibold text-teal-800 underline decoration-teal-300 underline-offset-2 hover:bg-teal-100"
          >
            {inner}
          </a>
        );
      }
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[14px] text-slate-800"
        >
          {inner}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const FormattedText: React.FC<FormattedTextProps> = ({ text, className = '' }) => {
  const lines = text.split('\n');

  return (
    <div className={`space-y-1.5 text-[15.5px] leading-[1.65] text-slate-800 ${className}`}>
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1.5" />;
        }
        if (line.startsWith('#### ')) {
          return (
            <h4 key={idx} className="pt-2 text-[15px] font-bold text-[#0F4C81]">
              {renderInline(line.slice(5))}
            </h4>
          );
        }
        if (line.startsWith('### ')) {
          return (
            <h3 key={idx} className="pt-1 text-[16px] font-bold text-slate-900">
              {renderInline(line.slice(4))}
            </h3>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-600" />
              <div className="flex-1">{renderInline(line.slice(2))}</div>
            </div>
          );
        }
        const numberedMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#0F4C81]/10 text-xs font-bold text-[#0F4C81]">
                {numberedMatch[1]}
              </span>
              <div className="flex-1">{renderInline(numberedMatch[2])}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInline(rawLine)}</p>;
      })}
    </div>
  );
};
