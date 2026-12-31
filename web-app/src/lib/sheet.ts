import type { SheetData, SheetTab } from '../cloud/content';
import { columnName } from '../cloud/content';

/* ───────── 单元格引用 ───────── */

export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!match) return null;
  const row = Number(match[2]);
  if (!Number.isFinite(row) || row < 1) return null;
  return { col: columnIndex(match[1]), row };
}

export function cellKey(col: number, row: number): string {
  return columnName(col) + row;
}

export function sheetBounds(cells: Record<string, string>): { maxRow: number; maxCol: number } {
  let maxRow = 0;
  let maxCol = 0;
  for (const key of Object.keys(cells)) {
    const parsed = parseCellRef(key);
    if (!parsed) continue;
    if (cells[key] === '') continue;
    maxRow = Math.max(maxRow, parsed.row);
    maxCol = Math.max(maxCol, parsed.col);
  }
  return { maxRow, maxCol };
}

/* ───────── 公式计算 ───────── */

class FormulaError extends Error {}

type EvalValue = number | string | boolean | EvalValue[];

interface Token {
  type: 'num' | 'str' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'colon';
  value: string;
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (ch === '"') {
      let value = '';
      i += 1;
      while (i < source.length) {
        if (source[i] === '"') {
          if (source[i + 1] === '"') { value += '"'; i += 2; continue; }
          i += 1;
          break;
        }
        value += source[i];
        i += 1;
      }
      tokens.push({ type: 'str', value });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let value = '';
      while (i < source.length && /[0-9.]/.test(source[i])) { value += source[i]; i += 1; }
      tokens.push({ type: 'num', value });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let value = '';
      while (i < source.length && /[A-Za-z0-9_$]/.test(source[i])) { value += source[i]; i += 1; }
      tokens.push({ type: 'ident', value });
      continue;
    }
    if (ch === '(') { tokens.push({ type: 'lparen', value: ch }); i += 1; continue; }
    if (ch === ')') { tokens.push({ type: 'rparen', value: ch }); i += 1; continue; }
    if (ch === ',') { tokens.push({ type: 'comma', value: ch }); i += 1; continue; }
    if (ch === ':') { tokens.push({ type: 'colon', value: ch }); i += 1; continue; }
    const two = source.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    throw new FormulaError('#NAME?');
  }
  return tokens;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '#NUM!';
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(12)));
}

function toNumber(value: EvalValue): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new FormulaError('#NUM!');
    return value;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') {
    if (value.startsWith('#')) throw new FormulaError(value);
    const trimmed = value.trim();
    if (trimmed === '') return 0;
    const num = Number(trimmed);
    if (!Number.isNaN(num)) return num;
    throw new FormulaError('#VALUE!');
  }
  throw new FormulaError('#VALUE!');
}

function toBool(value: EvalValue): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value !== '' && value !== '0' && value.toLowerCase() !== 'false';
  return false;
}

function flatten(args: EvalValue[]): EvalValue[] {
  const out: EvalValue[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) out.push(...flatten(arg));
    else out.push(arg);
  }
  return out;
}

function numericList(args: EvalValue[]): number[] {
  const values: number[] = [];
  for (const item of flatten(args)) {
    if (typeof item === 'number') {
      values.push(item);
    } else if (typeof item === 'string') {
      if (item.startsWith('#')) throw new FormulaError(item);
      if (item.trim() === '') continue;
      const num = Number(item);
      if (!Number.isNaN(num)) values.push(num);
    }
  }
  return values;
}

export function evaluateSheet(sheet: Pick<SheetTab, 'cells'>): { values: Record<string, string>; errors: Record<string, string> } {
  const raw = sheet.cells || {};
  const cache = new Map<string, string>();
  const visiting = new Set<string>();

  const lookup = (col: number, row: number): string => {
    const key = cellKey(col, row);
    return cellValue(key);
  };

  const cellValue = (key: string): string => {
    const upper = key.toUpperCase();
    if (cache.has(upper)) return cache.get(upper)!;
    if (visiting.has(upper)) throw new FormulaError('#CIRC!');
    const source = raw[upper] ?? raw[key] ?? '';
    if (!source || !source.startsWith('=')) {
      cache.set(upper, source);
      return source;
    }
    visiting.add(upper);
    try {
      const value = evaluateFormula(source.slice(1), lookup);
      const text = typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : typeof value === 'number' ? formatNumber(value) : String(value);
      cache.set(upper, text);
      return text;
    } catch (error) {
      const text = error instanceof FormulaError ? error.message : '#ERROR!';
      cache.set(upper, text);
      return text;
    } finally {
      visiting.delete(upper);
    }
  };

  const values: Record<string, string> = {};
  const errors: Record<string, string> = {};
  for (const key of Object.keys(raw)) {
    let text: string;
    try {
      text = cellValue(key);
    } catch (error) {
      text = error instanceof FormulaError ? error.message : '#ERROR!';
    }
    values[key] = raw[key] && raw[key].startsWith('=') ? text : raw[key];
    if (text.startsWith('#')) errors[key] = text;
  }
  return { values, errors };
}

