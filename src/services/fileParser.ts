import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Vite dev/build 모두 안정적으로 동작하는 PDF.js 워커 URL 설정
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedFileResult {
  fileName: string;
  extension: string;
  extractedText: string;
  sheetOrPageCount: number;
}

export const LEGACY_HWP_ERROR_MESSAGE =
  '구형 한글 파일(.hwp)은 브라우저에서 직접 읽을 수 없습니다. 한글에서 [다른 이름으로 저장 → PDF 또는 HWPX]로 저장 후 올려주시거나, 아래 [텍스트·표 직접 붙여넣기] 탭에 내용을 복사해 붙여넣어 주세요.';

/**
 * OLE2 Compound Document 시그니처(D0 CF 11 E0) 감지 — 확장자를 바꾼 구형 .hwp 파일 차단
 */
function isLegacyOleCompoundFile(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 8) return false;
  const header = new Uint8Array(buffer, 0, 8);
  return (
    header[0] === 0xd0 &&
    header[1] === 0xcf &&
    header[2] === 0x11 &&
    header[3] === 0xe0
  );
}

/**
 * UTF-8 우선 디코딩 후 한국어 EUC-KR(CP949) 자동 폴백
 */
function decodeTextBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(buffer);
    } catch {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }
}

/**
 * 엑셀(.xlsx, .xls) 및 CSV(.csv) 추출 -> 시트별 마크다운 표 + 행 텍스트로 변환
 */
async function extractSpreadsheet(file: File): Promise<ParsedFileResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'xlsx';
  const buffer = await file.arrayBuffer();

  let workbook: XLSX.WorkBook;
  if (ext === 'csv') {
    const csvText = decodeTextBuffer(buffer);
    workbook = XLSX.read(csvText, { type: 'string' });
  } else {
    workbook = XLSX.read(buffer, { type: 'array', codepage: 65001 });
  }

  const sections: string[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    if (rows.length === 0) continue;

    const cleanedRows = rows
      .map((row) =>
        row.map((cell) =>
          String(cell ?? '')
            .replace(/\r?\n/g, ' ')
            .trim()
        )
      )
      .filter((row) => row.some((cell) => cell.length > 0));

    if (cleanedRows.length === 0) continue;

    const maxCols = Math.max(...cleanedRows.map((r) => r.length));
    const normalized = cleanedRows.map((r) => {
      const padded = [...r];
      while (padded.length < maxCols) padded.push('');
      return padded;
    });

    const header = normalized[0];
    const divider = header.map(() => '---');
    const body = normalized.slice(1);

    const mdTable = [
      `## 시트: ${sheetName}`,
      `| ${header.join(' | ')} |`,
      `| ${divider.join(' | ')} |`,
      ...body.map((r) => `| ${r.join(' | ')} |`),
    ].join('\n');

    sections.push(mdTable);
  }

  const extractedText = sections.join('\n\n').trim();
  if (!extractedText) {
    throw new Error('엑셀/CSV 파일에서 읽을 수 있는 텍스트나 표 데이터를 찾지 못했습니다.');
  }

  return {
    fileName: file.name,
    extension: ext,
    extractedText,
    sheetOrPageCount: workbook.SheetNames.length,
  };
}

/**
 * PDF(.pdf) 텍스트 및 행 구조 추출
 */
