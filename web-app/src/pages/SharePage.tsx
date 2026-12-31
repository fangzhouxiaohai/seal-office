import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { apiFetch, apiJson, errorMessage } from '../services/api';
import { unseal, utf8Text } from '../lib/crypto';
import { downloadBytes, fileExtension, formatDateTime } from '../lib/format';
import { parseShareToken, payloadKeyLength, unwrapShareFileKey } from '../share/share';
import { parseSheetBytes, parseSlidesBytes, sanitizeHtml } from '../cloud/content';
import type { SheetData, SlideData } from '../cloud/content';
import { evaluateSheet, sheetBounds } from '../lib/sheet';
import { columnName } from '../cloud/content';

interface Landing {
  id: string;
  requiresCode: boolean;
  expiresAt: number | null;
  downloads: number;
}

type FetchPhase = 'idle' | 'working' | 'ready' | 'error';

interface ShareFile {
  bytes: Uint8Array;
  name: string;
  mime: string;
  previewUrl: string | null;
  previewText: string | null;
  previewHtml: string | null;
  previewSheet: SheetData | null;
  previewSlides: SlideData | null;
}

function mimeForName(name: string): string {
  const ext = fileExtension(name);
  if (ext === 'pdf' || ext === 'spdf') return 'application/pdf';
  if (ext === 'html' || ext === 'htm' || ext === 'sldoc' || ext === 'sealdoc') return 'text/html';
  if (ext === 'json' || ext === 'slxls' || ext === 'slppt' || ext === 'sealsheet' || ext === 'sealshow') return 'application/json';
  if (ext === 'txt' || ext === 'md') return 'text/plain';
  return 'application/octet-stream';
}