function evaluateFormula(expression: string, lookup: (col: number, row: number) => string): EvalValue {
  const tokens = tokenize(expression);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const expect = (type: Token['type']) => {
    const token = next();
    if (!token || token.type !== type) throw new FormulaError('#ERROR!');
    return token;
  };

  const parsePrimary = (): EvalValue => {
    const token = next();
    if (!token) throw new FormulaError('#ERROR!');
    if (token.type === 'num') {
      const num = Number(token.value);
      if (Number.isNaN(num)) throw new FormulaError('#VALUE!');
      return num;
    }
    if (token.type === 'str') return token.value;
    if (token.type === 'lparen') {
      const value = parseComparison();
      expect('rparen');
      return value;
    }
    if (token.type === 'ident') {
      const upper = token.value.toUpperCase();
      if (peek()?.type === 'lparen') {
        next();
        const args: EvalValue[] = [];
        if (peek()?.type !== 'rparen') {
          while (true) {
            args.push(parseComparison());
            if (peek()?.type === 'comma') { next(); continue; }
            break;
          }
        }
        expect('rparen');
        return callFunction(upper, args);
      }
      if (upper === 'TRUE') return true;
      if (upper === 'FALSE') return false;
      const first = parseCellRef(token.value);
      if (first) {
        if (peek()?.type === 'colon') {
          next();
          const endToken = expect('ident');
          const second = parseCellRef(endToken.value);
          if (!second) throw new FormulaError('#REF!');
          const startCol = Math.min(first.col, second.col);
          const endCol = Math.max(first.col, second.col);
          const startRow = Math.min(first.row, second.row);
          const endRow = Math.max(first.row, second.row);
          if ((endCol - startCol + 1) * (endRow - startRow + 1) > 5000) throw new FormulaError('#VALUE!');
          const range: EvalValue[] = [];
          for (let r = startRow; r <= endRow; r += 1) {
            for (let c = startCol; c <= endCol; c += 1) {
              const text = lookup(c, r);
              if (text.startsWith('#')) throw new FormulaError(text);
              const num = Number(text);
              range.push(text.trim() !== '' && !Number.isNaN(num) ? num : text);
            }
          }
          return range;
        }
        const text = lookup(first.col, first.row);
        if (text.startsWith('#')) return text;
        if (text.trim() === '') return 0;
        const num = Number(text);
        return !Number.isNaN(num) ? num : text;
      }
      throw new FormulaError('#NAME?');
    }
    if (token.type === 'op' && (token.value === '-' || token.value === '+')) {
      const value = toNumber(parseUnary());
      return token.value === '-' ? -value : value;
    }
    throw new FormulaError('#ERROR!');
  };

  const parseUnary = (): EvalValue => {
    const token = peek();
    if (token && token.type === 'op' && (token.value === '-' || token.value === '+')) {
      next();
      const value = toNumber(parseUnary());
      return token.value === '-' ? -value : value;
    }
    let value = parsePrimary();
    if (peek()?.type === 'op' && peek()?.value === '%') {
      next();
      value = toNumber(value) / 100;
    }
    return value;
  };

  const parsePower = (): EvalValue => {
    let value = parseUnary();
    while (peek()?.type === 'op' && peek()?.value === '^') {
      next();
      value = Math.pow(toNumber(value), toNumber(parseUnary()));
    }
    return value;
  };

  const parseMultiplicative = (): EvalValue => {
    let value = parsePower();
    while (peek()?.type === 'op' && (peek()?.value === '*' || peek()?.value === '/')) {
      const op = next().value;
      const right = parsePower();
      if (op === '*') value = toNumber(value) * toNumber(right);
      else {
        const divisor = toNumber(right);
        if (divisor === 0) throw new FormulaError('#DIV/0!');
        value = toNumber(value) / divisor;
      }
    }
    return value;
  };

  const parseAdditive = (): EvalValue => {
    let value = parseMultiplicative();
    while (peek()?.type === 'op' && (peek()?.value === '+' || peek()?.value === '-')) {
      const op = next().value;
      const right = parseMultiplicative();
      value = op === '+' ? toNumber(value) + toNumber(right) : toNumber(value) - toNumber(right);
    }
    return value;
  };

  const parseConcat = (): EvalValue => {
    let value = parseAdditive();
    while (peek()?.type === 'op' && peek()?.value === '&') {
      next();
      const right = parseAdditive();
      const leftText = typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : typeof value === 'number' ? formatNumber(value) : String(value);
      const rightText = typeof right === 'boolean' ? (right ? 'TRUE' : 'FALSE') : typeof right === 'number' ? formatNumber(right) : String(right);
      value = leftText + rightText;
    }
    return value;
  };

  const compareValues = (left: EvalValue, right: EvalValue): number => {
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    if (typeof left === 'boolean' || typeof right === 'boolean') return Number(toBool(left)) - Number(toBool(right));
    const a = typeof left === 'string' ? left : typeof left === 'number' ? formatNumber(left) : '';
    const b = typeof right === 'string' ? right : typeof right === 'number' ? formatNumber(right) : '';
    const an = Number(a);
    const bn = Number(b);
    if (a.trim() !== '' && b.trim() !== '' && !Number.isNaN(an) && !Number.isNaN(bn)) return an - bn;
    return a.localeCompare(b, 'zh-CN');
  };

  const parseComparison = (): EvalValue => {
    let value = parseConcat();
    while (peek()?.type === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek()?.value ?? '')) {
      const op = next().value;
      const right = parseConcat();
      const cmp = compareValues(value, right);
      if (op === '=') value = cmp === 0;
      else if (op === '<>') value = cmp !== 0;
      else if (op === '<') value = cmp < 0;
      else if (op === '>') value = cmp > 0;
      else if (op === '<=') value = cmp <= 0;
      else value = cmp >= 0;
    }
    return value;
  };

  const callFunction = (name: string, args: EvalValue[]): EvalValue => {
    switch (name) {
      case 'SUM': {
        return numericList(args).reduce((sum, item) => sum + item, 0);
      }
      case 'AVERAGE': {
        const nums = numericList(args);
        if (nums.length === 0) throw new FormulaError('#DIV/0!');
        return nums.reduce((sum, item) => sum + item, 0) / nums.length;
      }
      case 'COUNT': return numericList(args).length;
      case 'COUNTA': return flatten(args).filter((item) => item !== '' && item !== null && item !== undefined).length;
      case 'MAX': {
        const nums = numericList(args);
        return nums.length ? Math.max(...nums) : 0;
      }
      case 'MIN': {
        const nums = numericList(args);
        return nums.length ? Math.min(...nums) : 0;
      }
      case 'ROUND': {
        const value = toNumber(args[0] ?? 0);
        const digits = Math.trunc(toNumber(args[1] ?? 0));
        const factor = Math.pow(10, digits);
        return Math.round(value * factor) / factor;
      }
      case 'ABS': return Math.abs(toNumber(args[0] ?? 0));
      case 'SQRT': {
        const value = toNumber(args[0] ?? 0);
        if (value < 0) throw new FormulaError('#NUM!');
        return Math.sqrt(value);
      }
      case 'IF': {
        const cond = toBool(args[0] ?? false);
        return cond ? (args[1] ?? true) : (args[2] ?? false);
      }
      case 'AND': return flatten(args).every(toBool);
      case 'OR': return flatten(args).some(toBool);
      case 'NOT': return !toBool(args[0] ?? false);
      case 'LEN': return String(args[0] ?? '').length;
      case 'UPPER': return String(args[0] ?? '').toUpperCase();
      case 'LOWER': return String(args[0] ?? '').toLowerCase();
      case 'CONCAT': return flatten(args).map((item) => typeof item === 'number' ? formatNumber(item) : String(item)).join('');
      case 'PI': return Math.PI;
      default: throw new FormulaError('#NAME?');
    }
  };

  const result = parseComparison();
  if (pos < tokens.length) throw new FormulaError('#ERROR!');
  if (Array.isArray(result)) throw new FormulaError('#VALUE!');
  return result;
}