async function extractPdf(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);

  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data,
      useSystemFonts: true,
    });
    pdf = await loadingTask.promise;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `PDF 파일을 여는 중 오류가 발생했습니다 (${detail}). 암호가 걸린 PDF이거나 손상된 파일일 수 있습니다.`
    );
  }

  const pageTexts: string[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    const lineBuckets = new Map<number, { x: number; str: string }[]>();

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const transform = item.transform as number[];
      const x = Math.round(transform[4] || 0);
      const yBucket = Math.round((transform[5] || 0) / 5) * 5;
      const bucket = lineBuckets.get(yBucket) || [];
      bucket.push({ x, str: item.str.trim() });
      lineBuckets.set(yBucket, bucket);
    }

    const sortedYs = Array.from(lineBuckets.keys()).sort((a, b) => b - a);
    const lines = sortedYs.map((y) => {
      const rowItems = (lineBuckets.get(y) || []).sort((a, b) => a.x - b.x);
      return rowItems.map((i) => i.str).join('  ');
    });

    if (lines.length > 0) {
      pageTexts.push(`[페이지 ${pageNum}]\n${lines.join('\n')}`);
    }
  }

  const extractedText = pageTexts.join('\n\n').trim();
  if (!extractedText) {
    throw new Error(
      'PDF에서 선택 가능한 텍스트를 찾지 못했습니다. 스캔된 이미지 PDF인 경우 텍스트가 추출되지 않으니, 원본 엑셀/HWPX 파일을 올리거나 [텍스트·표 직접 붙여넣기] 탭을 이용해 주세요.'
    );
  }

  return {
    fileName: file.name,
    extension: 'pdf',
    extractedText,
    sheetOrPageCount: pdf.numPages,
  };
}

/**
 * HWPX(.hwpx) 내부 OWPML XML(Contents/section*.xml) 단락 및 표 추출
 */
