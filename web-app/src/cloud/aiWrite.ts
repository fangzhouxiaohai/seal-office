import { columnName, emptySheet, parseSlidesBytes, parseSheetBytes, sanitizeHtml } from './content';
import type { CloudDoc, SheetData, SlideData } from './content';
import { renderMarkdown } from '../lib/markdown';
import { utf8Text } from '../lib/crypto';

export type AiWriteMode = 'append' | 'replace';

export function canWriteToDoc(doc: Pick<CloudDoc, 'docType'> | null | undefined): boolean {
  return Boolean(doc && (doc.docType === 'word' || doc.docType === 'sheet' || doc.docType === 'ppt'));
}

export function stripMarkdown(text: string): string {
  return (text || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*```[^\n]*$/gm, '')
    .replace(/^\s*~~~[^\n]*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/_([^_\n]+)_/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function markdownToWordHtml(markdown: string): string {
  return sanitizeHtml(renderMarkdown(markdown, { interactive: false })) || '<p></p>';
}

export function buildWordContent(existing: string, markdown: string, mode: AiWriteMode): string {
  const generated = markdownToWordHtml(markdown);
  const base = (existing || '').trim();
  if (mode === 'replace' || !base) return generated;
  return existing + '<hr>' + generated;
}

function splitRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split('|').map((cell) => cell.trim());
}

function isSeparator(line: string): boolean {
  if (!line.includes('-')) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

export function markdownToRows(markdown: string): string[][] {
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const tableRows: string[][] = [];
  let i = 0;
  let foundTable = false;
  while (i < lines.length) {
    if (lines[i].includes('|') && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      tableRows.push(splitRow(lines[i]));
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        tableRows.push(splitRow(lines[i]));
        i += 1;
      }
      foundTable = true;
      continue;
    }
    i += 1;
  }
  if (foundTable && tableRows.length > 0) return tableRows;

  const rows: string[][] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^```|^~~~/.test(line)) continue;
    if (line.includes('```')) continue;
    let cells: string[];
    if (line.includes('	')) {
      cells = line.split('	').map((cell) => stripMarkdown(cell).replace(/^•\s+/, '').trim());
    } else if (line.includes('|')) {
      cells = splitRow(line).map((cell) => stripMarkdown(cell).trim());
    } else {
      const cleaned = stripMarkdown(line).replace(/^•\s+/, '').replace(/^\d+[.)]\s+/, '').trim();
      if (!cleaned) continue;
      cells = [cleaned];
    }
    if (cells.some((cell) => cell !== '')) rows.push(cells);
  }
  return rows;
}

function rowsToCells(rows: string[][]): Record<string, string> {
  const cells: Record<string, string> = {};
  rows.forEach((row, rowIndex) => {
    row.forEach((cell, colIndex) => {
      if (cell !== '') cells[columnName(colIndex) + (rowIndex + 1)] = cell;
    });
  });
  return cells;
}

export function buildSheetContent(existing: SheetData, markdown: string, mode: AiWriteMode): SheetData {
  const rows = markdownToRows(markdown);
  const active = Math.max(0, Math.min(existing.sheets.length - 1, existing.activeSheet));
  const currentSheet = existing.sheets[active];
  if (mode === 'replace') {
    return {
      version: 1,
      sheets: [{ name: currentSheet?.name || '工作表 1', cells: rowsToCells(rows) }],
      activeSheet: 0,
    };
  }
  if (rows.length === 0) return existing;
  const cells = { ...(currentSheet?.cells || {}) };
  let maxRow = 0;
  for (const key of Object.keys(cells)) {
    const match = /^[A-Z]+(\d+)$/.exec(key);
    if (match) maxRow = Math.max(maxRow, Number(match[1]));
  }
  const startRow = maxRow > 0 ? maxRow + 2 : 1;
  rows.forEach((row, rowIndex) => {
    row.forEach((cell, colIndex) => {
      if (cell !== '') cells[columnName(colIndex) + (startRow + rowIndex)] = cell;
    });
  });
  const sheets = existing.sheets.length > 0
    ? existing.sheets.map((sheet, index) => (index === active ? { ...sheet, cells } : sheet))
    : [{ name: '工作表 1', cells }];
  return { version: 1, sheets, activeSheet: active };
}

export function markdownToSlideItems(markdown: string, fallbackTitle: string, idPrefix: string): SlideData['slides'] {
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const sections: Array<{ title: string; lines: string[] }> = [];
  const leading: string[] = [];
  let current: { title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const heading = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { title: stripMarkdown(heading[1]).trim() || fallbackTitle, lines: [] };
    } else if (current) {
      current.lines.push(line);
    } else {
      leading.push(line);
    }
  }
  if (current) sections.push(current);

  const intro = leading.join('\n').trim();
  if (sections.length === 0) {
    if (intro) {
      const chunks = intro.split(/\n{2,}/).map((chunk) => chunk.trim()).filter(Boolean);
      chunks.forEach((chunk, index) => {
        sections.push({
          title: index === 0 ? fallbackTitle : '要点 ' + (index + 1),
          lines: chunk.split('\n'),
        });
      });
    } else {
      sections.push({ title: fallbackTitle, lines: [] });
    }
  } else if (intro) {
    sections[0].lines.unshift(intro);
  }

  return sections.map((section, index) => ({
    id: idPrefix + '-' + (index + 1),
    title: (section.title || fallbackTitle).slice(0, 80),
    body: stripMarkdown(section.lines.join('\n')).trim(),
    dark: false,
    notes: '',
  }));
}

export function buildSlidesContent(existing: SlideData, markdown: string, mode: AiWriteMode, fallbackTitle: string): SlideData {
  const prefix = 'ai-' + Date.now().toString(36);
  const generated = markdownToSlideItems(markdown, fallbackTitle, prefix);
  if (mode === 'replace') {
    return {
      version: 1,
      theme: existing.theme || 'ocean',
      slides: generated.length > 0
        ? generated
        : [{ id: prefix + '-1', title: fallbackTitle, body: '', dark: false, notes: '' }],
    };
  }
  return {
    version: 1,
    theme: existing.theme || 'ocean',
    slides: [...(existing.slides || []), ...generated],
  };
}

export async function resolveAiWriteContent(
  doc: CloudDoc,
  markdown: string,
  mode: AiWriteMode,
  readContent: (doc: CloudDoc) => Promise<Uint8Array>,
): Promise<string | SheetData | SlideData> {
  if (doc.docType === 'pdf') throw new Error('PDF 文件暂不支持写入 AI 内容，请选择文字文档、表格或演示文稿');
  const hasContent = (Number(doc.version) || 0) >= 1;
  if (doc.docType === 'word') {
    const existing = hasContent ? utf8Text(await readContent(doc)) : '';
    return buildWordContent(existing, markdown, mode);
  }
  if (doc.docType === 'sheet') {
    const existing = hasContent ? parseSheetBytes(await readContent(doc)) : emptySheet();
    return buildSheetContent(existing, markdown, mode);
  }
  if (doc.docType === 'ppt') {
    const existing: SlideData = hasContent
      ? parseSlidesBytes(await readContent(doc), doc.name)
      : { version: 1, slides: [], theme: 'ocean' };
    return buildSlidesContent(existing, markdown, mode, doc.name);
  }
  throw new Error('该文件类型暂不支持写入 AI 内容');
}
