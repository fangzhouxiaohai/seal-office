// 浏览器端 Office 文件生成：不依赖服务端不支持的 html/csv 转换输入。
// 生成标准 OOXML（docx / xlsx / pptx）后，PDF 由服务端对标准容器做转换。
import type { SheetData, SlideData } from './content';
import { columnName } from './content';

const encoder = new TextEncoder();

function xmlEscape(value: string): string {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function bytesOf(text: string): Uint8Array {
  return encoder.encode(text);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

interface ZipFile {
  name: string;
  data: Uint8Array;
}

/** 最小 ZIP 写入器（store 方式），OOXML 读取器均可正常打开。 */
function buildZip(files: ZipFile[]): Uint8Array {
  const now = new Date();
  const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((Math.floor(now.getSeconds() / 2)) & 31);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBytes = bytesOf(file.name);
    const crc = crc32(file.data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, file.data.length, true);
    lv.setUint32(22, file.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    localParts.push(local, file.data);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, file.data.length, true);
    cv.setUint32(24, file.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length + file.data.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) { out.set(part, pos); pos += part.length; }
  return out;
}

function dataUrlBytes(url: string): { mime: string; ext: string; bytes: Uint8Array } | null {
  const match = /^data:image\/(png|jpe?g|gif);base64,(.+)$/i.exec(url.trim());
  if (!match) return null;
  try {
    const binary = atob(match[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const kind = match[1].toLowerCase();
    const mime = kind === 'jpg' || kind === 'jpeg' ? 'image/jpeg' : 'image/' + kind;
    const ext = kind === 'jpg' || kind === 'jpeg' ? 'jpeg' : kind;
    return { mime, ext, bytes };
  } catch {
    return null;
  }
}

function loadImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') { resolve({ width: 480, height: 320 }); return; }
    const image = new Image();
    let settled = false;
    const done = (width: number, height: number) => { if (!settled) { settled = true; resolve({ width, height }); } };
    image.onload = () => done(image.naturalWidth || 480, image.naturalHeight || 320);
    image.onerror = () => done(480, 320);
    window.setTimeout(() => done(480, 320), 1500);
    image.src = dataUrl;
  });
}

function decodeHtml(html: string): HTMLElement {
  const parser = new DOMParser();
  return parser.parseFromString('<!doctype html><html><body>' + html + '</body></html>', 'text/html').body;
}

function normalizeColor(value: string): string | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (!text || text === 'transparent' || text === 'inherit' || text === 'initial' || text === 'auto') return null;
  const names: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', purple: '800080' };
  if (names[text]) return names[text];
  let match = /^#([0-9a-f]{3})$/.exec(text);
  if (match) return match[1].split('').map((ch) => ch + ch).join('').toUpperCase();
  match = /^#([0-9a-f]{6})$/.exec(text);
  if (match) return match[1].toUpperCase();
  match = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/.exec(text);
  if (match) {
    if (match[4] !== undefined && Number(match[4]) === 0) return null;
    return [match[1], match[2], match[3]].map((n) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  return null;
}

interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  vertAlign?: 'superscript' | 'subscript';
  color?: string;
  fill?: string;
  font?: string;
  sizeHalf?: number;
  link?: string;
}

function styleOf(el: Element): Record<string, string> {
  const map: Record<string, string> = {};
  const raw = el.getAttribute('style') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    map[part.slice(0, idx).trim().toLowerCase()] = part.slice(idx + 1).trim();
  }
  return map;
}

function pxToHalfPoint(value: string): number | null {
  const match = /^([\d.]+)\s*(px|pt)?$/i.exec(value.trim());
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const px = match[2] && match[2].toLowerCase() === 'pt' ? num * 96 / 72 : num;
  return Math.max(12, Math.min(400, Math.round(px * 1.5)));
}