function ShareSheetPreview({ data }: { data: SheetData }) {
  const sheet = data.sheets[Math.max(0, Math.min(data.sheets.length - 1, data.activeSheet))] ?? data.sheets[0];
  const computed = useMemo(() => evaluateSheet(sheet ?? { cells: {} }), [sheet]);
  if (!sheet) return null;
  const bounds = sheetBounds(sheet.cells);
  const maxRow = Math.min(Math.max(1, bounds.maxRow, 1), 60);
  const maxCol = Math.min(Math.max(1, bounds.maxCol + 1, 1), 16);
  const rows = Array.from({ length: maxRow }, (_, i) => i + 1);
  const cols = Array.from({ length: maxCol }, (_, i) => i);
  return (
    <div className="share-sheet-wrap">
      <div className="share-preview-label">{sheet.name}（公式已计算）</div>
      <div className="share-sheet-scroll">
        <table className="share-sheet">
          <thead>
            <tr>
              <th className="corner" />
              {cols.map((c) => <th key={c}>{columnName(c)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <th>{r}</th>
                {cols.map((c) => {
                  const key = columnName(c) + r;
                  const value = computed.values[key] ?? '';
                  const isEmpty = !sheet.cells[key] && value === '';
                  if (isEmpty) return <td key={key} />;
                  return <td key={key} className={String(value).startsWith('#') ? 'err' : ''}>{value}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ShareSlidesPreview({ data }: { data: SlideData }) {
  return (
    <div className="share-slides">
      {data.slides.map((slide, index) => (
        <section key={slide.id} className={'share-slide' + (slide.dark ? ' dark' : '')}>
          <small>{index + 1} / {data.slides.length}</small>
          <h3>{slide.title || '未命名幻灯片'}</h3>
          {slide.body ? <p>{slide.body}</p> : null}
          {slide.image ? <img src={slide.image} alt="幻灯片图片" /> : null}
        </section>
      ))}
    </div>
  );
}

export function SharePage() {
  const { token = '' } = useParams();
  const parsed = useMemo(() => {
    try { return { ok: true as const, value: parseShareToken(token) }; }
    catch (parseError) { return { ok: false as const, error: errorMessage(parseError) }; }
  }, [token]);

  const [landing, setLanding] = useState<Landing | null>(null);
  const [metaError, setMetaError] = useState('');
  const [metaLoading, setMetaLoading] = useState(true);
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<FetchPhase>('idle');
  const [error, setError] = useState('');
  const [file, setFile] = useState<ShareFile | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!parsed.ok) {
      setMetaLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const info = await apiJson<Landing>('/share-links/' + parsed.value.id, { auth: false, skipAuthRedirect: true });
        if (!cancelled) setLanding(info);
      } catch (loadError) {
        if (!cancelled) setMetaError(errorMessage(loadError));
      } finally {
        if (!cancelled) setMetaLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [parsed]);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  if (!parsed.ok) {
    return (
      <div className="share-page">
        <div className="share-card">
          <span className="cs-ic"><Icon name="lock" size={22} /></span>
          <h1>分享链接不可用</h1>
          <p>{parsed.error}，请向分享者重新获取链接。</p>
          <Link className="btn btn-primary" to="/home">返回我的文档</Link>
        </div>
      </div>
    );
  }

  const { value } = parsed;
  const needsCode = landing?.requiresCode ?? payloadKeyLength(value.payload) === 60;

  const fetchFile = async () => {
    if (phase === 'working') return;
    if (needsCode && !/^\d{4,8}$/.test(code.trim())) {
      setError('请输入 4–8 位数字访问码');
      setPhase('error');
      return;
    }
    setPhase('working');
    setError('');
    try {
      const inputCode = code.trim();
      if (needsCode) {
        await apiJson('/share-links/' + value.id + '/verify', {
          method: 'POST',
          body: { code: inputCode },
          auth: false,
          skipAuthRedirect: true,
        });
      }
      const fileKey = await unwrapShareFileKey(value.payload, value.id, inputCode);
      const headers: Record<string, string> = { 'X-Seal-Access': value.access };
      if (needsCode) headers['X-Seal-Code'] = inputCode;
      const response = await apiFetch('/share-links/' + value.id + '/content', {
        headers,
        auth: false,
        skipAuthRedirect: true,
        timeoutMs: 120000,
      });
      const raw = new Uint8Array(await response.arrayBuffer());
      const plain = await unseal(fileKey, raw, 'seal-data:' + value.payload.i);
      const name = value.payload.n || '海豹办公文件';
      const mime = mimeForName(name);
      const ext = fileExtension(name);
      let previewUrl: string | null = null;
      let previewText: string | null = null;
      let previewHtml: string | null = null;
      let previewSheet: SheetData | null = null;
      let previewSlides: SlideData | null = null;
      if (ext === 'pdf' || ext === 'spdf') {
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrl = URL.createObjectURL(new Blob([plain as unknown as BlobPart], { type: 'application/pdf' }));
        previewUrlRef.current = previewUrl;
      } else if (['html', 'htm', 'sldoc', 'sealdoc'].includes(ext)) {
        previewHtml = sanitizeHtml(utf8Text(plain));
      } else if (['slxls', 'sealsheet'].includes(ext)) {
        previewSheet = parseSheetBytes(plain);
      } else if (['slppt', 'sealshow'].includes(ext)) {
        previewSlides = parseSlidesBytes(plain, name);
      } else if (ext === 'json') {
        let parsedJson: { sheets?: unknown; slides?: unknown } | null = null;
        try { parsedJson = JSON.parse(utf8Text(plain)); } catch { parsedJson = null; }
        if (parsedJson && Array.isArray(parsedJson.slides)) previewSlides = parseSlidesBytes(plain, name);
        else previewSheet = parseSheetBytes(plain);
      } else if (ext === 'txt' || ext === 'md') {
        previewText = utf8Text(plain).slice(0, 20000);
      } else {
        previewText = utf8Text(plain).slice(0, 20000);
      }
      setFile({ bytes: plain, name, mime, previewUrl, previewText, previewHtml, previewSheet, previewSlides });
      setPhase('ready');
      setLanding((prev) => (prev ? { ...prev, downloads: prev.downloads + 1 } : prev));
    } catch (fetchError) {
      setError(errorMessage(fetchError));
      setPhase('error');
    }
  };

  const hasPreview = Boolean(file && (file.previewUrl || file.previewHtml !== null || file.previewText !== null || file.previewSheet || file.previewSlides));

  return (
    <div className="share-page">
      <header className="share-top">
        <Link className="wbrand" to="/home">
          <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" />
          <b>海豹办公</b>
          <span>| 安全分享</span>
        </Link>
        <Link className="btn btn-outline btn-sm" to="/home">返回我的文档</Link>
      </header>

      <main className="share-card">
        {metaLoading ? (
          <>
            <span className="cloud-spin" aria-hidden="true" />
            <h1>正在确认分享链接…</h1>
            <p>请稍候，正在向服务器核对有效期。</p>
          </>
        ) : metaError ? (
          <>
            <span className="cs-ic"><Icon name="lock" size={22} /></span>
            <h1>链接不可用</h1>
            <p>{metaError}</p>
            <Link className="btn btn-primary" to="/home">返回我的文档</Link>
          </>
        ) : (
          <>
            <span className="cs-ic"><Icon name="share" size={22} /></span>
            <h1 className="share-name">{value.payload.n || '未命名文件'}</h1>
            <p className="share-meta">
              {landing?.expiresAt ? '有效期至 ' + formatDateTime(landing.expiresAt) : '此链接长期有效'}
              {' · '}已下载 {landing?.downloads ?? 0} 次
              {' · '}仅查看
              {' · '}端到端加密
            </p>
            <p className="share-desc">文件内容在你的浏览器中解密，服务器只保存密文，无法读取文件内容、文件名或访问码。在线预览已过滤脚本，仅用于查看。</p>

            {file ? (
              <>
                <div className="share-file-info">
                  <Icon name="doc" size={18} />
                  <div>
                    <b>{file.name}</b>
                    <small>{Math.max(1, Math.round(file.bytes.byteLength / 1024))} KB · 已解密，可安全下载</small>
                  </div>
                </div>
                {file.previewUrl ? (
                  <iframe className="share-preview" src={file.previewUrl} title="PDF 预览" />
                ) : file.previewHtml !== null ? (
                  <div className="share-doc" dangerouslySetInnerHTML={{ __html: file.previewHtml }} />
                ) : file.previewSheet ? (
                  <ShareSheetPreview data={file.previewSheet} />
                ) : file.previewSlides ? (
                  <ShareSlidesPreview data={file.previewSlides} />
                ) : null}
                {file.previewText !== null ? <pre className="share-preview-text">{file.previewText}</pre> : null}
                {!hasPreview ? <p className="single-meta">此文件类型暂不支持在线预览，可直接下载后查看。</p> : null}
                <div className="share-actions">
                  <button className="btn btn-primary" type="button" onClick={() => downloadBytes(file.bytes, file.name, file.mime)}>
                    <Icon name="download" size={15} />
                    下载文件
                  </button>
                </div>
              </>
            ) : needsCode && landing && !landing.requiresCode ? (
              <div className="form-error">链接中的文件密钥已加密，但服务器未标记访问码，请向分享者重新获取链接。</div>
            ) : (
              <>
                {needsCode ? (
                  <label className="field share-code-field">
                    <span>访问码</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      placeholder="请输入 4–8 位数字访问码"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      onKeyDown={(e) => { if (e.key === 'Enter') void fetchFile(); }}
                    />
                  </label>
                ) : null}
                {error ? <div className="form-error" role="alert">{error}</div> : null}
                <button className="btn btn-primary share-primary" type="button" onClick={() => void fetchFile()} disabled={phase === 'working'}>
                  {phase === 'working' ? '正在解密…' : needsCode ? '验证并解密文件' : '在线预览并下载'}
                </button>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
