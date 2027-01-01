import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell, RibbonGroup, ToolButton } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { FindPanel } from '../../components/FindPanel';
import { CommentsPanel, countOpenComments } from '../../components/CommentsPanel';
import { ExportToast, type ExportNotice } from '../../components/ExportToast';
import { Icon } from '../../components/Icon';
import { useCloudDoc } from '../../cloud/useCloudDoc';
import { useCloud } from '../../cloud/CloudContext';
import { columnName, convertBytes, exportFilename, sheetToCsv } from '../../cloud/content';
import { buildXlsxFromSheetData } from '../../cloud/exporters';
import type { SheetData, SheetTab } from '../../cloud/content';
import { deleteColumn, deleteRow, evaluateSheet, evaluateWorkbook, insertColumn, insertRow, sortSheetRows } from '../../lib/sheet';
import { utf8Bytes } from '../../lib/crypto';
import { downloadBytes } from '../../lib/format';
import { errorMessage } from '../../services/api';

const TABS = ['开始', '插入', '公式', '数据', '视图'];
const EXPORTS: Array<{ value: string; label: string }> = [
  { value: 'xlsx', label: '导出 Excel (.xlsx)' },
  { value: 'pdf', label: '导出 PDF (.pdf)' },
  { value: 'csv', label: '导出 CSV (.csv)' },
];
const DEFAULT_ROWS = 25;
const DEFAULT_COLS = 12;