function mergeRunStyle(base: RunStyle, el: Element): RunStyle {
  const next: RunStyle = { ...base };
  const tag = el.tagName.toLowerCase();
  if (tag === 'b' || tag === 'strong') next.bold = true;
  if (tag === 'i' || tag === 'em') next.italic = true;
  if (tag === 'u' || tag === 'ins') next.underline = true;
  if (tag === 's' || tag === 'strike' || tag === 'del') next.strike = true;
  if (tag === 'sup') next.vertAlign = 'superscript';
  if (tag === 'sub') next.vertAlign = 'subscript';
  if (tag === 'a') {
    const href = el.getAttribute('href');
    if (href && /^https?:\/\//i.test(href.trim())) { next.link = href.trim(); next.color = next.color || '0563C1'; next.underline = true; }
  }
  const style = styleOf(el);
  if (style['font-weight']) next.bold = style['font-weight'] === 'bold' || style['font-weight'] === 'bolder' || Number(style['font-weight']) >= 600;
  if (style['font-style']) next.italic = /italic|oblique/i.test(style['font-style']);
  if (style['text-decoration'] || style['text-decoration-line']) {
    const deco = style['text-decoration'] || style['text-decoration-line'];
    if (/underline/i.test(deco)) next.underline = true;
    if (/line-through/i.test(deco)) next.strike = true;
  }
  if (style.color) { const c = normalizeColor(style.color); if (c) next.color = c; }
  if (style['background-color'] || style['background']) { const c = normalizeColor(style['background-color'] || style.background); if (c) next.fill = c; }
  if (style['font-size']) { const sz = pxToHalfPoint(style['font-size']); if (sz) next.sizeHalf = sz; }
  if (style['font-family']) next.font = style['font-family'].split(',')[0].trim().replace(/^["']|["']$/g, '');
  if (tag === 'font') {
    const color = el.getAttribute('color'); const c = normalizeColor(color || ''); if (c) next.color = c;
    const face = el.getAttribute('face'); if (face) next.font = face;
  }
  return next;
}

function runXml(text: string, style: RunStyle): string {
  if (!text) return '';
  const props: string[] = [];
  if (style.font) props.push('<w:rFonts w:ascii="' + xmlEscape(style.font) + '" w:hAnsi="' + xmlEscape(style.font) + '" w:eastAsia="' + xmlEscape(style.font) + '"/>');
  if (style.bold) props.push('<w:b/><w:bCs/>');
  if (style.italic) props.push('<w:i/><w:iCs/>');
  if (style.underline) props.push('<w:u w:val="single"/>');
  if (style.strike) props.push('<w:strike/>');
  if (style.vertAlign) props.push('<w:vertAlign w:val="' + style.vertAlign + '"/>');
  if (style.color) props.push('<w:color w:val="' + style.color + '"/>');
  if (style.fill) props.push('<w:shd w:val="clear" w:color="auto" w:fill="' + style.fill + '"/>');
  if (style.sizeHalf) props.push('<w:sz w:val="' + style.sizeHalf + '"/><w:szCs w:val="' + style.sizeHalf + '"/>');
  return '<w:r>' + (props.length ? '<w:rPr>' + props.join('') + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + xmlEscape(text) + '</w:t></w:r>';
}

interface ImageAsset { src: string; ext: string; bytes: Uint8Array; width: number; height: number; relId?: string; name?: string }

async function collectDocxImages(body: HTMLElement): Promise<Map<Element, ImageAsset>> {
  const map = new Map<Element, ImageAsset>();
  const images = Array.from(body.querySelectorAll('img'));
  for (const img of images) {
    const src = img.getAttribute('src') || '';
    const data = dataUrlBytes(src);
    if (!data) continue;
    const size = await loadImageSize(src);
    map.set(img, { src, ext: data.ext, bytes: data.bytes, width: size.width, height: size.height });
  }
  return map;
}

const DOCX_CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Default Extension="png" ContentType="image/png"/>'
  + '<Default Extension="jpeg" ContentType="image/jpeg"/>'
  + '<Default Extension="jpg" ContentType="image/jpeg"/>'
  + '<Default Extension="gif" ContentType="image/gif"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
  + '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'
  + '</Types>';

const DOCX_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
  + '</Relationships>';

const DOCX_STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
  + '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault>'
  + '<w:pPrDefault><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
  + '</w:styles>';

interface DocxOptions {
  title?: string;
  widthPx?: number;
  heightPx?: number;
  landscape?: boolean;
}

export async function buildDocxFromHtml(html: string, options: DocxOptions = {}): Promise<Uint8Array> {
  const body = decodeHtml(html);
  const imageMap = await collectDocxImages(body);
  const rels: string[] = [];
  const media: ZipFile[] = [];
  let relSeq = 5;
  let docPrSeq = 1;

  const imageRunXml = (el: Element): string => {
    const asset = imageMap.get(el);
    if (!asset) return '';
    if (!asset.relId) {
      asset.relId = 'rId' + relSeq;
      relSeq += 1;
      asset.name = 'image' + media.length + 1 + '.' + asset.ext;
      media.push({ name: 'word/media/' + asset.name, data: asset.bytes });
      rels.push('<Relationship Id="' + asset.relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + asset.name + '"/>');
    }
    const maxWidth = 560;
    let width = asset.width || 480;
    let height = asset.height || 320;
    if (width > maxWidth) { height = Math.round(height * maxWidth / width); width = maxWidth; }
    if (height > 720) { width = Math.round(width * 720 / height); height = 720; }
    const cx = Math.round(width * 9525);
    const cy = Math.round(height * 9525);
    const id = docPrSeq;
    docPrSeq += 1;
    return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
      + '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + id + '" name="Picture ' + id + '"/>'
      + '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>'
      + '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + '<pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + xmlEscape(asset.name || 'image') + '"/><pic:cNvPicPr/></pic:nvPicPr>'
      + '<pic:blipFill><a:blip r:embed="' + asset.relId + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
      + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
      + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  };

  const inlineRuns = (parent: Node, base: RunStyle): string => {
    let out = '';
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.nodeValue || '').replace(/\u00a0/g, ' ');
        if (text) out += runXml(text, base);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
      if (tag === 'br') { out += '<w:r><w:br/></w:r>'; continue; }
      if (tag === 'img') { out += imageRunXml(el); continue; }
      const style = mergeRunStyle(base, el);
      if (tag === 'a' && style.link) {
        out += '<w:hyperlink r:id="' + addHyperlink(style.link) + '">' + inlineRuns(el, style) + '</w:hyperlink>';
        continue;
      }
      out += inlineRuns(el, style);
    }
    return out;
  };

  const links: string[] = [];
  const addHyperlink = (href: string): string => {
    const id = 'rId' + relSeq;
    relSeq += 1;
    links.push('<Relationship Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + xmlEscape(href) + '" TargetMode="External"/>');
    return id;
  };

  const paragraph = (runs: string, props: { align?: string; style?: string; indentLeft?: number; firstLine?: number; borderLeft?: boolean; borderBottom?: boolean; spacingBefore?: number; spacingAfter?: number } = {}): string => {
    const pPr: string[] = [];
    if (props.style) pPr.push('<w:pStyle w:val="' + props.style + '"/>');
    if (props.align) {
      const map: Record<string, string> = { left: 'left', center: 'center', right: 'right', justify: 'both', start: 'left', end: 'right' };
      const val = map[props.align];
      if (val) pPr.push('<w:jc w:val="' + val + '"/>');
    }
    if (props.indentLeft !== undefined || props.firstLine !== undefined) {
      pPr.push('<w:ind' + (props.indentLeft !== undefined ? ' w:left="' + props.indentLeft + '"' : '') + (props.firstLine !== undefined ? ' w:firstLine="' + props.firstLine + '"' : '') + '/>');
    }
    if (props.spacingBefore !== undefined || props.spacingAfter !== undefined) {
      pPr.push('<w:spacing' + (props.spacingBefore !== undefined ? ' w:before="' + props.spacingBefore + '"' : '') + (props.spacingAfter !== undefined ? ' w:after="' + props.spacingAfter + '"' : '') + '/>');
    }
    if (props.borderLeft) pPr.push('<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C9D6F7"/></w:pBdr>');
    if (props.borderBottom) pPr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C4CCD9"/></w:pBdr>');
    return '<w:p>' + (pPr.length ? '<w:pPr>' + pPr.join('') + '</w:pPr>' : '') + (runs || '<w:r><w:t xml:space="preserve"></w:t></w:r>') + '</w:p>';
  };

  const blockAlign = (el: Element): string | undefined => styleOf(el)['text-align'] || undefined;

  const headingStyle = (level: number): { base: RunStyle; before: number; after: number } => {
    const sizes = [0, 40, 36, 32, 28, 26, 24];
    return { base: { bold: true, sizeHalf: sizes[level] || 24, font: '黑体' }, before: level === 1 ? 240 : 200, after: 120 };
  };

  const tableXml = (table: HTMLTableElement): string => {
    const rows = Array.from(table.rows);
    if (!rows.length) return '';
    const occupied = new Map<string, { rowStart: number; colStart: number }>();
    const built: string[] = [];
    let maxCols = 0;
    rows.forEach((tr, r) => {
      const cells = Array.from(tr.cells);
      let col = 0;
      let cellIndex = 0;
      const tcParts: string[] = [];
      while (cellIndex < cells.length || occupied.has(r + ',' + col)) {
        const key = r + ',' + col;
        if (occupied.has(key)) {
          const info = occupied.get(key)!;
          if (info.rowStart === r) {
            // handled when placed earlier? should not happen
          }
          tcParts.push('<w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t xml:space="preserve"></w:t></w:r></w:p></w:tc>');
          col += 1;
          continue;
        }
        if (cellIndex >= cells.length) { tcParts.push('<w:tc><w:p/></w:tc>'); col += 1; continue; }
        const cell = cells[cellIndex];
        cellIndex += 1;
        const colspan = Math.max(1, Math.min(20, cell.colSpan || 1));
        const rowspan = Math.max(1, Math.min(100, cell.rowSpan || 1));
        const isHeader = cell.tagName.toLowerCase() === 'th';
        const tcPr: string[] = [];
        if (colspan > 1) tcPr.push('<w:gridSpan w:val="' + colspan + '"/>');
        if (rowspan > 1) tcPr.push('<w:vMerge w:val="restart"/>');
        if (isHeader) tcPr.push('<w:shd w:val="clear" w:color="auto" w:fill="F2F5FA"/>');
        const cellRuns = cell.innerHTML.trim()
          ? (cell.querySelectorAll('p,div,li').length ? Array.from(cell.querySelectorAll(':scope > p, :scope > div, :scope > li')).map((p) => paragraph(inlineRuns(p, { bold: isHeader }))).join('') : paragraph(inlineRuns(cell, { bold: isHeader })))
          : '<w:p/>';
        tcParts.push('<w:tc>' + (tcPr.length ? '<w:tcPr>' + tcPr.join('') + '</w:tcPr>' : '') + cellRuns + '</w:tc>');
        for (let dr = 0; dr < rowspan; dr += 1) {
          for (let dc = 0; dc < colspan; dc += 1) {
            if (dr === 0 && dc === 0) continue;
            occupied.set((r + dr) + ',' + (col + dc), { rowStart: r, colStart: col });
          }
        }
        col += colspan;
      }
      maxCols = Math.max(maxCols, col);
      built.push('<w:tr>' + tcParts.join('') + '</w:tr>');
    });
    if (!maxCols) return '';
    const width = Math.max(2400, Math.floor(9026 / maxCols));
    const grid = Array.from({ length: maxCols }, () => '<w:gridCol w:w="' + width + '"/>').join('');
    return '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>'
      + '<w:top w:val="single" w:sz="4" w:space="0" w:color="C4CCD9"/><w:left w:val="single" w:sz="4" w:space="0" w:color="C4CCD9"/>'
      + '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="C4CCD9"/><w:right w:val="single" w:sz="4" w:space="0" w:color="C4CCD9"/>'
      + '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D9DEE8"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="D9DEE8"/>'
      + '</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'
      + grid + '</w:tblGrid>' + built.join('') + '</w:tbl>';
  };

  const blockContainer = (parent: Node, depth = 0): string => {
    let out = '';
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.nodeValue || '';
        if (text.trim()) out += paragraph(runXml(text.trim(), {}));
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const hs = headingStyle(level);
        out += paragraph(inlineRuns(el, hs.base), { align: blockAlign(el), spacingBefore: hs.before, spacingAfter: hs.after });
      } else if (tag === 'p') {
        const align = blockAlign(el);
        const firstLine = align === 'center' || align === 'right' ? undefined : 480;
        out += paragraph(inlineRuns(el, {}), { align, firstLine });
      } else if (tag === 'ul' || tag === 'ol') {
        let index = 1;
        for (const li of Array.from(el.children)) {
          if (li.tagName.toLowerCase() !== 'li') continue;
          const prefix = tag === 'ol' ? index + '. ' : '• ';
          out += paragraph(runXml(prefix, {}) + inlineRuns(li, {}), { indentLeft: 720 });
          index += 1;
        }
      } else if (tag === 'blockquote') {
        out += blockContainer(el, depth + 1).replace(/<w:p>/g, '<w:p><w:pPr><w:ind w:left="720"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="C9D6F7"/></w:pBdr></w:pPr><w:r><w:t xml:space="preserve"></w:t></w:r>');
      } else if (tag === 'table') {
        out += tableXml(el as HTMLTableElement);
        out += paragraph('');
      } else if (tag === 'hr') {
        out += paragraph('', { borderBottom: true });
      } else if (tag === 'img') {
        out += paragraph(imageRunXml(el), { align: 'center' });
      } else if (tag === 'pre') {
        const lines = (el.textContent || '').split('\n');
        for (const line of lines) out += paragraph(runXml(line, { font: 'Courier New', sizeHalf: 20 }));
      } else if (['div', 'section', 'article', 'main', 'header', 'footer', 'figure', 'figcaption', 'body'].includes(tag)) {
        const hasBlocks = el.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,div,section,article,pre,hr,img');
        if (hasBlocks) out += blockContainer(el, depth + 1) + (tag === 'div' && el.textContent?.trim() ? '' : '');
        else if (el.textContent?.trim() || el.querySelector('img')) out += paragraph(inlineRuns(el, {}), { align: blockAlign(el) });
      } else {
        out += paragraph(inlineRuns(el, {}));
      }
    }
    return out;
  };

  let bodyXml = blockContainer(body);
  if (!bodyXml.trim()) bodyXml = paragraph('');
  const widthTwips = Math.round((options.widthPx || 794) * 15);
  const heightTwips = Math.round((options.heightPx || 1123) * 15);
  const pageW = options.landscape ? Math.max(widthTwips, heightTwips) : Math.min(widthTwips, heightTwips) || 11906;
  const pageH = options.landscape ? Math.min(widthTwips, heightTwips) : Math.max(widthTwips, heightTwips) || 16838;
  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
    + '<w:body>' + bodyXml
    + '<w:sectPr><w:pgSz w:w="' + pageW + '" w:h="' + pageH + '"/>'
    + '<w:pgMar w:top="1440" w:right="1304" w:bottom="1440" w:left="1304" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>'
    + '</w:body></w:document>';

  const documentRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + rels.join('') + links.join('')
    + '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '</Relationships>';

  const files: ZipFile[] = [
    { name: '[Content_Types].xml', data: bytesOf(DOCX_CONTENT_TYPES) },
    { name: '_rels/.rels', data: bytesOf(DOCX_RELS) },
    { name: 'word/document.xml', data: bytesOf(documentXml) },
    { name: 'word/styles.xml', data: bytesOf(DOCX_STYLES) },
    { name: 'word/_rels/document.xml.rels', data: bytesOf(documentRels) },
    ...media,
  ];
  return buildZip(files);
}

export function buildXlsxFromSheets(sheets: Array<{ name: string; cells: Record<string, string> }>): Uint8Array {
  const safeSheets = (sheets.length ? sheets : [{ name: 'Sheet1', cells: {} }]).slice(0, 100);
  const usedNames = new Set<string>();
  const names = safeSheets.map((sheet, index) => {
    let base = (sheet.name || ('Sheet' + (index + 1))).replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || ('Sheet' + (index + 1));
    let name = base;
    let suffix = 2;
    while (usedNames.has(name.toLowerCase())) { name = base.slice(0, 31 - String(suffix).length - 1) + ' ' + suffix; suffix += 1; }
    usedNames.add(name.toLowerCase());
    return name;
  });

  const sheetXmls = safeSheets.map((sheet) => {
    const cells = sheet.cells || {};
    const refs = Object.keys(cells).filter((key) => /^[A-Z]+\d+$/.test(key) && cells[key] !== '' && cells[key] !== undefined && cells[key] !== null);
    let maxRow = 0;
    let maxCol = 0;
    const rows = new Map<number, Array<{ col: number; ref: string; value: string }>>();
    for (const ref of refs) {
      const match = /^([A-Z]+)(\d+)$/.exec(ref);
      if (!match) continue;
      const col = match[1].split('').reduce((sum, ch) => sum * 26 + ch.charCodeAt(0) - 64, 0);
      const row = Number(match[2]);
      if (row < 1 || row > 1048576 || col < 1 || col > 16384) continue;
      maxRow = Math.max(maxRow, row);
      maxCol = Math.max(maxCol, col);
      const list = rows.get(row) || [];
      list.push({ col, ref, value: String(cells[ref]) });
      rows.set(row, list);
    }
    const rowXmls: string[] = [];
    for (const row of Array.from(rows.keys()).sort((a, b) => a - b)) {
      const list = rows.get(row)!.sort((a, b) => a.col - b.col);
      const cellXmls = list.map((cell) => {
        const raw = cell.value;
        const numeric = /^-?\d+(?:\.\d+)?$/.test(raw) && raw.length < 16 && Number.isFinite(Number(raw)) && !/^-?0\d/.test(raw);
        if (numeric) return '<c r="' + cell.ref + '"><v>' + raw + '</v></c>';
        return '<c r="' + cell.ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(raw) + '</t></is></c>';
      }).join('');
      rowXmls.push('<row r="' + row + '">' + cellXmls + '</row>');
    }
    const dimension = maxRow > 0 ? 'A1:' + columnName(maxCol - 1) + maxRow : 'A1';
    const cols = maxCol > 0 ? '<cols>' + Array.from({ length: Math.min(maxCol, 60) }, (_, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="14" customWidth="1"/>').join('') + '</cols>' : '';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<dimension ref="' + dimension + '"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>'
      + cols + '<sheetData>' + rowXmls.join('') + '</sheetData></worksheet>';
  });

  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + '<bookViews><workbookView activeTab="0"/></bookViews><sheets>'
    + names.map((name, index) => '<sheet name="' + xmlEscape(name) + '" sheetId="' + (index + 1) + '" r:id="rId' + (index + 1) + '"/>').join('')
    + '</sheets></workbook>';

  const workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + names.map((_, index) => '<Relationship Id="rId' + (index + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (index + 1) + '.xml"/>').join('')
    + '<Relationship Id="rId' + (names.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    + '</Relationships>';

  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + names.map((_, index) => '<Override PartName="/xl/worksheets/sheet' + (index + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')
    + '</Types>';

  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="1"><font><sz val="11"/><name val="宋体"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    + '</styleSheet>';

  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
    + '</Relationships>';

  const files: ZipFile[] = [
    { name: '[Content_Types].xml', data: bytesOf(contentTypes) },
    { name: '_rels/.rels', data: bytesOf(rootRels) },
    { name: 'xl/workbook.xml', data: bytesOf(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: bytesOf(workbookRels) },
    { name: 'xl/styles.xml', data: bytesOf(styles) },
    ...sheetXmls.map((xml, index) => ({ name: 'xl/worksheets/sheet' + (index + 1) + '.xml', data: bytesOf(xml) })),
  ];
  return buildZip(files);
}

export function buildXlsxFromSheetData(data: SheetData): Uint8Array {
  return buildXlsxFromSheets(data.sheets.map((sheet) => ({ name: sheet.name, cells: sheet.cells })));
}

function themeXml(): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office Theme">'
    + '<a:themeElements><a:clrScheme name="Office">'
    + '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>'
    + '<a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2>'
    + '<a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4>'
    + '<a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6>'
    + '<a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>'
    + '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="Office"><a:fillStyleLst>'
    + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>'
    + '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>'
    + '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>'
    + '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>'
    + '</a:fmtScheme></a:themeElements></a:theme>';
}

function pptGroupProps(): string {
  return '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
    + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
}

function pptTextShape(id: number, name: string, x: number, y: number, cx: number, cy: number, paragraphs: string[], opts: { size: number; bold?: boolean; color?: string; align?: string; anchor?: string }): string {
  const body = paragraphs.length ? paragraphs.map((line) => '<a:p><a:pPr algn="' + (opts.align || 'l') + '"/><a:r><a:rPr lang="zh-CN" sz="' + opts.size + '"' + (opts.bold ? ' b="1"' : '') + ' dirty="0"><a:solidFill><a:srgbClr val="' + (opts.color || '1D2129') + '"/></a:solidFill></a:rPr><a:t>' + xmlEscape(line) + '</a:t></a:r></a:p>').join('') : '<a:p><a:endParaRPr lang="zh-CN" sz="' + opts.size + '"/></a:p>';
  return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="' + xmlEscape(name) + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
    + '<p:spPr><a:xfrm><a:off x="' + x + '" y="' + y + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
    + '<p:txBody><a:bodyPr wrap="square" anchor="' + (opts.anchor || 't') + '"/><a:lstStyle/>' + body + '</p:txBody></p:sp>';
}

export function buildPptxFromSlides(data: SlideData, _title = ''): Uint8Array {
  const slides = data.slides.length ? data.slides : [{ id: 's1', title: '', body: '', dark: false, notes: '' }];
  const slideFiles: ZipFile[] = [];
  const slideRels: ZipFile[] = [];
  const media: ZipFile[] = [];
  const mediaBySrc = new Map<string, string>();
  const contentOverrides: string[] = [];
  let mediaSeq = 0;

  slides.forEach((slide, index) => {
    const rels: string[] = ['<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'];
    let shapeId = 2;
    const shapes: string[] = [];
    const dark = Boolean(slide.dark);
    const bg = dark
      ? '<p:bg><p:bgPr><a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="1D2A52"/></a:gs><a:gs pos="100000"><a:srgbClr val="2B6CF6"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>'
      : '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>';
    const titleLines = (slide.title || '').split('\n');
    shapes.push(pptTextShape(shapeId, 'Title ' + (index + 1), 838200, 762000, 10515600, 1600200, titleLines, { size: 4000, bold: true, color: dark ? 'FFFFFF' : '17233F', align: 'l', anchor: 'ctr' }));
    shapeId += 1;
    const bodyLines = slide.body ? slide.body.split('\n') : [];
    if (bodyLines.length) {
      shapes.push(pptTextShape(shapeId, 'Content ' + (index + 1), 838200, 2560320, 10515600, 2926080, bodyLines, { size: 2200, color: dark ? 'EAF0FF' : '3D4757', align: 'l', anchor: 't' }));
      shapeId += 1;
    }
    if (slide.image) {
      const imgData = dataUrlBytes(slide.image);
      if (imgData) {
        let target = mediaBySrc.get(slide.image);
        if (!target) {
          mediaSeq += 1;
          const fileName = 'image' + mediaSeq + '.' + imgData.ext;
          media.push({ name: 'ppt/media/' + fileName, data: imgData.bytes });
          mediaBySrc.set(slide.image, fileName);
          target = fileName;
        }
        const relId = 'rId' + (rels.length + 1);
        rels.push('<Relationship Id="' + relId + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/' + target + '"/>');
        shapes.push('<p:pic><p:nvPicPr><p:cNvPr id="' + shapeId + '" name="Picture ' + shapeId + '"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>'
          + '<p:blipFill><a:blip r:embed="' + relId + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
          + '<p:spPr><a:xfrm><a:off x="3657600" y="3749040"/><a:ext cx="4572000" cy="2560320"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>');
        shapeId += 1;
      }
    }
    const slideXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
      + '<p:cSld>' + bg + '<p:spTree>' + pptGroupProps() + shapes.join('') + '</p:spTree></p:cSld>'
      + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>';
    const relsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join('') + '</Relationships>';
    slideFiles.push({ name: 'ppt/slides/slide' + (index + 1) + '.xml', data: bytesOf(slideXml) });
    slideRels.push({ name: 'ppt/slides/_rels/slide' + (index + 1) + '.xml.rels', data: bytesOf(relsXml) });
    contentOverrides.push('<Override PartName="/ppt/slides/slide' + (index + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>');
  });

  const presentation = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">'
    + '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
    + '<p:sldIdLst>' + slides.map((_, index) => '<p:sldId id="' + (256 + index) + '" r:id="rId' + (index + 2) + '"/>').join('') + '</p:sldIdLst>'
    + '<p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
  const presentationRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>'
    + slides.map((_, index) => '<Relationship Id="rId' + (index + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' + (index + 1) + '.xml"/>').join('')
    + '<Relationship Id="rId' + (slides.length + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>'
    + '<Relationship Id="rId' + (slides.length + 3) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>'
    + '<Relationship Id="rId' + (slides.length + 4) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>'
    + '</Relationships>';

  const master = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
    + '<p:cSld><p:spTree>' + pptGroupProps() + '</p:spTree></p:cSld>'
    + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
    + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>'
    + '<p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle>'
    + '<p:bodyStyle><a:lvl1pPr><a:defRPr sz="2000"/></a:lvl1pPr></p:bodyStyle>'
    + '<p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';
  const masterRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>'
    + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>'
    + '</Relationships>';
  const layout = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">'
    + '<p:cSld name="Blank"><p:spTree>' + pptGroupProps() + '</p:spTree></p:cSld>'
    + '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
  const layoutRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>'
    + '</Relationships>';
  const presProps = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>';
  const viewProps = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:cSldViewPr></p:slideViewPr></p:viewPr>';

  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/>'
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + '<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>'
    + '<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>'
    + contentOverrides.join('') + '</Types>';

  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
    + '</Relationships>';

  return buildZip([
    { name: '[Content_Types].xml', data: bytesOf(contentTypes) },
    { name: '_rels/.rels', data: bytesOf(rootRels) },
    { name: 'ppt/presentation.xml', data: bytesOf(presentation) },
    { name: 'ppt/_rels/presentation.xml.rels', data: bytesOf(presentationRels) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: bytesOf(master) },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: bytesOf(masterRels) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: bytesOf(layout) },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: bytesOf(layoutRels) },
    { name: 'ppt/theme/theme1.xml', data: bytesOf(themeXml()) },
    { name: 'ppt/presProps.xml', data: bytesOf(presProps) },
    { name: 'ppt/viewProps.xml', data: bytesOf(viewProps) },
    ...slideFiles,
    ...slideRels,
    ...media,
  ]);
}

function inlineMarkdown(node: Node): string {
  let out = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) { out += (child.nodeValue || '').replace(/\u00a0/g, ' '); continue; }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') { out += '  \n'; continue; }
    if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
    if (tag === 'img') { out += '![' + (el.getAttribute('alt') || '图片') + '](' + (el.getAttribute('src') || '') + ')'; continue; }
    const inner = inlineMarkdown(el);
    if (!inner) continue;
    if (tag === 'strong' || tag === 'b') out += '**' + inner + '**';
    else if (tag === 'em' || tag === 'i') out += '*' + inner + '*';
    else if (tag === 'code') out += '`' + inner + '`';
    else if (tag === 's' || tag === 'strike' || tag === 'del') out += '~~' + inner + '~~';
    else if (tag === 'a') {
      const href = el.getAttribute('href') || '';
      out += href ? '[' + inner + '](' + href + ')' : inner;
    } else out += inner;
  }
  return out;
}

export function htmlToMarkdown(html: string): string {
  const body = decodeHtml(html);
  const blocks: string[] = [];
  for (const child of Array.from(body.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = (child.nodeValue || '').trim();
      if (text) blocks.push(text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const el = child as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style') continue;
    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      blocks.push('#'.repeat(level) + ' ' + inlineMarkdown(el).trim());
    } else if (tag === 'p') {
      const text = inlineMarkdown(el).trim();
      if (text) blocks.push(text);
    } else if (tag === 'ul' || tag === 'ol') {
      const lines: string[] = [];
      let index = 1;
      for (const li of Array.from(el.children)) {
        if (li.tagName.toLowerCase() !== 'li') continue;
        lines.push((tag === 'ol' ? index + '. ' : '- ') + inlineMarkdown(li).trim());
        index += 1;
      }
      if (lines.length) blocks.push(lines.join('\n'));
    } else if (tag === 'blockquote') {
      const inner = htmlToMarkdown(el.innerHTML).split('\n').map((line) => '> ' + line).join('\n');
      if (inner.trim()) blocks.push(inner);
    } else if (tag === 'hr') {
      blocks.push('---');
    } else if (tag === 'pre') {
      blocks.push('```\n' + (el.textContent || '').trimEnd() + '\n```');
    } else if (tag === 'table') {
      const rows = Array.from((el as HTMLTableElement).rows).slice(0, 200);
      const lines: string[] = [];
      rows.forEach((tr, rowIndex) => {
        const cells = Array.from(tr.cells).map((cell) => inlineMarkdown(cell).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim());
        lines.push('| ' + cells.join(' | ') + ' |');
        if (rowIndex === 0) lines.push('| ' + cells.map(() => '---').join(' | ') + ' |');
      });
      if (lines.length) blocks.push(lines.join('\n'));
    } else if (['div', 'section', 'article', 'main', 'header', 'footer'].includes(tag)) {
      const inner = htmlToMarkdown(el.innerHTML).trim();
      if (inner) blocks.push(inner);
    } else {
      const text = inlineMarkdown(el).trim();
      if (text) blocks.push(text);
    }
  }
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function htmlToPlainText(html: string): string {
  const body = decodeHtml(html);
  const lines: string[] = [];
  const pushInline = (node: Node) => {
    let text = '';
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) text += (child.nodeValue || '').replace(/\u00a0/g, ' ');
      else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        const tag = el.tagName.toLowerCase();
        if (tag === 'br') text += '\n';
        else if (tag === 'script' || tag === 'style') continue;
        else if (tag === 'img') text += el.getAttribute('alt') || '';
        else text += inlineText(el);
      }
    }
    return text;
  };
  const inlineText = (node: Node): string => {
    let text = '';
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) text += (child.nodeValue || '').replace(/\u00a0/g, ' ');
      else if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        const tag = el.tagName.toLowerCase();
        if (tag === 'br') text += '\n';
        else if (tag === 'script' || tag === 'style') continue;
        else if (tag === 'img') text += el.getAttribute('alt') || '';
        else text += inlineText(el);
      }
    }
    return text;
  };
  const walk = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = (child.nodeValue || '').trim();
        if (text) lines.push(text);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript') continue;
      if (/^h[1-6]$/.test(tag) || tag === 'p' || tag === 'blockquote' || tag === 'pre') {
        const text = pushInline(el).replace(/\n{3,}/g, '\n\n').trim();
        if (text) lines.push(text);
      } else if (tag === 'li') {
        const text = pushInline(el).trim();
        if (text) lines.push('• ' + text);
      } else if (tag === 'ul' || tag === 'ol' || tag === 'table' || tag === 'tbody' || tag === 'thead' || tag === 'tr') {
        if (tag === 'tr') {
          const cells = Array.from(el.children).map((cell) => pushInline(cell).replace(/\s+/g, ' ').trim());
          if (cells.some(Boolean)) lines.push(cells.join('\t'));
        } else walk(el);
      } else if (tag === 'hr') {
        lines.push('----------------');
      } else if (['div', 'section', 'article', 'main', 'header', 'footer'].includes(tag)) {
        const hasBlock = el.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,pre,hr,div');
        if (hasBlock) walk(el);
        else {
          const text = pushInline(el).trim();
          if (text) lines.push(text);
        }
      } else {
        const text = pushInline(el).trim();
        if (text) lines.push(text);
      }
    }
  };
  walk(body);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
