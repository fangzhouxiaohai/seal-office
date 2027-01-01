import { apiJson, errorMessage } from '../services/api';
import { fromBase64, toBase64, utf8Bytes, utf8Text } from '../lib/crypto';
import { fileExtension, stripExtension } from '../lib/format';
import type { DocType } from '../types';

export interface CloudMeta {
  name: string;
  filename?: string;
  template?: string;
  text?: string;
  cover?: string;
  category?: string;
  description?: string;
  license?: string;
  key: string;
  docType?: DocType;
  mime?: string;
  starred?: boolean;
  shared?: boolean;
  team?: boolean;
  device?: boolean;
  frequent?: boolean;
  imported?: boolean;
  sourceFormat?: string;
  [key: string]: unknown;
}

export interface CloudDoc {
  id: string;
  parent: string | null;
  kind: string;
  docType: DocType;
  name: string;
  filename: string;
  meta: CloudMeta;
  version: number;
  deleted: number;
  updated: number;
  created: number | null;
  bytes: number | null;
  tagIds: string[];
  starred: boolean;
  isFolder?: boolean;
}

export interface SheetTab {
  name: string;
  cells: Record<string, string>;
}

export interface SheetData {
  version: 1;
  sheets: SheetTab[];
  activeSheet: number;
  rows?: number;
  cols?: number;
}

export interface SlideItem {
  id: string;
  title: string;
  body: string;
  dark: boolean;
  notes?: string;
  image?: string;
}

export interface SlideData {
  version: 1;
  slides: SlideItem[];
  theme: string;
}

export type WordContent = string;
export type SheetContent = SheetData;
export type SlideContent = SlideData;
export type DocContent = WordContent | SheetContent | SlideContent | Uint8Array;

export const DOC_EXTENSIONS: Record<Exclude<DocType, 'mind' | 'flow' | 'form' | 'design'>, string> = {
  word: 'html',
  sheet: 'json',
  ppt: 'json',
  pdf: 'pdf',
};

const OFFICE_EXT: Record<string, Exclude<DocType, 'mind' | 'flow' | 'form' | 'design'>> = {
  docx: 'word', doc: 'word', rtf: 'word', odt: 'word', wps: 'word', txt: 'word', md: 'word', html: 'word', htm: 'word', sldoc: 'word', sealdoc: 'word',
  xlsx: 'sheet', xls: 'sheet', csv: 'sheet', tsv: 'sheet', ods: 'sheet', et: 'sheet', slxls: 'sheet', sealsheet: 'sheet',
  pptx: 'ppt', ppt: 'ppt', odp: 'ppt', dps: 'ppt', slppt: 'ppt', sealshow: 'ppt',
  pdf: 'pdf', spdf: 'pdf', ofd: 'pdf',
};

export function inferDocType(meta: Partial<CloudMeta>, filename = ''): Exclude<DocType, 'mind' | 'flow' | 'form' | 'design'> {
  const declared = meta.docType;
  if (declared === 'word' || declared === 'sheet' || declared === 'ppt' || declared === 'pdf') return declared;
  const ext = fileExtension(filename || meta.filename || meta.name || '');
  if (OFFICE_EXT[ext]) return OFFICE_EXT[ext];
  const tpl = String(meta.template || '');
  if (tpl === 'sheet') return 'sheet';
  if (tpl === 'ppt') return 'ppt';
  if (tpl === 'pdf') return 'pdf';
  return 'word';
}

export function mimeForType(type: DocType): string {
  if (type === 'sheet' || type === 'ppt') return 'application/json';
  if (type === 'pdf') return 'application/pdf';
  return 'text/html';
}

export function defaultName(type: DocType): string {
  if (type === 'sheet') return '未命名电子表格';
  if (type === 'ppt') return '未命名演示文稿';
  if (type === 'pdf') return '未命名 PDF 文档';
  return '未命名文字文档';
}

export function emptySheet(title = '工作表 1'): SheetData {
  return { version: 1, sheets: [{ name: title, cells: {} }], activeSheet: 0 };
}

