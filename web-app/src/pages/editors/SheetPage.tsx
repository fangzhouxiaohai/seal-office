import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell, RibbonGroup, ToolButton } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { Icon } from '../../components/Icon';
import { useCloudDoc } from '../../cloud/useCloudDoc';
import { useCloud } from '../../cloud/CloudContext';
import { columnName, convertBytes, exportFilename, sheetToCsv } from '../../cloud/content';
import type { SheetData } from '../../cloud/content';
import { utf8Bytes } from '../../lib/crypto';
import { downloadBytes } from '../../lib/format';
import { errorMessage } from '../../services/api';

const COLS = Array.from({ length: 12 }, (_, i) => columnName(i));
const ROWS = Array.from({ length: 25 }, (_, i) => i + 1);
const TABS = ['开始', '插入', '公式', '数据', '视图'];
const EXPORTS: Array<{ value: string; label: string }> = [
  { value: 'xlsx', label: '导出 Excel (.xlsx)' },
  { value: 'pdf', label: '导出 PDF (.pdf)' },
  { value: 'csv', label: '导出 CSV (.csv)' },
];

export function SheetPage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, setContent, saveState, saveError, conflict, saveText, saveNow, reload } = useCloudDoc<SheetData>('sheet', id);
  const [selected, setSelected] = useState({ r: 1, c: 0 });
  const [activeTab, setActiveTab] = useState('开始');
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  const sheet = content?.sheets[content.activeSheet] ?? content?.sheets[0];
  const cells = sheet?.cells ?? {};
  const ref = COLS[selected.c] + selected.r;

  const stats = useMemo(() => {
    let sum = 0;
    let count = 0;
    Object.values(cells).forEach((v) => {
      if (v.trim() !== '' && !Number.isNaN(Number(v))) {
        sum += Number(v);
        count += 1;
      }
    });
    return { sum, count };
  }, [cells]);

  const updateCell = (key: string, value: string) => {
    setContent((prev) => {
      const idx = Math.max(0, Math.min(prev.sheets.length - 1, prev.activeSheet));
      const sheets = prev.sheets.map((item, i) => (i === idx ? { ...item, cells: { ...item.cells, [key]: value } } : item));
      return { ...prev, sheets };
    });
  };

  const switchSheet = (index: number) => {
    setContent((prev) => ({ ...prev, activeSheet: index }));
  };

  const addSheet = () => {
    setContent((prev) => {
      const used = new Set(prev.sheets.map((s) => s.name));
      let n = prev.sheets.length + 1;
      let name = '工作表 ' + n;
      while (used.has(name)) { n += 1; name = '工作表 ' + n; }
      return { ...prev, sheets: [...prev.sheets, { name, cells: {} }], activeSheet: prev.sheets.length };
    });
  };

  const renameSheet = () => {
    if (!sheet) return;
    const next = window.prompt('重命名工作表', sheet.name);
    if (!next || !next.trim()) return;
    const name = next.trim().slice(0, 31);
    setContent((prev) => ({ ...prev, sheets: prev.sheets.map((item, i) => (i === prev.activeSheet ? { ...item, name } : item)) }));
  };

  const deleteSheet = () => {
    if (!content || content.sheets.length <= 1) { showToast('至少需要保留一个工作表'); return; }
    if (!window.confirm('确定删除工作表「' + (sheet?.name ?? '') + '」吗？')) return;
    setContent((prev) => {
      const sheets = prev.sheets.filter((_, i) => i !== prev.activeSheet);
      const activeSheet = Math.max(0, Math.min(sheets.length - 1, prev.activeSheet));
      return { ...prev, sheets, activeSheet };
    });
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
      await saveNow();
      const csv = sheetToCsv(content);
      if (format === 'csv') {
        const filename = exportFilename(doc.name, 'csv');
        downloadBytes(utf8Bytes('\uFEFF' + csv), filename, 'text/csv;charset=utf-8');
        showToast('已导出 ' + filename);
        return;
      }
      const result = await convertBytes('csv', format, 'table', utf8Bytes(csv));
      const outFormat = result.outputFormat || format;
      const mime = outFormat === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const filename = exportFilename(doc.name, outFormat);
      downloadBytes(result.bytes, filename, mime);
      showToast('已导出 ' + filename);
    } catch (exportError) {
      showToast(errorMessage(exportError));
    } finally {
      setExportBusy(false);
    }
  };

  const toolbar = (
    <>
      <RibbonGroup name="剪贴板">
        <ToolButton icon="copy" label="复制" onClick={() => void copyCell()} />
        <ToolButton icon="paste" label="粘贴" onClick={() => void pasteCell()} />
      </RibbonGroup>
      <RibbonGroup name="编辑">
        <ToolButton icon="close" title="清空单元格" label="清空" onClick={() => updateCell(ref, '')} />
        <ToolButton icon="undo" title="撤销" onClick={() => document.execCommand('undo')} />
        <ToolButton icon="redo" title="重做" onClick={() => document.execCommand('redo')} />
      </RibbonGroup>
      <RibbonGroup name="工作表">
        <ToolButton icon="plus" label="新增工作表" onClick={addSheet} />
        <ToolButton icon="pen" label="重命名工作表" onClick={renameSheet} />
        <ToolButton icon="trash" label="删除工作表" onClick={deleteSheet} />
      </RibbonGroup>
      <RibbonGroup name="数据">
        <ToolButton icon="download" label="导出 CSV" onClick={() => void handleExport('csv')} />
        <ToolButton icon="export" label="导出 Excel" onClick={() => void handleExport('xlsx')} />
      </RibbonGroup>
    </>
  );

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
        <div className="sheet-formula">
          <span className="namebox">{ref}</span>
          <span className="fx">fx</span>
          <input
            value={cells[ref] ?? ''}
            onChange={(e) => updateCell(ref, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setSelected((s) => ({ ...s, r: Math.min(ROWS[ROWS.length - 1], s.r + 1) }));
              }
            }}
            aria-label={'单元格 ' + ref + ' 内容'}
            placeholder="输入内容"
          />
        </div>
        <div className="sheet-grid-wrap">
          <table className="sheet-grid">
            <thead>
              <tr>
                <th className="rowhead" />
                {COLS.map((c, ci) => (
                  <th key={c} style={{ background: selected.c === ci ? '#e8f0fe' : undefined, color: selected.c === ci ? 'var(--brand)' : undefined }}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r}>
                  <th className="rowhead" style={{ background: selected.r === r ? '#e8f0fe' : undefined, color: selected.r === r ? 'var(--brand)' : undefined }}>
                    {r}
                  </th>
                  {COLS.map((c, ci) => {
                    const key = c + r;
                    const isSel = selected.r === r && selected.c === ci;
                    const value = cells[key] ?? '';
                    const numeric = value.trim() !== '' && !Number.isNaN(Number(value));
                    return (
                      <td key={key} className={isSel ? 'selected' : ''}>
                        <input
                          value={value}
                          onFocus={() => setSelected({ r, c: ci })}
                          onChange={(e) => updateCell(key, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setSelected((s) => ({ ...s, r: Math.min(ROWS[ROWS.length - 1], s.r + 1) }));
                            }
                          }}
                          aria-label={'单元格 ' + key}
                          style={{
                            textAlign: numeric ? 'right' : 'left',
                            fontWeight: r <= 3 ? 600 : 400,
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
              className={'sheet-tab' + (content.activeSheet === index ? ' active' : '')}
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
      {toast ? <div className="toast">{toast}</div> : null}
    </>
  );
}