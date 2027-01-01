import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell, RibbonGroup, ToolButton } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { CommentsPanel, countOpenComments } from '../../components/CommentsPanel';
import { ExportToast, type ExportNotice } from '../../components/ExportToast';
import { Icon } from '../../components/Icon';
import { useCloudDoc } from '../../cloud/useCloudDoc';
import { useCloud } from '../../cloud/CloudContext';
import { convertBytes, exportFilename } from '../../cloud/content';
import { buildPptxFromSlides } from '../../cloud/exporters';
import type { SlideData } from '../../cloud/content';
import { downloadBytes } from '../../lib/format';
import { errorMessage } from '../../services/api';

const TABS = ['开始', '插入', '设计', '切换', '动画', '放映'];
const EXPORTS: Array<{ value: string; label: string }> = [
  { value: 'pptx', label: '导出 PPTX (.pptx)' },
  { value: 'pdf', label: '导出 PDF (.pdf)' },
];
const THEMES = [
  { id: 'ocean', label: '海豹蓝', background: 'linear-gradient(135deg, #2b6cf6, #6aa5ff)' },
  { id: 'deep', label: '深空蓝', background: 'linear-gradient(135deg, #17233f, #3d5a99)' },
  { id: 'grass', label: '青草绿', background: 'linear-gradient(135deg, #12a879, #69d5a9)' },
  { id: 'orange', label: '活力橙', background: 'linear-gradient(135deg, #ee8236, #ffc182)' },
];