export function defaultSheetContent(title: string, desc = ''): SheetData {
  return {
    version: 1,
    sheets: [{
      name: '工作表 1',
      cells: {
        A1: title,
        A3: '项目',
        B3: '内容',
        C3: '备注',
        A4: '说明',
        B4: desc || '在这里填写你的数据',
        C4: '',
        A5: '创建时间',
        B5: new Date().toLocaleDateString('zh-CN'),
      },
    }],
    activeSheet: 0,
  };
}

export function defaultSlidesContent(title: string, desc = ''): SlideData {
  return {
    version: 1,
    theme: 'ocean',
    slides: [
      { id: 's1', title, body: desc || '点击编辑标题与正文，开始制作你的演示文稿', dark: true, notes: '封面页' },
      { id: 's2', title: '核心内容', body: '要点一　要点二　要点三', dark: false, notes: '' },
      { id: 's3', title: '总结与下一步', body: '总结关键结论，并列出接下来的行动计划', dark: false, notes: '' },
    ],
  };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function textToHtml(text: string): string {
  const blocks = text.replace(/\r\n/g, '\n').split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  if (blocks.length === 0) return '<p></p>';
  return blocks.map((block) => {
    const lines = block.split('\n').map((line) => escapeHtml(line)).join('<br>');
    return '<p>' + lines + '</p>';
  }).join('');
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inList = false;
  const inline = (value: string) => escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (heading) {
      if (inList) { html.push('</ul>'); inList = false; }
      const level = Math.min(3, heading[1].length);
      html.push('<h' + level + '>' + inline(heading[2]) + '</h' + level + '>');
    } else if (bullet) {
      if (!inList) { html.push('<ul>'); inList = true; }
      html.push('<li>' + inline(bullet[1]) + '</li>');
    } else if (line.trim() === '') {
      if (inList) { html.push('</ul>'); inList = false; }
    } else {
      if (inList) { html.push('</ul>'); inList = false; }
      html.push('<p>' + inline(line) + '</p>');
    }
  }
  if (inList) html.push('</ul>');
  return html.join('') || '<p></p>';
}

function filterInlineStyle(style: string): string {
  const allowedProps = new Set([
    'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line',
    'color', 'background-color', 'text-align', 'line-height', 'text-indent', 'letter-spacing',
    'width', 'height', 'max-width', 'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right',
    'padding', 'padding-left', 'padding-right', 'padding-top', 'padding-bottom', 'border', 'border-collapse',
    'vertical-align', 'white-space', 'list-style-type', 'border-radius',
    'border-left', 'border-top', 'border-right', 'border-bottom', 'column-count', 'column-gap', 'page-break-after',
  ]);
  const out: string[] = [];
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (!allowedProps.has(prop) || !value) continue;
    if (/url\(|expression|javascript:|@import|behavior\s*:|-moz-binding/i.test(value)) continue;
    if (value.length > 160) continue;
    out.push(prop + ': ' + value);
  }
  return out.join('; ');
}