/* ───────── 行列增删（同时平移公式引用） ───────── */

function mapFormulaRefs(source: string, mapper: (ref: { col: number; row: number; colAbs: boolean; rowAbs: boolean }) => string): string {
  if (!source.startsWith('=')) return source;
  const segments = source.split('"');
  return segments.map((segment, index) => {
    if (index % 2 === 1) return segment;
    return segment.replace(/(?<![A-Za-z0-9_])(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g, (_whole, colAbs: string, letters: string, rowAbs: string, rowText: string) => {
      const col = columnIndex(letters);
      const row = Number(rowText);
      const mapped = mapper({ col, row, colAbs: colAbs === '$', rowAbs: rowAbs === '$' });
      return mapped;
    });
  }).join('"');
}

function shiftCells(cells: Record<string, string>, refMapper: (col: number, row: number) => { col: number; row: number } | null, formulaMapper: (col: number, row: number) => { col: number; row: number }): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(cells)) {
    const parsed = parseCellRef(key);
    if (!parsed) { next[key] = value; continue; }
    const mapped = refMapper(parsed.col, parsed.row);
    if (!mapped) continue;
    const newKey = cellKey(mapped.col, mapped.row);
    next[newKey] = value.startsWith('=') ? mapFormulaRefs(value, (ref) => {
      const moved = formulaMapper ? formulaMapper(ref.col, ref.row) : { col: ref.col, row: ref.row };
      return (ref.colAbs ? '$' : '') + columnName(moved.col) + (ref.rowAbs ? '$' : '') + moved.row;
    }) : value;
  }
  return next;
}