function countOccurrences(text: string, query: string): number {
  if (!query) return 0;
  const haystack = text.toLowerCase();
  const needle = query.toLowerCase();
  let count = 0;
  let index = 0;
  while (true) {
    const found = haystack.indexOf(needle, index);
    if (found < 0) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
}

function replaceOccurrences(text: string, query: string, replacement: string): string {
  if (!query) return text;
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  let out = '';
  let index = 0;
  while (true) {
    const found = lower.indexOf(needle, index);
    if (found < 0) { out += text.slice(index); break; }
    out += text.slice(index, found) + replacement;
    index = found + needle.length;
  }
  return out;
}

export function SheetPage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, setContent, saveState, saveError, conflict, saveText, saveNow, reload } = useCloudDoc<SheetData>('sheet', id);
  const [selected, setSelected] = useState({ r: 1, c: 0 });
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('开始');
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<ExportNotice | null>(null);
  const [toast, setToast] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [findValue, setFindValue] = useState('');
  const [replacement, setReplacement] = useState('');
  const [freezeFirst, setFreezeFirst] = useState(false);
  const [freezeFirstCol, setFreezeFirstCol] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const contentRef = useRef<SheetData | null>(content);
  contentRef.current = content;
  const undoRef = useRef<SheetData[]>([]);
  const redoRef = useRef<SheetData[]>([]);
  const [, setHistoryTick] = useState(0);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  useEffect(() => {
    if (phase === 'loading') {
      undoRef.current = [];
      redoRef.current = [];
      setEditingKey(null);
    }
  }, [phase, doc?.id]);

  const sheetIndex = content ? Math.max(0, Math.min(content.sheets.length - 1, content.activeSheet)) : 0;
  const sheet = content?.sheets[sheetIndex];
  const cells = sheet?.cells ?? {};
  const rows = Math.max(1, Math.min(500, Math.floor(Number(content?.rows) || DEFAULT_ROWS)));
  const cols = Math.max(1, Math.min(100, Math.floor(Number(content?.cols) || DEFAULT_COLS)));
  const colNames = useMemo(() => Array.from({ length: cols }, (_, i) => columnName(i)), [cols]);
  const rowNumbers = useMemo(() => Array.from({ length: rows }, (_, i) => i + 1), [rows]);
  const selR = Math.max(1, Math.min(rows, selected.r));
  const selC = Math.max(0, Math.min(cols - 1, selected.c));
  const ref = colNames[selC] + selR;

  const computed = useMemo(() => evaluateSheet(sheet ?? { cells: {} }), [sheet]);

  const stats = useMemo(() => {
    let sum = 0;
    let count = 0;
    Object.values(computed.values).forEach((v) => {
      const text = String(v ?? '').trim();
      if (text !== '' && !text.startsWith('#') && !Number.isNaN(Number(text))) {
        sum += Number(text);
        count += 1;
      }
    });
    return { sum, count };
  }, [computed]);

  const findCount = useMemo(() => {
    if (!findValue) return 0;
    let count = 0;
    Object.values(cells).forEach((value) => { count += countOccurrences(String(value ?? ''), findValue); });
    return count;
  }, [cells, findValue]);

  const chartSeries = useMemo(() => {
    if (!chartOpen) return [];
    const series: Array<{ label: string; value: number }> = [];
    for (let r = 1; r <= rows && series.length < 24; r += 1) {
      for (let c = 0; c < cols && series.length < 24; c += 1) {
        const key = columnName(c) + r;
        const text = String(computed.values[key] ?? '').trim();
        if (text !== '' && !text.startsWith('#') && !Number.isNaN(Number(text))) {
          series.push({ label: key, value: Number(text) });
        }
      }
    }
    return series;
  }, [chartOpen, computed, rows, cols]);

  const apply = (producer: (prev: SheetData) => SheetData, record = true) => {
    const prev = contentRef.current;
    if (!prev) return;
    const next = producer(prev);
    if (next === prev) return;
    if (record) {
      undoRef.current.push(prev);
      if (undoRef.current.length > 60) undoRef.current.shift();
      redoRef.current = [];
    }
    contentRef.current = next;
    setContent(() => next);
    setHistoryTick((t) => t + 1);
  };

  const applyActiveSheet = (producer: (sheet: SheetTab, prev: SheetData) => SheetTab, extra?: (prev: SheetData) => Partial<SheetData>, record = true) => {
    apply((prev) => {
      const idx = Math.max(0, Math.min(prev.sheets.length - 1, prev.activeSheet));
      const current = prev.sheets[idx];
      const updated = producer(current, prev);
      const sheets = prev.sheets.map((item, i) => (i === idx ? updated : item));
      return { ...prev, sheets, ...(extra ? extra(prev) : {}) };
    }, record);
  };

  const undo = () => {
    if (undoRef.current.length === 0) return;
    const prev = contentRef.current;
    const target = undoRef.current.pop() as SheetData;
    if (prev) redoRef.current.push(prev);
    contentRef.current = target;
    setContent(() => target);
    setHistoryTick((t) => t + 1);
    setEditingKey(null);
  };

  const redo = () => {
    if (redoRef.current.length === 0) return;
    const prev = contentRef.current;
    const target = redoRef.current.pop() as SheetData;
    if (prev) undoRef.current.push(prev);
    contentRef.current = target;
    setContent(() => target);
    setHistoryTick((t) => t + 1);
    setEditingKey(null);
  };

  const updateCell = (key: string, value: string) => {
    applyActiveSheet((tab) => ({ ...tab, cells: { ...tab.cells, [key]: value } }));
  };

  const switchSheet = (index: number) => {
    apply((prev) => ({ ...prev, activeSheet: index }), false);
    setEditingKey(null);
  };

  const addSheet = () => {
    apply((prev) => {
      const used = new Set(prev.sheets.map((s) => s.name));
      let n = prev.sheets.length + 1;
      let name = '工作表 ' + n;
      while (used.has(name)) { n += 1; name = '工作表 ' + n; }
      return { ...prev, sheets: [...prev.sheets, { name, cells: {} }], activeSheet: prev.sheets.length };
    });
    setEditingKey(null);
  };

  const renameSheet = () => {
    if (!sheet) return;
    const next = window.prompt('重命名工作表', sheet.name);
    if (!next || !next.trim()) return;
    const name = next.trim().slice(0, 31);
    applyActiveSheet((tab) => ({ ...tab, name }));
  };

  const deleteSheet = () => {
    if (!content || content.sheets.length <= 1) { showToast('至少需要保留一个工作表'); return; }
    if (!window.confirm('确定删除工作表「' + (sheet?.name ?? '') + '」吗？')) return;
    apply((prev) => {
      const sheets = prev.sheets.filter((_, i) => i !== Math.max(0, Math.min(prev.sheets.length - 1, prev.activeSheet)));
      const activeSheet = Math.max(0, Math.min(sheets.length - 1, prev.activeSheet));
      return { ...prev, sheets, activeSheet };
    });
    setEditingKey(null);
  };

  const insertRowAtSelection = () => {
    applyActiveSheet((tab) => ({ ...tab, cells: insertRow(tab.cells, selR) }), () => ({ rows: Math.min(500, rows + 1) }));
    setEditingKey(null);
    showToast('已在第 ' + selR + ' 行上方插入一行');
  };

  const deleteRowAtSelection = () => {
    if (rows <= 1) { showToast('至少需要保留一行'); return; }
    applyActiveSheet((tab) => ({ ...tab, cells: deleteRow(tab.cells, selR) }), () => ({ rows: Math.max(1, rows - 1) }));
    setEditingKey(null);
    showToast('已删除第 ' + selR + ' 行');
  };

  const insertColumnAtSelection = () => {
    applyActiveSheet((tab) => ({ ...tab, cells: insertColumn(tab.cells, selC) }), () => ({ cols: Math.min(100, cols + 1) }));
    setEditingKey(null);
    showToast('已在 ' + colNames[selC] + ' 列左侧插入一列');
  };

  const deleteColumnAtSelection = () => {
    if (cols <= 1) { showToast('至少需要保留一列'); return; }
    applyActiveSheet((tab) => ({ ...tab, cells: deleteColumn(tab.cells, selC) }), () => ({ cols: Math.max(1, cols - 1) }));
    setEditingKey(null);
    showToast('已删除 ' + colNames[selC] + ' 列');
  };

  const sortBySelectedColumn = (direction: 'asc' | 'desc') => {
    const headerRow = cells[colNames[selC] + '1'] ?? '';
    void headerRow;
    applyActiveSheet((tab) => ({ ...tab, cells: sortSheetRows(tab.cells, selC, direction, rows, cols) }));
    setEditingKey(null);
    showToast('已按 ' + colNames[selC] + ' 列' + (direction === 'asc' ? '升序' : '降序') + '排序');
  };

  const replaceAll = () => {
    if (!sheet || !findValue) return;
    let changed = 0;
    const nextCells: Record<string, string> = { ...sheet.cells };
    for (const [key, value] of Object.entries(sheet.cells)) {
      if (!value || !countOccurrences(value, findValue)) continue;
      nextCells[key] = replaceOccurrences(value, findValue, replacement);
      changed += countOccurrences(value, findValue);
    }
    if (changed === 0) { showToast('没有找到匹配内容'); return; }
    applyActiveSheet((tab) => ({ ...tab, cells: nextCells }));
    showToast('已替换 ' + changed + ' 处');
  };

  const copyCell = async () => {
    try {
      await navigator.clipboard.writeText(cells[ref] ?? '');
      showToast('已复制 ' + ref + ' 的内容');
    } catch {
      showToast('复制失败，请手动复制单元格内容');
    }
  };

  const pasteCell = async () => {
    try {
      const text = await navigator.clipboard.readText();
      updateCell(ref, text.replace(/\r?\n/g, ' '));
    } catch {
      showToast('浏览器未允许读取剪贴板，请直接粘贴到单元格');
    }
  };

  const handleShare = async () => {
    if (shareBusy) return;
    setShareBusy(true);
    try {
      const saved = await saveNow();
      if (!saved) { showToast('保存失败，请先处理保存问题后再分享'); return; }
      setShareOpen(true);
    } finally {
      setShareBusy(false);
    }
  };

  const handleExport = async (format: string) => {
    if (!doc || !content || exportBusy) return;
    setExportBusy(true);
    try {
      const evaluated = evaluateWorkbook(content);
      if (format === 'csv') {
        const csv = sheetToCsv(evaluated);
        const filename = exportFilename(doc.name, 'csv');
        const bytes = utf8Bytes('\uFEFF' + csv);
        const mime = 'text/csv;charset=utf-8';
        downloadBytes(bytes, filename, mime);
        setExportNotice({ filename, bytes, mime });
        showToast('已导出 ' + filename);
        return;
      }
      const xlsx = buildXlsxFromSheetData(evaluated);
      let bytes = xlsx;
      let outFormat = format;
      if (format === 'pdf') {
        const result = await convertBytes('xlsx', 'pdf', 'table', xlsx);
        bytes = result.bytes;
        outFormat = 'pdf';
      } else if (format !== 'xlsx') {
        throw new Error('不支持的导出格式');
      }
      const mime = outFormat === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const filename = exportFilename(doc.name, outFormat);
      downloadBytes(bytes, filename, mime);
      setExportNotice({ filename, bytes, mime });
      showToast('已导出 ' + filename);
    } catch (exportError) {
      showToast(errorMessage(exportError));
    } finally {
      setExportBusy(false);
    }
  };

  const commentCount = useMemo(() => countOpenComments(doc?.meta), [doc?.meta]);

  const insertFormula = (fn: string) => {
    updateCell(ref, '=' + fn + '()');
    showToast('已在 ' + ref + ' 插入 =' + fn + '()，双击单元格编辑参数');
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const toolbar = activeTab === '开始' ? (
    <>
      <RibbonGroup name="剪贴板">
        <ToolButton icon="copy" label="复制" onClick={() => void copyCell()} />
        <ToolButton icon="paste" label="粘贴" onClick={() => void pasteCell()} />
      </RibbonGroup>
      <RibbonGroup name="编辑">
        <ToolButton icon="close" title="清空单元格" label="清空" onClick={() => updateCell(ref, '')} />
        <ToolButton icon="undo" title="撤销" onClick={undo} />
        <ToolButton icon="redo" title="重做" onClick={redo} />
        <ToolButton icon="searchDoc" label="查找替换" onClick={() => setFindOpen(true)} />
      </RibbonGroup>
      <RibbonGroup name="单元格">
        <ToolButton icon="plus" label="插入行" onClick={insertRowAtSelection} />
        <ToolButton icon="plus" label="插入列" onClick={insertColumnAtSelection} />
      </RibbonGroup>
      <RibbonGroup name="工作表">
        <ToolButton icon="plus" label="新增工作表" onClick={addSheet} />
        <ToolButton icon="pen" label="重命名工作表" onClick={renameSheet} />
        <ToolButton icon="trash" label="删除工作表" onClick={deleteSheet} />
      </RibbonGroup>
    </>
  ) : activeTab === '插入' ? (
    <>
      <RibbonGroup name="行与列">
        <ToolButton icon="plus" title="在上方插入行" label="插入行" onClick={insertRowAtSelection} />
        <ToolButton icon="minus" title="删除当前行" label="删除行" onClick={deleteRowAtSelection} />
        <ToolButton icon="plus" title="在左侧插入列" label="插入列" onClick={insertColumnAtSelection} />
        <ToolButton icon="minus" title="删除当前列" label="删除列" onClick={deleteColumnAtSelection} />
      </RibbonGroup>
      <RibbonGroup name="工作表">
        <ToolButton icon="plus" label="新增工作表" onClick={addSheet} />
        <ToolButton icon="copy" label="复制单元格" onClick={() => void copyCell()} />
      </RibbonGroup>
    </>
  ) : activeTab === '公式' ? (
    <>
      <RibbonGroup name="常用函数">
        <ToolButton icon="export" label="SUM 求和" onClick={() => insertFormula('SUM')} />
        <ToolButton icon="export" label="AVERAGE 平均" onClick={() => insertFormula('AVERAGE')} />
        <ToolButton icon="export" label="COUNT 计数" onClick={() => insertFormula('COUNT')} />
        <ToolButton icon="export" label="MAX 最大" onClick={() => insertFormula('MAX')} />
        <ToolButton icon="export" label="MIN 最小" onClick={() => insertFormula('MIN')} />
      </RibbonGroup>
      <RibbonGroup name="逻辑与文本">
        <ToolButton icon="export" label="IF 条件" onClick={() => insertFormula('IF')} />
        <ToolButton icon="export" label="ROUND 取整" onClick={() => insertFormula('ROUND')} />
        <ToolButton icon="export" label="LEN 长度" onClick={() => insertFormula('LEN')} />
        <ToolButton icon="export" label="CONCAT 拼接" onClick={() => insertFormula('CONCAT')} />
      </RibbonGroup>
      <RibbonGroup name="说明">
        <span className="ribbon-note">支持 =SUM(A1:B5)、=IF(A1&gt;0,"是","否") 等公式，回车或失焦后显示计算结果</span>
      </RibbonGroup>
    </>
  ) : activeTab === '数据' ? (
    <>
      <RibbonGroup name="排序">
        <ToolButton icon="sort" title={'按 ' + colNames[selC] + ' 列升序排序'} label="升序" onClick={() => sortBySelectedColumn('asc')} />
        <ToolButton icon="sort" title={'按 ' + colNames[selC] + ' 列降序排序'} label="降序" onClick={() => sortBySelectedColumn('desc')} />
        <span className="ribbon-note">按 {colNames[selC]} 列排序当前区域</span>
      </RibbonGroup>
      <RibbonGroup name="查找与导出">
        <ToolButton icon="searchDoc" label="查找替换" onClick={() => setFindOpen(true)} />
        <ToolButton icon="download" label="导出 CSV" onClick={() => void handleExport('csv')} />
        <ToolButton icon="export" label="导出 Excel" onClick={() => void handleExport('xlsx')} />
      </RibbonGroup>
      <RibbonGroup name="工作表">
        <ToolButton icon="pen" label="重命名工作表" onClick={renameSheet} />
      </RibbonGroup>
    </>
  ) : activeTab === '视图' ? (
    <>
      <RibbonGroup name="视图">
        <ToolButton icon="lock" label="冻结首行" active={freezeFirst} onClick={() => setFreezeFirst((v) => !v)} />
        <ToolButton icon="lock" label="冻结首列" active={freezeFirstCol} onClick={() => setFreezeFirstCol((v) => !v)} />
        <ToolButton icon="chart" label="图表预览" onClick={() => setChartOpen(true)} />
        <ToolButton icon="fullscreen" label="全屏" onClick={toggleFullscreen} />
      </RibbonGroup>
      <RibbonGroup name="当前区域">
        <span className="ribbon-note">选中 {ref} · {rows} 行 × {cols} 列</span>
      </RibbonGroup>
    </>
  ) : null;

  const renameDialog = (
    <RenameDialog
      open={renameOpen}
      initial={doc?.name ?? ''}
      onClose={() => setRenameOpen(false)}
      onSubmit={async (name) => {
        if (!doc) throw new Error('文档尚未加载完成');
        await renameDoc(doc, name);
        setRenameOpen(false);
      }}
    />
  );

  if (phase !== 'ready' || !content) {
    return (
      <EditorShell
        type="sheet"
        docId={doc?.id}
        name={doc?.name ?? '正在加载文档…'}
        saved={phase === 'loading' ? '加载中…' : '未加载'}
        saveTone={phase === 'error' ? 'error' : 'busy'}
      >
        <div className="editor-state">
          {phase === 'loading' ? (
            <div className="cloud-state">
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在解密表格内容…</b>
              <p>云文档使用端到端加密，解密只在本机浏览器完成。</p>
            </div>
          ) : (
            <div className="cloud-state">
              <span className="cs-ic"><Icon name="lock" size={22} /></span>
              <b>无法打开文档</b>
              <p>{error}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-outline btn-sm" type="button" onClick={reload}>重试</button>
                <Link className="btn btn-primary btn-sm" to="/home">返回首页</Link>
              </div>
            </div>
          )}
        </div>
      </EditorShell>
    );
  }

  return (
    <>
      <EditorShell
        type="sheet"
        docId={doc?.id}
        name={doc?.name ?? '未命名电子表格'}
        saved={saveText}
        saveTone={saveState === 'saving' ? 'busy' : saveState === 'error' ? 'error' : 'ok'}
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        toolbar={toolbar}
        onRename={() => setRenameOpen(true)}
        onShare={() => void handleShare()}
        shareBusy={shareBusy}
        onComments={() => setCommentsOpen(true)}
        commentCount={commentCount}
        headerExtra={
          <select
            className="export-select"
            value=""
            aria-label="导出表格"
            disabled={exportBusy}
            onChange={(e) => { const value = e.target.value; if (value) void handleExport(value); }}
          >
            <option value="">{exportBusy ? '导出中…' : '导出'}</option>
            {EXPORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        }
        statusLeft={
          <>
            <span>平均值: {stats.count ? (stats.sum / stats.count).toFixed(2) : '—'}</span>
            <span>计数: {stats.count}</span>
            <span>求和: {stats.sum.toFixed(2)}</span>
          </>
        }
        statusRight={
          <>
            <span>{content.sheets.length} 个工作表</span>
            <span>{rows} 行 × {cols} 列</span>
            <span>就绪</span>
          </>
        }
      >
        {conflict || saveState === 'error' ? (
          <div className="editor-banner" role="alert">
            <Icon name="help" size={15} />
            {conflict ? '版本冲突，请重新加载最新内容' : '保存失败：' + (saveError || '请检查网络后重试')}
            <button type="button" onClick={() => { if (conflict) reload(); else void saveNow(); }}>
              {conflict ? '重新加载' : '立即重试'}
            </button>
          </div>
        ) : null}
        <FindPanel
          open={findOpen}
          onClose={() => setFindOpen(false)}
          value={findValue}
          onValueChange={setFindValue}
          replacement={replacement}
          onReplacementChange={setReplacement}
          count={findCount}
          onReplaceAll={replaceAll}
          hint="查找范围为当前工作表的单元格内容（包含公式原文）。"
        />
        <div className="sheet-formula">
          <span className="namebox">{ref}</span>
          <span className="fx">fx</span>
          <input
            value={cells[ref] ?? ''}
            onChange={(e) => updateCell(ref, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setSelected({ r: Math.min(rows, selR + 1), c: selC });
                setEditingKey(null);
              }
            }}
            aria-label={'单元格 ' + ref + ' 内容'}
            placeholder="输入内容或公式，如 =SUM(A1:A3)"
          />
          {computed.errors[ref] ? <span className="formula-error" title="公式错误">{computed.errors[ref]}</span> : null}
        </div>
        <div className="sheet-grid-wrap">
          <table className={'sheet-grid' + (freezeFirst ? ' freeze-first' : '') + (freezeFirstCol ? ' freeze-first-col' : '')}>
            <thead>
              <tr>
                <th className="rowhead" />
                {colNames.map((c, ci) => (
                  <th key={c} style={{ background: selC === ci ? '#e8f0fe' : undefined, color: selC === ci ? 'var(--brand)' : undefined }}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowNumbers.map((r) => (
                <tr key={r}>
                  <th className="rowhead" style={{ background: selR === r ? '#e8f0fe' : undefined, color: selR === r ? 'var(--brand)' : undefined }}>
                    {r}
                  </th>
                  {colNames.map((c, ci) => {
                    const key = c + r;
                    const isSel = selR === r && selC === ci;
                    const raw = cells[key] ?? '';
                    const computedValue = computed.values[key] ?? '';
                    const editing = editingKey === key;
                    const shown = editing ? raw : computedValue;
                    const numeric = shown.trim() !== '' && !Number.isNaN(Number(shown)) && !shown.startsWith('#');
                    const isError = !editing && String(computedValue).startsWith('#');
                    return (
                      <td key={key} className={(isSel ? 'selected' : '') + (isError ? ' cell-error' : '')}>
                        <input
                          value={shown}
                          onFocus={() => { setSelected({ r, c: ci }); setEditingKey(key); }}
                          onBlur={() => setEditingKey((current) => (current === key ? null : current))}
                          onChange={(e) => updateCell(key, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setSelected({ r: Math.min(rows, r + 1), c: ci });
                              setEditingKey(null);
                              (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          aria-label={'单元格 ' + key}
                          title={raw.startsWith('=') && !editing ? '公式：' + raw + ' = ' + computedValue : undefined}
                          style={{
                            textAlign: numeric ? 'right' : 'left',
                            fontWeight: r === 1 && raw !== '' ? 600 : 400,
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="sheet-tabs">
          {content.sheets.map((item, index) => (
            <button
              key={index}
              type="button"
              className={'sheet-tab' + (sheetIndex === index ? ' active' : '')}
              onClick={() => switchSheet(index)}
              onDoubleClick={renameSheet}
              title="双击重命名工作表"
            >
              {item.name}
            </button>
          ))}
          <button type="button" className="sheet-tab" aria-label="新增工作表" onClick={addSheet}>
            <Icon name="plus" size={13} />
          </button>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 11.5, color: 'var(--t3)' }}>双击工作表标签可重命名</span>
        </div>
      </EditorShell>
      {renameDialog}
      {shareOpen ? <ShareDialog doc={doc ?? null} open={shareOpen} onClose={() => setShareOpen(false)} /> : null}
      <CommentsPanel open={commentsOpen} doc={doc ?? null} onClose={() => setCommentsOpen(false)} />
      {chartOpen ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="图表预览" onMouseDown={(e) => e.target === e.currentTarget && setChartOpen(false)}>
          <div className="modal chart-modal">
            <div className="modal-head">
              <h2>柱状图预览</h2>
              <button className="x" type="button" onClick={() => setChartOpen(false)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              {chartSeries.length === 0 ? (
                <div className="wempty">当前工作表暂无可用于绘图的数值单元格。填入数字后重试。</div>
              ) : (
                <div className="chart-box" aria-label="柱状图">
                  {chartSeries.map((item) => {
                    const maxAbs = Math.max(...chartSeries.map((s) => Math.abs(s.value)), 1);
                    const height = Math.max(4, Math.round((Math.abs(item.value) / maxAbs) * 100));
                    return (
                      <div key={item.label} className="chart-col" title={item.label + '：' + item.value}>
                        <span className="chart-val">{item.value}</span>
                        <div className="chart-bar-wrap">
                          <div className={'chart-bar' + (item.value < 0 ? ' negative' : '')} style={{ height: height + '%' }} />
                        </div>
                        <span className="chart-label">{item.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setChartOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
      <ExportToast notice={exportNotice} onClose={() => setExportNotice(null)} />
    </>
  );
}