export function sanitizeHtml(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const allowed = new Set(['P', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'STRIKE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'A', 'SPAN', 'DIV', 'HR', 'SUB', 'SUP', 'IMG', 'FONT', 'MARK']);
  const dangerous = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'SVG', 'MATH']);
  const clean = (parent: Node) => {
    const children = Array.from(parent.childNodes);
    for (const node of children) {
      if (node.nodeType === Node.TEXT_NODE) continue;
      if (node.nodeType !== Node.ELEMENT_NODE) { node.parentNode?.removeChild(node); continue; }
      const element = node as HTMLElement;
      if (dangerous.has(element.tagName)) { element.remove(); continue; }
      for (const attr of Array.from(element.attributes)) {
        const name = attr.name.toLowerCase();
        const value = attr.value.trim();
        const keep = ['href', 'src', 'alt', 'title', 'colspan', 'rowspan', 'target', 'style', 'face', 'size', 'color', 'align', 'width', 'height'].includes(name);
        if (!keep) { element.removeAttribute(attr.name); continue; }
        if (name === 'href' && !/^(https?:|mailto:|#)/i.test(value)) element.removeAttribute('href');
        if (name === 'src' && !/^(https?:|data:image\/)/i.test(value)) element.removeAttribute('src');
        if (name === 'style') {
          const filtered = filterInlineStyle(value);
          if (filtered) element.setAttribute('style', filtered);
          else element.removeAttribute('style');
        }
        if ((name === 'width' || name === 'height') && !/^\d+(\.\d+)?(%|px)?$/.test(value)) element.removeAttribute(attr.name);
        if (name === 'size' && !/^[1-7]$/.test(value)) element.removeAttribute(attr.name);
        if (name === 'color' && !/^#[0-9a-fA-F]{3,8}$/.test(value)) element.removeAttribute(attr.name);
        if (name === 'target') element.setAttribute('rel', 'noopener noreferrer');
      }
      if (!allowed.has(element.tagName)) {
        const fragment = document.createDocumentFragment();
        while (element.firstChild) fragment.appendChild(element.firstChild);
        element.replaceWith(fragment);
      } else {
        clean(element);
      }
    }
  };
  clean(doc.body);
  return doc.body.innerHTML;
}

export function serializeContent(doc: Pick<CloudDoc, 'docType'>, content: DocContent): Uint8Array {
  if (doc.docType === 'word') return utf8Bytes(typeof content === 'string' ? content : utf8Text(content as Uint8Array));
  if (doc.docType === 'sheet') return utf8Bytes(JSON.stringify(content));
  if (doc.docType === 'ppt') return utf8Bytes(JSON.stringify(content));
  return content as Uint8Array;
}

export function parseSheetBytes(bytes: Uint8Array): SheetData {
  try {
    const parsed = JSON.parse(utf8Text(bytes)) as Partial<SheetData>;
    if (parsed && Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
      const sheets = parsed.sheets.map((sheet, index) => ({
        name: typeof sheet.name === 'string' && sheet.name ? sheet.name : '工作表 ' + (index + 1),
        cells: sheet.cells && typeof sheet.cells === 'object' ? sheet.cells : {},
      }));
      const rows = Number.isFinite(Number(parsed.rows)) ? Math.max(1, Math.min(500, Math.floor(Number(parsed.rows)))) : undefined;
      const cols = Number.isFinite(Number(parsed.cols)) ? Math.max(1, Math.min(100, Math.floor(Number(parsed.cols)))) : undefined;
      return { version: 1, sheets, activeSheet: Math.max(0, Math.min(sheets.length - 1, Number(parsed.activeSheet) || 0)), rows, cols };
    }
  } catch {
    /* 非法 JSON 回退空表 */
  }
  return emptySheet();
}

export function parseSlidesBytes(bytes: Uint8Array, fallbackTitle = '未命名演示文稿'): SlideData {
  try {
    const parsed = JSON.parse(utf8Text(bytes)) as Partial<SlideData>;
    if (parsed && Array.isArray(parsed.slides) && parsed.slides.length > 0) {
      const slides: SlideItem[] = parsed.slides.map((slide, index) => ({
        id: typeof slide.id === 'string' && slide.id ? slide.id : 's' + (index + 1),
        title: typeof slide.title === 'string' ? slide.title : '',
        body: typeof slide.body === 'string' ? slide.body : '',
        dark: Boolean(slide.dark),
        notes: typeof slide.notes === 'string' ? slide.notes : '',
        image: typeof slide.image === 'string' && slide.image.startsWith('data:image/') ? slide.image : undefined,
      }));
      return { version: 1, slides, theme: typeof parsed.theme === 'string' ? parsed.theme : 'ocean' };
    }
  } catch {
    /* 非法 JSON 回退默认 */
  }
  return defaultSlidesContent(fallbackTitle);
}

export function parseCsv(text: string, delimiter = ','): Record<string, string> {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { value += '"'; i += 1; }
        else quoted = false;
      } else {
        value += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(value);
      value = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(value);
      value = '';
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
    } else {
      value += ch;
    }
  }
  row.push(value);
  if (row.some((cell) => cell !== '')) rows.push(row);
  const cells: Record<string, string> = {};
  rows.forEach((cellsRow, rowIndex) => {
    cellsRow.forEach((cell, colIndex) => {
      if (cell !== '') cells[columnName(colIndex) + (rowIndex + 1)] = cell;
    });
  });
  return cells;
}

export function columnName(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function sheetToCsv(data: SheetData): string {
  const sheet = data.sheets[data.activeSheet] ?? data.sheets[0];
  if (!sheet) return '';
  let maxRow = 0;
  let maxCol = 0;
  for (const key of Object.keys(sheet.cells)) {
    const match = /^([A-Z]+)(\d+)$/.exec(key);
    if (!match) continue;
    let col = 0;
    for (const ch of match[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
    maxRow = Math.max(maxRow, Number(match[2]));
    maxCol = Math.max(maxCol, col);
  }
  const lines: string[] = [];
  for (let r = 1; r <= maxRow; r += 1) {
    const cols: string[] = [];
    for (let c = 0; c < maxCol; c += 1) {
      const value = sheet.cells[columnName(c) + r] ?? '';
      cols.push(/[",\n\r]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value);
    }
    lines.push(cols.join(','));
  }
  return lines.join('\n');
}

export function slidesToHtml(data: SlideData, title: string): string {
  const pages = data.slides.map((slide, index) => {
    const bg = slide.dark ? '#17233f' : '#ffffff';
    const fg = slide.dark ? '#ffffff' : '#1d2129';
    return '<section style="height:540px;box-sizing:border-box;padding:64px 72px;background:' + bg + ';color:' + fg + ';page-break-after:always;">'
      + '<div style="font-size:12px;opacity:.55;margin-bottom:28px;">' + (index + 1) + ' / ' + data.slides.length + '</div>'
      + '<h1 style="font-size:42px;line-height:1.3;margin:0 0 28px;">' + escapeHtml(slide.title) + '</h1>'
      + '<p style="font-size:22px;line-height:1.7;margin:0;white-space:pre-wrap;">' + escapeHtml(slide.body) + '</p>'
      + (slide.image && slide.image.startsWith('data:image/') ? '<div style="margin-top:28px;text-align:center;"><img src="' + slide.image + '" alt="" style="max-width:100%;max-height:240px;object-fit:contain;border-radius:8px;"></div>' : '')
      + '</section>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + escapeHtml(title) + '</title></head><body style="margin:0;">' + pages + '</body></html>';
}

export function buildTemplateContent(type: DocType, title: string, desc: string): DocContent {
  if (type === 'sheet') return defaultSheetContent(title, desc);
  if (type === 'ppt') return defaultSlidesContent(title, desc);
  const points: Record<string, string[]> = {
    't-weekly': ['本周完成事项', '关键进展与数据', '风险与阻塞', '下周工作计划'],
    't-meeting': ['会议议题', '讨论要点', '会议结论', '待办事项与负责人'],
    't-roadmap': ['年度目标', '关键里程碑', '资源与预算', '风险与应对'],
    't-launch': ['活动目标', '流程与议程', '物料与嘉宾', '宣传节奏'],
    't-onboarding': ['团队介绍', '规章制度', '常用工具与资源', '入职第一周清单'],
  };
  const sections = points[title] || ['背景与目标', '核心内容', '计划与分工', '总结'];
  const body = sections.map((section, index) => '<h2>' + (index + 1) + '、' + escapeHtml(section) + '</h2><p>请在这里填写' + escapeHtml(section) + '的具体内容。</p>').join('');
  return '<h1>' + escapeHtml(title) + '</h1><p><em>' + escapeHtml(desc) + '</em></p>' + body;
}

export interface ConvertResult {
  outputFormat: string;
  bytes: Uint8Array;
}

export async function convertBytes(inputFormat: string, outputFormat: string, type: 'word' | 'table' | 'ppt' | 'pdf', bytes: Uint8Array): Promise<ConvertResult> {
  try {
    const response = await apiJson<{ outputFormat: string; data: string }>('/conversion/convert', {
      method: 'POST',
      body: { consent: true, inputFormat, outputFormat, type, data: toBase64(bytes) },
      timeoutMs: 120000,
    });
    return { outputFormat: response.outputFormat, bytes: fromBase64(response.data) };
  } catch (error) {
    throw new Error('文档转换失败：' + errorMessage(error));
  }
}

export function exportExtension(outputFormat: string): string {
  return outputFormat.replace(/^\./, '').toLowerCase();
}

export function exportFilename(name: string, outputFormat: string): string {
  const base = stripExtension(name.trim()) || '未命名文档';
  return base + '.' + exportExtension(outputFormat);
}