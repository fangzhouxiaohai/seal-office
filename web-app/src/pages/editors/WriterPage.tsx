import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell, RibbonGroup, ToolButton } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { FindPanel } from '../../components/FindPanel';
import { CommentsPanel, countOpenComments } from '../../components/CommentsPanel';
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
  { value: 'html', label: '导出 HTML (.html)' },
  { value: 'txt', label: '导出纯文本 (.txt)' },
  { value: 'md', label: '导出 Markdown (.md)' },
];

const FONTS = ['宋体', '黑体', '微软雅黑', '思源黑体', '楷体', '仿宋', 'Arial', 'Georgia'];
const FONT_SIZES: Array<{ value: string; label: string }> = [
  { value: '1', label: '小五' },
  { value: '2', label: '五号' },
  { value: '3', label: '小四' },
  { value: '4', label: '四号' },
  { value: '5', label: '三号' },
  { value: '6', label: '二号' },
];
const BLOCKS: Array<{ value: string; label: string }> = [
  { value: 'P', label: '正文' },
  { value: 'H1', label: '标题 1' },
  { value: 'H2', label: '标题 2' },
  { value: 'H3', label: '标题 3' },
  { value: 'BLOCKQUOTE', label: '引用' },
];

function mimeFor(format: string): string {
  if (format === 'pdf') return 'application/pdf';
  if (format === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (format === 'md') return 'text/markdown;charset=utf-8';
  if (format === 'html') return 'text/html;charset=utf-8';
  return 'text/plain;charset=utf-8';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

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

function replaceInTextNodes(root: Node, query: string, replacement: string): number {
  if (!query) return 0;
  const needle = query.toLowerCase();
  let replaced = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  for (const node of nodes) {
    const source = node.nodeValue ?? '';
    const lower = source.toLowerCase();
    if (!lower.includes(needle)) continue;
    let out = '';
    let index = 0;
    while (true) {
      const found = lower.indexOf(needle, index);
      if (found < 0) {
        out += source.slice(index);
        break;
      }
      out += source.slice(index, found) + replacement;
      index = found + needle.length;
      replaced += 1;
    }
    node.nodeValue = out;
  }
  return replaced;
}

export function WriterPage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, setContent, saveState, saveError, conflict, saveText, saveNow, reload } = useCloudDoc<string>('word', id);
  const [zoom, setZoom] = useState(100);
  const [words, setWords] = useState(0);
  const [activeTab, setActiveTab] = useState('开始');
  const [margin, setMargin] = useState<'normal' | 'narrow' | 'wide'>('normal');
  const [landscape, setLandscape] = useState(false);
  const [paperColor, setPaperColor] = useState('#ffffff');
  const [watermark, setWatermark] = useState(false);
  const [readOnlyDoc, setReadOnlyDoc] = useState(false);
  const [ruler, setRuler] = useState(false);
  const [eyeCare, setEyeCare] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [fontName, setFontName] = useState('宋体');
  const [fontSize, setFontSize] = useState('3');
  const [blockType, setBlockType] = useState('P');
  const [fontColor, setFontColor] = useState('#1d2129');
  const [highlight, setHighlight] = useState('#fff3b0');
  const [findOpen, setFindOpen] = useState(false);
  const [findValue, setFindValue] = useState('');
  const [replacement, setReplacement] = useState('');
  const [findCount, setFindCount] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [details, setDetails] = useState<{ chars: number; nonSpace: number; cjk: number; latin: number; paragraphs: number } | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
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
    setFindCount(findOpen && findValue && paperRef.current ? countOccurrences(paperRef.current.innerText ?? '', findValue) : 0);
  }, [findOpen, findValue, content, phase]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveNow();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveNow]);

  const exec = (cmd: string, value?: string) => {
    if (readOnlyDoc) { showToast('文档已开启保护，请先在「审阅」中解除'); return; }
    document.execCommand(cmd, false, value);
    handleInput();
    paperRef.current?.focus();
  };

  const handleInput = () => {
    if (!paperRef.current || readOnlyDoc) return;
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

  const insertDate = () => {
    exec('insertHTML', new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }));
  };
  const insertHr = () => exec('insertHorizontalRule');
  const insertPageBreak = () => exec('insertHTML', '<div style="page-break-after:always"></div><p><br></p>');
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    else document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  const insertImage = () => {
    imageInputRef.current?.click();
  };

  const onImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('请选择图片文件'); return; }
    if (file.size > 1.5 * 1024 * 1024) { showToast('图片需小于 1.5 MB，以免加密文档过大'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) { showToast('图片读取失败'); return; }
      exec('insertHTML', '<img src="' + dataUrl + '" alt="' + escapeHtml(file.name) + '" style="max-width:100%;height:auto;border-radius:6px;">');
      showToast('已插入图片，随文档加密保存');
    };
    reader.onerror = () => showToast('图片读取失败');
    reader.readAsDataURL(file);
  };

  const replaceAll = () => {
    if (!paperRef.current || !findValue) return;
    const count = replaceInTextNodes(paperRef.current, findValue, replacement);
    if (count === 0) { showToast('没有找到匹配内容'); return; }
    handleInput();
    setFindCount(0);
    showToast('已替换 ' + count + ' 处');
  };

  const openDetails = () => {
    const text = paperRef.current?.innerText ?? '';
    const nonSpace = text.replace(/\s/g, '');
    const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length;
    const latin = (text.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length;
    const paragraphs = (paperRef.current?.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote')?.length ?? 0) || (text.trim() ? text.trim().split(/\n+/).length : 0);
    setDetails({ chars: text.length, nonSpace: nonSpace.length, cjk, latin, paragraphs });
  };

  const exportPlainHtml = () => {
    if (!doc || content === null) return;
    const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + escapeHtml(doc.name) + '</title>'
      + '<style>body{font-family:"Songti SC","SimSun",serif;line-height:1.9;max-width:820px;margin:40px auto;padding:0 24px;color:#1d2129;}h1,h2,h3,h4{font-family:"PingFang SC","Microsoft YaHei",sans-serif;}img{max-width:100%;height:auto;}table{border-collapse:collapse;}td,th{border:1px solid #d9dde5;padding:6px 10px;}blockquote{border-left:3px solid #c9d6f7;margin:12px 0;padding:4px 12px;color:#4e5969;}</style>'
      + '</head><body>' + content + '</body></html>';
    const filename = exportFilename(doc.name, 'html');
    downloadBytes(utf8Bytes(html), filename, 'text/html;charset=utf-8');
    showToast('已导出 ' + filename);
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
    if (format === 'html') { exportPlainHtml(); return; }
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

  const commentCount = useMemo(() => countOpenComments(doc?.meta), [doc?.meta]);

  const toolbar = activeTab === '开始' ? (
    <>
      <RibbonGroup name="字体">
        <select className="rinput" value={fontName} onChange={(e) => { setFontName(e.target.value); exec('fontName', e.target.value); }} aria-label="字体" style={{ height: 26 }}>
          {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <select className="rinput" value={fontSize} onChange={(e) => { setFontSize(e.target.value); exec('fontSize', e.target.value); }} aria-label="字号" style={{ width: 66, height: 26 }}>
          {FONT_SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select className="rinput" value={blockType} onChange={(e) => { setBlockType(e.target.value); exec('formatBlock', e.target.value); }} aria-label="段落样式" style={{ width: 78, height: 26 }}>
          {BLOCKS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
        </select>
        <div className="rsmall-col">
          <ToolButton icon="bold" title="加粗" small onClick={() => exec('bold')} />
          <ToolButton icon="italic" title="斜体" small onClick={() => exec('italic')} />
        </div>
        <div className="rsmall-col">
          <ToolButton icon="underline" title="下划线" small onClick={() => exec('underline')} />
          <ToolButton icon="strike" title="删除线" small onClick={() => exec('strikeThrough')} />
        </div>
        <label className="rcolor" title="字体颜色">
          <Icon name="fontColor" size={16} />
          <input type="color" value={fontColor} aria-label="字体颜色" onChange={(e) => { setFontColor(e.target.value); exec('foreColor', e.target.value); }} />
        </label>
        <label className="rcolor" title="高亮颜色">
          <Icon name="highlight" size={16} />
          <input type="color" value={highlight} aria-label="高亮颜色" onChange={(e) => { setHighlight(e.target.value); exec('hiliteColor', e.target.value); }} />
        </label>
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
      <RibbonGroup name="编辑">
        <ToolButton icon="searchDoc" label="查找替换" onClick={() => setFindOpen(true)} />
        <ToolButton icon="undo" title="撤销" onClick={() => exec('undo')} />
        <ToolButton icon="redo" title="重做" onClick={() => exec('redo')} />
        <ToolButton icon="clearFormat" title="清除格式" onClick={() => exec('removeFormat')} />
        <ToolButton icon="print" label="打印" onClick={() => window.print()} />
      </RibbonGroup>
      {readOnlyDoc ? <RibbonGroup name="状态"><span className="ribbon-note"><Icon name="lock" size={14} /> 文档保护已开启</span></RibbonGroup> : null}
    </>
  ) : activeTab === '插入' ? (
    <>
      <RibbonGroup name="表格与图形">
        <ToolButton icon="table" label="表格" onClick={insertTable} />
        <ToolButton icon="image" label="图片" onClick={insertImage} />
        <ToolButton icon="link" label="链接" onClick={insertLink} />
        <ToolButton icon="comment" label="引用" onClick={() => exec('formatBlock', 'BLOCKQUOTE')} />
      </RibbonGroup>
      <RibbonGroup name="页面元素">
        <ToolButton icon="notes" label="分隔线" onClick={insertHr} />
        <ToolButton icon="calendar" label="日期" onClick={insertDate} />
        <ToolButton icon="doc" label="分页符" onClick={insertPageBreak} />
        <ToolButton icon="notes" label="空白页" onClick={insertPageBreak} />
      </RibbonGroup>
    </>
  ) : activeTab === '页面' ? (
    <>
      <RibbonGroup name="页面设置">
        <div className="rsmall-col">
          <select className="rinput" value={margin} onChange={(e) => setMargin(e.target.value as 'normal' | 'narrow' | 'wide')} aria-label="页边距">
            <option value="normal">页边距：常规</option>
            <option value="narrow">页边距：窄</option>
            <option value="wide">页边距：宽</option>
          </select>
          <div className="rg-inline">
            <label className="rcolor" title="纸张背景">
              <Icon name="palette" size={16} />
              <input type="color" value={paperColor} aria-label="纸张背景" onChange={(e) => setPaperColor(e.target.value)} />
            </label>
            <button type="button" className="rinput" onClick={() => setPaperColor('#ffffff')} title="恢复白色纸张">白纸</button>
          </div>
        </div>
        <ToolButton icon="rotate" label={landscape ? '纵向纸张' : '横向纸张'} active={landscape} onClick={() => setLandscape((v) => !v)} />
        <ToolButton icon="droplet" label="水印" active={watermark} onClick={() => setWatermark((v) => !v)} />
      </RibbonGroup>
      <RibbonGroup name="打印与分页">
        <ToolButton icon="print" label="打印" onClick={() => window.print()} />
        <ToolButton icon="doc" label="分页符" onClick={insertPageBreak} />
      </RibbonGroup>
    </>
  ) : activeTab === '审阅' ? (
    <>
      <RibbonGroup name="批注与校对">
        <ToolButton icon="comment" label={commentCount ? '评论 (' + commentCount + ')' : '评论'} onClick={() => setCommentsOpen(true)} />
        <ToolButton icon="searchDoc" label="查找替换" onClick={() => setFindOpen(true)} />
        <ToolButton icon="notes" label="字数统计" onClick={openDetails} />
        <ToolButton icon="print" label="打印" onClick={() => window.print()} />
      </RibbonGroup>
      <RibbonGroup name="保护">
        <ToolButton icon="lock" label={readOnlyDoc ? '解除保护' : '保护文档'} active={readOnlyDoc} onClick={() => { setReadOnlyDoc((v) => !v); showToast(readOnlyDoc ? '已解除文档保护' : '已开启保护，正文暂时只读'); }} />
        <span className="ribbon-note">评论保存在加密文档中，不上传明文</span>
      </RibbonGroup>
    </>
  ) : activeTab === '视图' ? (
    <>
      <RibbonGroup name="显示比例">
        <ToolButton icon="zoomOut" label="缩小" onClick={() => setZoom((z) => Math.max(60, z - 10))} />
        <ToolButton icon="fit" label={'100%'} onClick={() => setZoom(100)} />
        <ToolButton icon="zoomIn" label="放大" onClick={() => setZoom((z) => Math.min(150, z + 10))} />
        <span className="ribbon-note">当前 {zoom}%</span>
      </RibbonGroup>
      <RibbonGroup name="视图模式">
        <ToolButton icon="grid" label="标尺" active={ruler} onClick={() => setRuler((v) => !v)} />
        <ToolButton icon="eye" label="护眼模式" active={eyeCare} onClick={() => setEyeCare((v) => !v)} />
        <ToolButton icon="fullscreen" label="全屏写作" onClick={toggleFullscreen} />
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
        onComments={() => setCommentsOpen(true)}
        commentCount={commentCount}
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
            <button type="button" className="ed-status-btn" onClick={openDetails} title="查看字数统计明细">{words} 字</button>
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
        <FindPanel
          open={findOpen}
          onClose={() => setFindOpen(false)}
          value={findValue}
          onValueChange={setFindValue}
          replacement={replacement}
          onReplacementChange={setReplacement}
          count={findCount}
          onReplaceAll={replaceAll}
          hint="在正文中查找并替换，替换后自动保存到云端。"
        />
        <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={onImageChange} />
        {ruler ? <div className="word-ruler" aria-hidden="true" /> : null}
        <div className={'canvas-area' + (eyeCare ? ' eye-care' : '')}>
          <div style={{ zoom: zoom / 100 } as CSSProperties}>
            <div
              className={'page-paper' + (landscape ? ' landscape' : '') + (watermark ? ' has-watermark' : '') + (readOnlyDoc ? ' is-readonly' : '')}
              data-watermark="内部资料"
              style={{ padding: margin === 'narrow' ? '40px 44px' : margin === 'wide' ? '80px 108px' : undefined, background: paperColor }}
              ref={paperRef}
              contentEditable={!readOnlyDoc}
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
      <CommentsPanel open={commentsOpen} doc={doc ?? null} onClose={() => setCommentsOpen(false)} />
      {details ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="字数统计" onMouseDown={(e) => e.target === e.currentTarget && setDetails(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>字数统计</h2>
              <button className="x" type="button" onClick={() => setDetails(null)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              <div className="word-detail-grid">
                <div><b>{details.chars}</b><span>总字符数</span></div>
                <div><b>{details.nonSpace}</b><span>不计空格</span></div>
                <div><b>{details.cjk}</b><span>中文字符</span></div>
                <div><b>{details.latin}</b><span>英文单词</span></div>
                <div><b>{details.paragraphs}</b><span>段落数</span></div>
              </div>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-primary" type="button" onClick={() => setDetails(null)}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </>
  );
}