export function insertRow(cells: Record<string, string>, atRow: number): Record<string, string> {
  return shiftCells(cells, (col, row) => ({ col, row: row >= atRow ? row + 1 : row }), (col, row) => ({ col, row: row >= atRow ? row + 1 : row }));
}

export function deleteRow(cells: Record<string, string>, atRow: number): Record<string, string> {
  return shiftCells(cells, (col, row) => (row === atRow ? null : { col, row: row > atRow ? row - 1 : row }), (col, row) => ({ col, row: row > atRow ? row - 1 : row }));
}

export function insertColumn(cells: Record<string, string>, atCol: number): Record<string, string> {
  return shiftCells(cells, (col, row) => ({ col: col >= atCol ? col + 1 : col, row }), (col, row) => ({ col: col >= atCol ? col + 1 : col, row }));
}

export function deleteColumn(cells: Record<string, string>, atCol: number): Record<string, string> {
  return shiftCells(cells, (col, row) => (col === atCol ? null : { col: col > atCol ? col - 1 : col, row }), (col, row) => ({ col: col > atCol ? col - 1 : col, row }));
}

export function sortSheetRows(cells: Record<string, string>, sortCol: number, direction: 'asc' | 'desc', maxRow: number, maxCol: number): Record<string, string> {
  const rows: Array<{ row: number; values: string[] }> = [];
  for (let r = 1; r <= maxRow; r += 1) {
    const values: string[] = [];
    let hasData = false;
    for (let c = 0; c <= maxCol; c += 1) {
      const value = cells[cellKey(c, r)] ?? '';
      if (value !== '') hasData = true;
      values.push(value);
    }
    if (hasData) rows.push({ row: r, values });
  }
  const sorted = [...rows].sort((a, b) => {
    const av = a.values[sortCol] ?? '';
    const bv = b.values[sortCol] ?? '';
    const an = Number(av);
    const bn = Number(bv);
    let cmp: number;
    if (av.trim() !== '' && bv.trim() !== '' && !Number.isNaN(an) && !Number.isNaN(bn)) cmp = an - bn;
    else if (av.trim() === '' && bv.trim() !== '') cmp = 1;
    else if (av.trim() !== '' && bv.trim() === '') cmp = -1;
    else cmp = av.localeCompare(bv, 'zh-CN');
    return direction === 'asc' ? cmp : -cmp;
  });
  if (sorted.every((item, index) => item.row === rows[index].row)) return { ...cells };
  const next: Record<string, string> = {};
  for (const key of Object.keys(cells)) {
    const parsed = parseCellRef(key);
    if (!parsed || parsed.row > maxRow) next[key] = cells[key];
  }
  for (let r = 1; r <= maxRow; r += 1) {
    const item = sorted[r - 1];
    if (!item) continue;
    item.values.forEach((value, c) => {
      if (value !== '') next[cellKey(c, r)] = value;
    });
  }
  return next;
}

export function evaluateWorkbook(data: SheetData): SheetData {
  return {
    ...data,
    sheets: data.sheets.map((sheet) => ({
      ...sheet,
      cells: evaluateSheet(sheet).values,
    })),
  };
}