function parseHwpxXmlSection(xmlString: string): string {
  try {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlString, 'application/xml');
    if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
      throw new Error('XML parse fallback');
    }

    const blocks: string[] = [];

    const extractTextFromNode = (node: Element): string => {
      const texts: string[] = [];
      const walker = xmlDoc.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
      let current = walker.nextNode() as Element | null;
      while (current) {
        const local = current.localName || current.tagName.split(':').pop() || '';
        if (local === 't' && current.textContent) {
          texts.push(current.textContent);
        } else if (local === 'lineBreak') {
          texts.push(' ');
        }
        current = walker.nextNode() as Element | null;
      }
      return texts.join('').replace(/\s+/g, ' ').trim();
    };

    const isInsideTable = (el: Element): boolean => {
      let parent = el.parentElement;
      while (parent) {
        const local = parent.localName || parent.tagName.split(':').pop() || '';
        if (local === 'tbl') return true;
        parent = parent.parentElement;
      }
      return false;
    };

    const allElements = Array.from(xmlDoc.getElementsByTagName('*'));
    for (const el of allElements) {
      const local = el.localName || el.tagName.split(':').pop() || '';

      if (local === 'tbl' && !isInsideTable(el)) {
        const rowEls = Array.from(el.children).filter(
          (c) => (c.localName || c.tagName.split(':').pop()) === 'tr'
        );
        const tableRows: string[][] = [];
        for (const tr of rowEls) {
          const cellEls = Array.from(tr.children).filter(
            (c) => (c.localName || c.tagName.split(':').pop()) === 'tc'
          );
          const rowTexts = cellEls.map((tc) => extractTextFromNode(tc));
          if (rowTexts.some((cell) => cell.length > 0)) {
            tableRows.push(rowTexts);
          }
        }
        if (tableRows.length > 0) {
          const maxCols = Math.max(...tableRows.map((r) => r.length));
          const padded = tableRows.map((r) => {
            const copy = [...r];
            while (copy.length < maxCols) copy.push('');
            return copy;
          });
          const header = padded[0];
          const divider = header.map(() => '---');
          const md = [
            `| ${header.join(' | ')} |`,
            `| ${divider.join(' | ')} |`,
            ...padded.slice(1).map((r) => `| ${r.join(' | ')} |`),
          ].join('\n');
          blocks.push(md);
        }
      } else if (local === 'p' && !isInsideTable(el)) {
        const hasChildTbl = Array.from(el.getElementsByTagName('*')).some(
          (child) => (child.localName || child.tagName.split(':').pop()) === 'tbl'
        );
        if (!hasChildTbl) {
          const line = extractTextFromNode(el);
          if (line) blocks.push(line);
        }
      }
    }

    if (blocks.length > 0) {
      return blocks.join('\n');
    }
  } catch {
    // 정규식 폴백
  }

  // <hp:t>...</hp:t> 직접 추출 폴백
  const matches = Array.from(xmlString.matchAll(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g))
    .map((m) => m[1].trim())
    .filter(Boolean);
  if (matches.length > 0) {
    return matches.join('\n');
  }

  return xmlString
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function extractHwpx(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  if (isLegacyOleCompoundFile(buffer)) {
    throw new Error(LEGACY_HWP_ERROR_MESSAGE);
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error(
      '유효한 HWPX 파일이 아닙니다. 한글에서 [다른 이름으로 저장 > HWPX 또는 PDF]로 저장 후 올려주세요.'
    );
  }

  const sectionPaths = Object.keys(zip.files)
    .filter((p) => /(?:^|\/)contents\/section\d+\.xml$/i.test(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const sections: string[] = [];
  for (const path of sectionPaths) {
    const xmlStr = await zip.files[path].async('string');
    const parsed = parseHwpxXmlSection(xmlStr);
    if (parsed) sections.push(parsed);
  }

  let extractedText = sections.join('\n\n').trim();

  // section XML에서 못 읽은 경우 한컴 미리보기 텍스트(Preview/PrvText.txt) 자동 폴백
  if (!extractedText) {
    const prvPath = Object.keys(zip.files).find((p) => /preview\/prvtext\.txt$/i.test(p));
    if (prvPath) {
      const prvBuf = await zip.files[prvPath].async('arraybuffer');
      extractedText = decodeTextBuffer(prvBuf).replace(/\0/g, '').trim();
    }
  }

  if (!extractedText) {
    throw new Error(
      'HWPX 문서에서 추출할 텍스트가 없습니다. 내용이 이미지로만 되어 있다면 [텍스트·표 직접 붙여넣기] 탭을 이용해 주세요.'
    );
  }

  return {
    fileName: file.name,
    extension: 'hwpx',
    extractedText,
    sheetOrPageCount: Math.max(sectionPaths.length, 1),
  };
}

/**
 * Word(.docx) 문서 추출 (jszip word/document.xml)
 */
async function extractDocx(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docEntry = zip.files['word/document.xml'];
  if (!docEntry) {
    throw new Error('DOCX 내부 본문(word/document.xml)을 찾을 수 없습니다.');
  }
  const xml = await docEntry.async('string');
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xml, 'application/xml');
  const paragraphs = Array.from(xmlDoc.getElementsByTagName('*'))
    .filter((el) => (el.localName || el.tagName.split(':').pop()) === 'p')
    .map((p) => p.textContent?.trim() || '')
    .filter(Boolean);

  const extractedText = paragraphs.join('\n').trim();
  if (!extractedText) {
    throw new Error('DOCX 파일에서 텍스트를 추출하지 못했습니다.');
  }
  return {
    fileName: file.name,
    extension: 'docx',
    extractedText,
    sheetOrPageCount: 1,
  };
}

/**
 * 일반 텍스트(.txt, .md) 추출
 */
async function extractPlainText(file: File): Promise<ParsedFileResult> {
  const buffer = await file.arrayBuffer();
  const extractedText = decodeTextBuffer(buffer).trim();
  if (!extractedText) {
    throw new Error('텍스트 파일 내용이 비어 있습니다.');
  }
  return {
    fileName: file.name,
    extension: file.name.split('.').pop()?.toLowerCase() || 'txt',
    extractedText,
    sheetOrPageCount: 1,
  };
}

/**
 * 통합 멀티 포맷 파일 파서 진입점
 */
export async function parseUploadedWelfareFile(file: File): Promise<ParsedFileResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  if (ext === 'hwp') {
    throw new Error(LEGACY_HWP_ERROR_MESSAGE);
  }
  if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    return extractSpreadsheet(file);
  }
  if (ext === 'pdf') {
    return extractPdf(file);
  }
  if (ext === 'hwpx') {
    return extractHwpx(file);
  }
  if (ext === 'docx') {
    return extractDocx(file);
  }
  if (ext === 'txt' || ext === 'md') {
    return extractPlainText(file);
  }

  throw new Error(
    `지원하지 않는 파일 형식(.${ext || '알수없음'})입니다. PDF, XLSX, XLS, CSV, HWPX, DOCX, TXT 파일을 올려주시거나 [텍스트·표 직접 붙여넣기] 탭을 이용해 주세요.`
  );
}