export function SlidePage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, setContent, saveState, saveError, conflict, saveText, saveNow, reload } = useCloudDoc<SlideData>('ppt', id);
  const [active, setActive] = useState(0);
  const [activeTab, setActiveTab] = useState('开始');
  const [transition, setTransition] = useState<'fade' | 'none'>('fade');
  const [animate, setAnimate] = useState(true);
  const [presenting, setPresenting] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<ExportNotice | null>(null);
  const [toast, setToast] = useState('');
  const [commentsOpen, setCommentsOpen] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  const slides = content?.slides ?? [];
  const index = Math.max(0, Math.min(active, Math.max(0, slides.length - 1)));
  const slide = slides[index];
  const theme = THEMES.find((t) => t.id === content?.theme) ?? THEMES[0];

  const exitPresent = () => {
    setPresenting(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
  };

  const startPresent = (fromStart: boolean) => {
    if (slides.length === 0) return;
    if (fromStart) setActive(0);
    setPresenting(true);
    const root = document.documentElement;
    if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => undefined);
    }
  };

  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitPresent();
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        setActive((i) => Math.min(slides.length - 1, i + 1));
      }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      }
    };
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setPresenting(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, slides.length]);

  const updateSlide = (patch: Partial<SlideData['slides'][number]>) => {
    setContent((prev) => {
      const current = Math.max(0, Math.min(prev.slides.length - 1, active));
      return { ...prev, slides: prev.slides.map((s, i) => (i === current ? { ...s, ...patch } : s)) };
    });
  };

  const setTheme = (themeId: string) => {
    setContent((prev) => ({ ...prev, theme: themeId }));
  };

  const addSlide = (blank = false) => {
    setContent((prev) => {
      const current = Math.max(0, Math.min(prev.slides.length - 1, active));
      const nextSlide = { id: 's' + Date.now().toString(36), title: blank ? '' : '新幻灯片', body: '', dark: false, notes: '' };
      const nextSlides = [...prev.slides];
      nextSlides.splice(current + 1, 0, nextSlide);
      return { ...prev, slides: nextSlides };
    });
    setActive(index + 1);
  };

  const duplicateSlide = () => {
    if (!slide) return;
    setContent((prev) => {
      const current = Math.max(0, Math.min(prev.slides.length - 1, active));
      const source = prev.slides[current];
      const copy = { ...source, id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), notes: source.notes ?? '' };
      const nextSlides = [...prev.slides];
      nextSlides.splice(current + 1, 0, copy);
      return { ...prev, slides: nextSlides };
    });
    setActive(index + 1);
    showToast('已复制当前幻灯片');
  };

  const deleteSlide = () => {
    if (slides.length <= 1) {
      showToast('演示文稿至少需要保留一页幻灯片');
      return;
    }
    const target = index;
    setContent((prev) => ({ ...prev, slides: prev.slides.filter((_, i) => i !== target) }));
    setActive(Math.max(0, target - 1));
    showToast('已删除当前幻灯片');
  };

  const moveSlide = (direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= slides.length) return;
    setContent((prev) => {
      const next = [...prev.slides];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, slides: next };
    });
    setActive(target);
  };

  const insertImage = () => {
    imageInputRef.current?.click();
  };

  const onImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { showToast('请选择图片文件'); return; }
    if (file.size > 2 * 1024 * 1024) { showToast('图片需小于 2 MB，以免加密文档过大'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl.startsWith('data:image/')) { showToast('图片读取失败'); return; }
      updateSlide({ image: dataUrl });
      showToast('已插入图片，随文档加密保存');
    };
    reader.onerror = () => showToast('图片读取失败');
    reader.readAsDataURL(file);
  };

  const removeImage = () => {
    if (!slide?.image) return;
    updateSlide({ image: undefined });
    showToast('已移除当前页图片');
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
      const pptx = buildPptxFromSlides(content, doc.name);
      let bytes = pptx;
      let outFormat = format;
      if (format === 'pdf') {
        const result = await convertBytes('pptx', 'pdf', 'ppt', pptx);
        bytes = result.bytes;
        outFormat = 'pdf';
      } else if (format !== 'pptx') {
        throw new Error('不支持的导出格式');
      }
      const mime = outFormat === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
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

  const toolbar = activeTab === '开始' ? (
    <>
      <RibbonGroup name="幻灯片">
        <ToolButton icon="plus" label="新建幻灯片" onClick={() => addSlide()} />
        <ToolButton icon="doc" label="空白页" onClick={() => addSlide(true)} />
        <ToolButton icon="copy" label="复制当前页" onClick={duplicateSlide} />
        <ToolButton icon="trash" label="删除当前页" onClick={deleteSlide} />
      </RibbonGroup>
      <RibbonGroup name="顺序">
        <ToolButton icon="layers" title="上移" label="上移" onClick={() => moveSlide(-1)} />
        <ToolButton icon="layers" title="下移" label="下移" onClick={() => moveSlide(1)} />
      </RibbonGroup>
      <RibbonGroup name="放映">
        <ToolButton icon="play" label="放映当前页" onClick={() => startPresent(false)} />
        <ToolButton icon="present" label="从头放映" onClick={() => startPresent(true)} />
      </RibbonGroup>
    </>
  ) : activeTab === '插入' ? (
    <>
      <RibbonGroup name="图片">
        <ToolButton icon="image" label="插入图片" onClick={insertImage} />
        <ToolButton icon="close" label="移除图片" onClick={removeImage} />
      </RibbonGroup>
      <RibbonGroup name="说明">
        <span className="ribbon-note">图片随演示文稿加密保存，建议小于 2 MB</span>
      </RibbonGroup>
    </>
  ) : activeTab === '设计' ? (
    <>
      <RibbonGroup name="主题">
        {THEMES.map((item) => (
          <ToolButton key={item.id} icon="palette" label={item.label} active={content?.theme === item.id} onClick={() => setTheme(item.id)} />
        ))}
      </RibbonGroup>
      <RibbonGroup name="封面">
        <ToolButton icon="moon" label="深色封面" active={!!slide.dark} onClick={() => updateSlide({ dark: !slide.dark })} />
      </RibbonGroup>
    </>
  ) : activeTab === '切换' ? (
    <>
      <RibbonGroup name="页面切换">
        <ToolButton icon="sparkle" label="淡入" active={transition === 'fade'} onClick={() => setTransition('fade')} />
        <ToolButton icon="close" label="无切换" active={transition === 'none'} onClick={() => setTransition('none')} />
        <span className="ribbon-note">切换效果作用于放映和翻页预览</span>
      </RibbonGroup>
    </>
  ) : activeTab === '动画' ? (
    <>
      <RibbonGroup name="入场动画">
        <ToolButton icon="sparkle" label="开启动画" active={animate} onClick={() => setAnimate(true)} />
        <ToolButton icon="close" label="关闭动画" active={!animate} onClick={() => setAnimate(false)} />
        <span className="ribbon-note">标题、正文、图片依次渐入</span>
      </RibbonGroup>
    </>
  ) : activeTab === '放映' ? (
    <>
      <RibbonGroup name="放映">
        <ToolButton icon="play" label="放映当前页" onClick={() => startPresent(false)} />
        <ToolButton icon="present" label="从头放映" onClick={() => startPresent(true)} />
        <ToolButton icon="close" label="退出放映" onClick={exitPresent} />
      </RibbonGroup>
      <RibbonGroup name="提示">
        <span className="ribbon-note">使用 ← → 或空格切换，Esc 退出全屏</span>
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

  if (phase !== 'ready' || !content || !slide) {
    return (
      <EditorShell
        type="ppt"
        docId={doc?.id}
        name={doc?.name ?? '正在加载文档…'}
        saved={phase === 'loading' ? '加载中…' : '未加载'}
        saveTone={phase === 'error' ? 'error' : 'busy'}
      >
        <div className="editor-state">
          {phase === 'loading' ? (
            <div className="cloud-state">
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在解密演示文稿…</b>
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
        type="ppt"
        docId={doc?.id}
        name={doc?.name ?? '未命名演示文稿'}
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
          <select className="export-select" value="" aria-label="导出演示文稿" disabled={exportBusy} onChange={(e) => { const value = e.target.value; if (value) void handleExport(value); }}>
            <option value="">{exportBusy ? '导出中…' : '导出'}</option>
            {EXPORTS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        }
        statusLeft={
          <>
            <span>幻灯片 {index + 1} / {slides.length}</span>
            <span>主题：{theme.label}</span>
          </>
        }
        statusRight={
          <>
            <span>切换：{transition === 'fade' ? '淡入' : '无'}</span>
            <span>16:9</span>
            <span>自动保存</span>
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
        <input ref={imageInputRef} type="file" accept="image/*" hidden onChange={onImageChange} />
        <div className="slide-body">
          <aside className="slide-thumbs" aria-label="幻灯片缩略图">
            {slides.map((s, i) => (
              <button key={s.id} type="button" className={'slide-thumb' + (i === index ? ' active' : '')} onClick={() => setActive(i)}>
                <div className={'mini' + (s.dark ? ' dark' : '')}>
                  <b>{s.title || '未命名幻灯片'}</b>
                  <i />
                  <i style={{ width: '50%' }} />
                  {s.image ? <img className="mini-img" src={s.image} alt="" /> : null}
                </div>
                <span className="idx">
                  {i + 1}
                  <span>{s.title || '未命名幻灯片'}</span>
                </span>
              </button>
            ))}
            <button type="button" className="btn btn-outline btn-sm" style={{ margin: '6px 8px' }} onClick={() => addSlide()}>
              <Icon name="plus" size={13} />
              新建幻灯片
            </button>
          </aside>

          <section className="slide-stage">
            <div
              key={slide.id}
              className={'slide-canvas' + (transition === 'fade' ? ' slide-fade' : '') + (animate ? ' anim-on' : '') + (slide.dark ? ' dark' : '')}
              style={!slide.dark ? { background: 'linear-gradient(135deg, rgba(43,108,246,.07), #fff)' } : undefined}
            >
              <h1
                contentEditable
                suppressContentEditableWarning
                onBlur={(e) => {
                  const next = e.currentTarget.textContent ?? '';
                  if (next !== slide.title) updateSlide({ title: next });
                }}
                aria-label="幻灯片标题"
              >
                {slide.title}
              </h1>
              <p
                contentEditable
                suppressContentEditableWarning
                onBlur={(e) => {
                  const next = e.currentTarget.textContent ?? '';
                  if (next !== slide.body) updateSlide({ body: next });
                }}
                aria-label="幻灯片正文"
              >
                {slide.body}
              </p>
              {slide.image ? <img className="slide-pic" src={slide.image} alt="幻灯片图片" /> : null}
            </div>
            <div className="slide-notes" style={{ width: 'min(860px, 100%)' }}>
              <b>演讲者备注（放映时隐藏）</b>
              <textarea
                value={slide.notes ?? ''}
                onChange={(e) => updateSlide({ notes: e.target.value })}
                placeholder="输入本页演讲者备注…"
                aria-label="演讲者备注"
                style={{ width: '100%', minHeight: 54, border: '1px solid var(--line)', borderRadius: 7, padding: '7px 9px', fontSize: 12.5, lineHeight: 1.6, resize: 'vertical', marginTop: 6, background: '#fff' }}
              />
            </div>
          </section>

          <aside className="slide-side">
            <h3>主题</h3>
            <div className="theme-row">
              {THEMES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={'theme-dot' + (content.theme === item.id ? ' active' : '')}
                  style={{ background: item.background }}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => setTheme(item.id)}
                />
              ))}
            </div>
            <h3>本页图片</h3>
            {slide.image ? (
              <div className="slide-side-pic">
                <img src={slide.image} alt="当前幻灯片图片" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={removeImage}>移除图片</button>
              </div>
            ) : (
              <button type="button" className="btn btn-outline btn-sm" style={{ width: '100%' }} onClick={insertImage}>
                <Icon name="image" size={14} />
                插入图片
              </button>
            )}
            <h3 style={{ marginTop: 16 }}>封面样式</h3>
            <div className="row-set" style={{ padding: '4px 0', borderBottom: 'none' }}>
              <div className="lab">
                <b>深色封面</b>
                <small>当前页使用深色背景</small>
              </div>
              <button
                type="button"
                className={'switch' + (slide.dark ? ' on' : '')}
                role="switch"
                aria-checked={slide.dark}
                aria-label="深色封面"
                onClick={() => updateSlide({ dark: !slide.dark })}
              />
            </div>
            <button type="button" className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} onClick={() => startPresent(false)}>
              <Icon name="play" size={14} />
              从当前页放映
            </button>
            <button type="button" className="btn btn-outline" style={{ width: '100%', marginTop: 8 }} onClick={() => startPresent(true)}>
              <Icon name="present" size={14} />
              从头全屏放映
            </button>
            <p style={{ fontSize: 11.5, color: 'var(--t3)', marginTop: 10, lineHeight: 1.6 }}>
              放映时可用 ← → 或空格切页，按 Esc 退出；演讲者备注不会显示在放映画面中。
            </p>
          </aside>
        </div>

        {presenting ? (
          <div className="present-overlay" role="dialog" aria-modal="true" aria-label="放映">
            <button type="button" className="present-close" onClick={exitPresent}>
              Esc 退出放映（{index + 1} / {slides.length}）
            </button>
            <div
              key={slide.id + '-present'}
              className={'slide-canvas' + (transition === 'fade' ? ' slide-fade' : '') + (animate ? ' anim-on' : '') + (slide.dark ? ' dark' : '')}
              style={!slide.dark ? { background: 'linear-gradient(135deg, rgba(43,108,246,.07), #fff)' } : undefined}
            >
              <h1>{slide.title}</h1>
              <p>{slide.body}</p>
              {slide.image ? <img className="slide-pic" src={slide.image} alt="幻灯片图片" /> : null}
            </div>
          </div>
        ) : null}
      </EditorShell>
      {renameDialog}
      {shareOpen ? <ShareDialog doc={doc ?? null} open={shareOpen} onClose={() => setShareOpen(false)} /> : null}
      <CommentsPanel open={commentsOpen} doc={doc ?? null} onClose={() => setCommentsOpen(false)} />
      {toast ? <div className="toast">{toast}</div> : null}
      <ExportToast notice={exportNotice} onClose={() => setExportNotice(null)} />
    </>
  );
}
