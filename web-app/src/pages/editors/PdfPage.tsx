import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorShell } from '../../components/editor/EditorShell';
import { RenameDialog, ShareDialog } from '../../components/DocDialogs';
import { Icon } from '../../components/Icon';
import { useCloudDoc } from '../../cloud/useCloudDoc';
import { useCloud } from '../../cloud/CloudContext';
import { convertBytes, exportFilename } from '../../cloud/content';
import { downloadBytes, formatBytes } from '../../lib/format';
import { errorMessage } from '../../services/api';

const CONVERTERS: Array<{ value: string; label: string; icon: string }> = [
  { value: 'docx', label: 'PDF 转 Word', icon: 'docWord' },
  { value: 'xlsx', label: 'PDF 转 Excel', icon: 'docSheet' },
  { value: 'pptx', label: 'PDF 转 PPT', icon: 'docPpt' },
  { value: 'txt', label: '提取文字 (.txt)', icon: 'searchDoc' },
  { value: 'md', label: '导出 Markdown', icon: 'notes' },
  { value: 'html', label: '导出 HTML', icon: 'globe' },
];

function mimeFor(format: string): string {
  if (format === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (format === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (format === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (format === 'txt' || format === 'md') return 'text/plain;charset=utf-8';
  if (format === 'html') return 'text/html;charset=utf-8';
  return 'application/octet-stream';
}

export function PdfPage() {
  const { id } = useParams();
  const { renameDoc } = useCloud();
  const { doc, phase, error, content, saveState, saveText, saveNow, reload } = useCloudDoc<Uint8Array>('pdf', id);
  const [format, setFormat] = useState('docx');
  const [busy, setBusy] = useState(false);
  const [convertError, setConvertError] = useState('');
  const [notice, setNotice] = useState('');
  const [renameOpen, setRenameOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');

  const bytes = content ?? new Uint8Array(0);

  useEffect(() => {
    if (phase !== 'ready' || !content || content.byteLength === 0) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(new Blob([content as unknown as BlobPart], { type: 'application/pdf' }));
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [phase, content]);

  const handleShare = async () => {
    if (shareBusy) return;
    setShareBusy(true);
    try {
      const saved = await saveNow();
      if (!saved) return;
      setShareOpen(true);
    } finally {
      setShareBusy(false);
    }
  };

  const startConvert = async () => {
    if (!doc || busy || phase !== 'ready') return;
    setBusy(true);
    setConvertError('');
    setNotice('');
    try {
      const result = await convertBytes('pdf', format, 'pdf', bytes);
      const outFormat = result.outputFormat || format;
      const filename = exportFilename(doc.name, outFormat);
      downloadBytes(result.bytes, filename, mimeFor(outFormat));
      setNotice('转换完成，已开始下载 ' + filename);
    } catch (convertFailure) {
      setConvertError(errorMessage(convertFailure));
    } finally {
      setBusy(false);
    }
  };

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
        type="pdf"
        docId={doc?.id}
        name={doc?.name ?? '正在加载文档…'}
        saved={phase === 'loading' ? '加载中…' : '未加载'}
        saveTone={phase === 'error' ? 'error' : 'busy'}
      >
        <div className="editor-state">
          {phase === 'loading' ? (
            <div className="cloud-state">
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在解密 PDF 文件…</b>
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
        type="pdf"
        docId={doc?.id}
        name={doc?.name ?? '未命名 PDF 文档'}
        saved={saveText}
        saveTone={saveState === 'error' ? 'error' : 'ok'}
        onRename={() => setRenameOpen(true)}
        onShare={() => void handleShare()}
        shareBusy={shareBusy}
        headerExtra={
          bytes.byteLength > 0 ? (
            <button className="btn btn-outline btn-sm" type="button" onClick={() => downloadBytes(bytes, doc?.filename || (doc?.name ?? 'document') + '.pdf', 'application/pdf')}>
              <Icon name="download" size={14} />
              下载 PDF
            </button>
          ) : null
        }
        statusLeft={
          <>
            <span>{formatBytes(bytes.byteLength)}</span>
            <span>只读预览</span>
          </>
        }
        statusRight={
          <>
            <span>浏览器原生 PDF 预览</span>
          </>
        }
      >
        <div className="pdf-body">
          <aside className="pdf-tools" aria-label="PDF 工具">
            <div className="wnav-sec" style={{ margin: '4px 6px 6px' }}>转换</div>
            {CONVERTERS.map((item) => (
              <button key={item.value} type="button" className={'pdf-tool' + (format === item.value ? ' active' : '')} onClick={() => { setFormat(item.value); setConvertError(''); }}>
                <Icon name={item.icon} size={17} />
                {item.label}
              </button>
            ))}
          </aside>

          <section className="pdf-stage">
            {bytes.byteLength === 0 ? (
              <div className="cloud-state" style={{ background: '#fff', borderRadius: 12 }}>
                <span className="cs-ic"><Icon name="docPdf" size={22} /></span>
                <b>此 PDF 暂无内容</b>
                <p>文件内容为空。可返回首页删除后重新导入 PDF 文件。</p>
              </div>
            ) : previewUrl ? (
              <iframe
                className="pdf-frame"
                src={previewUrl}
                title="PDF 预览"
                style={{ width: '100%', height: '100%', border: '1px solid var(--line)', borderRadius: 10, background: '#fff' }}
              />
            ) : (
              <div className="cloud-state">
                <span className="cloud-spin" aria-hidden="true" />
                <b>正在准备预览…</b>
              </div>
            )}
          </section>

          <aside className="pdf-side">
            <h3>转换设置</h3>
            <div className="field">
              <label htmlFor="pdf-format">输出格式</label>
              <select id="pdf-format" value={format} onChange={(e) => { setFormat(e.target.value); setConvertError(''); }}>
                {CONVERTERS.map((item) => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
            <p style={{ fontSize: 11.5, color: 'var(--t3)', lineHeight: 1.6, marginBottom: 10 }}>
              单文件不超过 20 MiB，同一账号同一时间仅可执行一个转换任务。
            </p>
            {convertError ? (
              <div className="form-error" role="alert">
                {convertError}
                <div style={{ marginTop: 4, color: 'var(--t3)' }}>当前服务端转换校验暂不支持以 PDF 作为输入格式，请等待后端开放 PDF 转换能力。</div>
              </div>
            ) : null}
            {notice ? <div className="form-notice" role="status">{notice}</div> : null}
            <button className="btn btn-primary" type="button" style={{ width: '100%', marginTop: 4 }} onClick={() => void startConvert()} disabled={busy || bytes.byteLength === 0}>
              {busy ? '转换中…' : '开始转换'}
            </button>
          </aside>
        </div>
      </EditorShell>
      {renameDialog}
      {shareOpen ? <ShareDialog doc={doc ?? null} open={shareOpen} onClose={() => setShareOpen(false)} /> : null}
    </>
  );
}