import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell, RibbonGroup, ToolButton } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { Icon } from '../../components/Icon';
import { useCloudDoc } from '../../cloud/useCloudDoc';
import { useCloud } from '../../cloud/CloudContext';
import { convertBytes, exportFilename } from '../../cloud/content';
import { utf8Bytes } from '../../lib/crypto';
import { downloadBytes } from '../../lib/format';
import { errorMessage } from '../../services/api';

const TABS = ['开始', '插入', '页面', '审阅', '视图'];
const EXPORTS: Array<{ value: string; label: string }> = [
  { value: 'docx', label: '导出 Word (.docx)' },
  { value: 'pdf', label: '导出 PDF (.pdf)' },
  { value: 'txt', label: '导出纯文本 (.txt)' },
  { value: 'md', label: '导出 Markdown (.md)' },
];

function mimeFor(format: string): string {
  if (format === 'pdf') return 'application/pdf';
  if (format === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (format === 'md') return 'text/markdown;charset=utf-8';
  return 'text/plain;charset=utf-8';
}

export function WriterPage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, setContent, saveState, saveError, conflict, saveText, saveNow, reload } = useCloudDoc<string>('word', id);
  const [zoom, setZoom] = useState(100);
  const [words, setWords] = useState(0);
  const [activeTab, setActiveTab] = useState('开始');
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [toast, setToast] = useState('');
  const paperRef = useRef<HTMLDivElement>(null);
  const loadedKeyRef = useRef('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  useEffect(() => {
    if (phase !== 'ready' || content === null) return;
    if (paperRef.current && loadedKeyRef.current !== doc?.id) {
      paperRef.current.innerHTML = content || '<p></p>';
      loadedKeyRef.current = doc?.id ?? '';
      setWords((paperRef.current.innerText ?? '').replace(/\s/g, '').length);
    }
  }, [phase, content, doc?.id]);

  // 重新加载后强制回填最新内容。
  useEffect(() => {
    if (phase === 'loading') loadedKeyRef.current = '';
  }, [phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow]);

  const exec = (cmd: string, value?: string) => {
    document.execCommand(cmd, false, value);
    handleInput();
    paperRef.current?.focus();
  };

  const handleInput = () => {
    if (!paperRef.current) return;
    const html = paperRef.current.innerHTML;
    setContent(() => html);
    setWords((paperRef.current.innerText ?? '').replace(/\s/g, '').length);
  };

  const insertLink = () => {
    const url = window.prompt('请输入链接地址（https:// 开头）');
    if (!url) return;
    if (!/^https?:\/\//i.test(url.trim())) { showToast('链接需以 http:// 或 https:// 开头'); return; }
    exec('createLink', url.trim());
  };

  const insertTable = () => {
    exec('insertHTML', '<table><tbody><tr><td>标题 1</td><td>标题 2</td></tr><tr><td>内容</td><td>内容</td></tr></tbody></table><p><br></p>');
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
    if (!doc || exportBusy || content === null) return;
    setExportBusy(true);
    try {
      const saved = await saveNow();
      const targetDoc = saved ?? doc;
      void targetDoc;
      const result = await convertBytes('html', format, 'word', utf8Bytes(content));
      const outFormat = result.outputFormat || format;
      downloadBytes(result.bytes, exportFilename(doc.name, outFormat), mimeFor(outFormat));
      showToast('已导出 ' + exportFilename(doc.name, outFormat));
    } catch (exportError) {
      showToast(errorMessage(exportError));
    } finally {
      setExportBusy(false);
    }
  };

  const toolbar = (
    <>
      <RibbonGroup name="字体">
        <select className="rinput" defaultValue="宋体" aria-label="字体" style={{ height: 26 }}>
          <option>宋体</option>
          <option>黑体</option>
          <option>微软雅黑</option>
          <option>思源黑体</option>
        </select>
        <select className="rinput" defaultValue="小四" aria-label="字号" style={{ width: 62, height: 26 }}>
          <option>五号</option>
          <option>小四</option>
          <option>四号</option>
          <option>三号</option>
        </select>
        <div className="rsmall-col">
          <ToolButton icon="bold" title="加粗" small onClick={() => exec('bold')} />
          <ToolButton icon="italic" title="斜体" small onClick={() => exec('italic')} />
        </div>
        <div className="rsmall-col">
          <ToolButton icon="underline" title="下划线" small onClick={() => exec('underline')} />
          <ToolButton icon="strike" title="删除线" small onClick={() => exec('strikeThrough')} />
        </div>
        <ToolButton icon="fontColor" title="字体颜色" label="颜色" onClick={() => exec('foreColor', '#2b6cf6')} />
        <ToolButton icon="highlight" title="高亮" label="高亮" onClick={() => exec('hiliteColor', '#fff3b0')} />
      </RibbonGroup>
      <RibbonGroup name="段落">
        <ToolButton icon="alignLeft" title="左对齐" onClick={() => exec('justifyLeft')} />
        <ToolButton icon="alignCenter" title="居中" onClick={() => exec('justifyCenter')} />
        <ToolButton icon="alignRight" title="右对齐" onClick={() => exec('justifyRight')} />
        <ToolButton icon="alignJustify" title="两端对齐" onClick={() => exec('justifyFull')} />
        <ToolButton icon="bulletList" title="项目符号" onClick={() => exec('insertUnorderedList')} />
        <ToolButton icon="numList" title="编号" onClick={() => exec('insertOrderedList')} />
        <ToolButton icon="indent" title="增加缩进" onClick={() => exec('indent')} />
        <ToolButton icon="spacing" title="减少缩进" onClick={() => exec('outdent')} />
      </RibbonGroup>
      <RibbonGroup name="插入">
        <ToolButton icon="table" label="表格" onClick={insertTable} />
        <ToolButton icon="link" label="链接" onClick={insertLink} />
        <ToolButton icon="comment" label="引用" onClick={() => exec('formatBlock', 'blockquote')} />
      </RibbonGroup>
      <RibbonGroup name="编辑">
        <ToolButton icon="searchDoc" title="撤销" onClick={() => exec('undo')} />
        <ToolButton icon="refresh" title="重做" onClick={() => exec('redo')} />
        <ToolButton icon="clearFormat" title="清除格式" onClick={() => exec('removeFormat')} />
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

  if (phase !== 'ready') {
    return (
      <EditorShell
        type="word"
        docId={doc?.id}
        name={doc?.name ?? '正在加载文档…'}
        saved={phase === 'loading' ? '加载中…' : '未加载'}
        saveTone={phase === 'error' ? 'error' : 'busy'}
      >
        <div className="editor-state">
          {phase === 'loading' ? (
            <div className="cloud-state">
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在解密文档内容…</b>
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
        type="word"
        docId={doc?.id}
        name={doc?.name ?? '未命名文字文档'}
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
            aria-label="导出文档"
            disabled={exportBusy}
            onChange={(e) => { const value = e.target.value; if (value) void handleExport(value); }}
          >
            <option value="">{exportBusy ? '导出中…' : '导出'}</option>
            {EXPORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        }
        statusLeft={
          <>
            <span>{words} 字</span>
            <span>简体中文（中国）</span>
          </>
        }
        statusRight={
          <>
            <span className="zoom">
              <button type="button" onClick={() => setZoom((z) => Math.max(60, z - 10))} aria-label="缩小">
                <Icon name="zoomOut" size={14} />
              </button>
              {zoom}%
              <button type="button" onClick={() => setZoom((z) => Math.min(150, z + 10))} aria-label="放大">
                <Icon name="zoomIn" size={14} />
              </button>
            </span>
            <span>在线编辑</span>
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
        <div className="canvas-area">
          <div style={{ zoom: zoom / 100 } as CSSProperties}>
            <div
              className="page-paper"
              ref={paperRef}
              contentEditable
              suppressContentEditableWarning
              onInput={handleInput}
              onBlur={handleInput}
              aria-label="文字文档内容"
            />
          </div>
        </div>
      </EditorShell>
      {renameDialog}
      {shareOpen ? <ShareDialog doc={doc ?? null} open={shareOpen} onClose={() => setShareOpen(false)} /> : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </>
  );
}