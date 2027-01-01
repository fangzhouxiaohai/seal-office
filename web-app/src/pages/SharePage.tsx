import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useCloud } from '../cloud/CloudContext';
import { apiFetch, apiJson, errorMessage } from '../services/api';
import { unseal, utf8Text } from '../lib/crypto';
import { downloadBytes, fileExtension, formatDateTime, stripExtension } from '../lib/format';
import { parseShareToken, payloadKeyLength, unwrapShareFileKey } from '../share/share';
import type { ShareDocKind, SharePayload, SharePermission } from '../share/share';
import { DOC_META } from '../data/docMeta';
import { parseSheetBytes, parseSlidesBytes, sanitizeHtml, columnName } from '../cloud/content';
import type { CloudDoc, SheetData, SlideData } from '../cloud/content';
import { evaluateSheet, sheetBounds } from '../lib/sheet';

interface Landing {
  id: string;
  requiresCode: boolean;
  expiresAt: number | null;
  downloads: number;
  permission?: SharePermission;
}

type FetchPhase = 'idle' | 'working' | 'error' | 'ready';
type PreviewKind = ShareDocKind | 'text' | 'other';

interface ShareFile {
  bytes: Uint8Array;
  displayName: string;
  downloadName: string;
  mime: string;
  kind: PreviewKind;
  previewUrl: string | null;
  previewText: string | null;
  previewHtml: string | null;
  previewSheet: SheetData | null;
  previewSlides: SlideData | null;
}

const CODE_KEY_PREFIX = 'seal-share-access:';

function readSavedCode(id: string): string {
  try {
    return window.localStorage.getItem(CODE_KEY_PREFIX + id) || '';
  } catch {
    return '';
  }
}

function saveShareCode(id: string, code: string) {
  try {
    if (code) window.localStorage.setItem(CODE_KEY_PREFIX + id, code);
    else window.localStorage.removeItem(CODE_KEY_PREFIX + id);
  } catch {
    /* 浏览器禁用本地存储时忽略，仍可手动输入访问码 */
  }
}

function clearShareCode(id: string) {
  try {
    window.localStorage.removeItem(CODE_KEY_PREFIX + id);
  } catch {
    /* ignore */
  }
}

function resolveKind(payload: SharePayload, sourceExt: string, plain: Uint8Array): PreviewKind {
  if (payload.t) return payload.t;
  if (sourceExt === 'pdf' || sourceExt === 'spdf') return 'pdf';
  if (['html', 'htm', 'sldoc', 'sealdoc'].includes(sourceExt)) return 'word';
  if (['slxls', 'sealsheet'].includes(sourceExt)) return 'sheet';
  if (['slppt', 'sealshow'].includes(sourceExt)) return 'ppt';
  if (sourceExt === 'json') {
    try {
      const parsedJson = JSON.parse(utf8Text(plain)) as { sheets?: unknown; slides?: unknown };
      if (Array.isArray(parsedJson.slides)) return 'ppt';
      return 'sheet';
    } catch {
      return 'other';
    }
  }
  if (sourceExt === 'txt' || sourceExt === 'md') return 'text';
  return 'other';
}

function createShareFile(plain: Uint8Array, payload: SharePayload, kindHint?: ShareDocKind, filenameHint?: string): ShareFile {
  const sourceName = filenameHint || payload.f || payload.n || '未命名文件';
  const sourceExt = fileExtension(sourceName).toLowerCase();
  const kind: PreviewKind = kindHint || resolveKind(payload, sourceExt, plain);
  const displayName = stripExtension(payload.n || payload.f || sourceName) || '未命名文件';
  const fallbackExt = kind === 'pdf' ? 'pdf' : kind === 'word' ? 'html' : kind === 'sheet' || kind === 'ppt' ? 'json' : kind === 'text' ? 'txt' : '';
  let downloadName: string;
  if (filenameHint) downloadName = filenameHint;
  else if (payload.f) downloadName = payload.f;
  else {
    const rawName = payload.n || '未命名文件';
    downloadName = fileExtension(rawName) ? rawName : (fallbackExt ? rawName + '.' + fallbackExt : rawName);
  }
  const dlExt = fileExtension(downloadName).toLowerCase();
  let mime = 'application/octet-stream';
  if (kind === 'pdf' || dlExt === 'pdf' || dlExt === 'spdf') mime = 'application/pdf';
  else if (['html', 'htm', 'sldoc', 'sealdoc'].includes(dlExt)) mime = 'text/html;charset=utf-8';
  else if (dlExt === 'json') mime = 'application/json';
  else if (dlExt === 'txt' || dlExt === 'md') mime = 'text/plain;charset=utf-8';

  let previewUrl: string | null = null;
  let previewText: string | null = null;
  let previewHtml: string | null = null;
  let previewSheet: SheetData | null = null;
  let previewSlides: SlideData | null = null;

  if (kind === 'pdf') {
    previewUrl = URL.createObjectURL(new Blob([plain as unknown as BlobPart], { type: 'application/pdf' }));
  } else if (kind === 'sheet') {
    previewSheet = parseSheetBytes(plain);
  } else if (kind === 'ppt') {
    previewSlides = parseSlidesBytes(plain, displayName);
  } else if (kind === 'text') {
    previewText = utf8Text(plain).slice(0, 60000);
  } else if (kind === 'word') {
    const text = utf8Text(plain);
    if (/<[a-zA-Z][^>]*>|<\/[a-zA-Z]+>/.test(text)) previewHtml = sanitizeHtml(text);
    else previewText = text.slice(0, 60000);
  } else {
    previewText = utf8Text(plain).slice(0, 60000);
  }

  return { bytes: plain, displayName, downloadName, mime, kind, previewUrl, previewText, previewHtml, previewSheet, previewSlides };
}

function ShareSheetPreview({ data }: { data: SheetData }) {
  const initialTab = Math.max(0, Math.min(data.sheets.length - 1, data.activeSheet));
  const [tab, setTab] = useState(initialTab);
  useEffect(() => { setTab(Math.max(0, Math.min(data.sheets.length - 1, data.activeSheet))); }, [data]);
  const sheet = data.sheets[tab] ?? data.sheets[0] ?? { name: '工作表 1', cells: {} };
  const computed = useMemo(() => evaluateSheet(sheet), [sheet]);
  const bounds = sheetBounds(sheet.cells);
  const maxRow = Math.min(Math.max(1, bounds.maxRow, 1), 120);
  const maxCol = Math.min(Math.max(1, bounds.maxCol + 1, 1), 26);
  const rows = Array.from({ length: maxRow }, (_, i) => i + 1);
  const cols = Array.from({ length: maxCol }, (_, i) => i);
  return (
    <div className="share-sheet-wrap">
      {data.sheets.length > 1 ? (
        <div className="share-sheet-tabs" role="tablist" aria-label="工作表">
          {data.sheets.map((item, index) => (
            <button key={index} type="button" role="tab" aria-selected={index === tab} className={'share-sheet-tab' + (index === tab ? ' active' : '')} onClick={() => setTab(index)}>
              {item.name || '工作表 ' + (index + 1)}
            </button>
          ))}
        </div>
      ) : null}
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
          <small className="share-slide-no">{index + 1} / {data.slides.length}</small>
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
  const navigate = useNavigate();
  const { docs, status: cloudStatus, readContent, createDoc } = useCloud();
  const parsed = useMemo(() => {
    try { return { ok: true as const, value: parseShareToken(token) }; }
    catch (parseError) { return { ok: false as const, error: errorMessage(parseError) }; }
  }, [token]);

  const [landing, setLanding] = useState<Landing | null>(null);
  const [metaError, setMetaError] = useState('');
  const [metaMissing, setMetaMissing] = useState(false);
  const [metaLoading, setMetaLoading] = useState(true);
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<FetchPhase>('idle');
  const [error, setError] = useState('');
  const [file, setFile] = useState<ShareFile | null>(null);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState('');
  const previewUrlRef = useRef<string | null>(null);
  const autoStartedRef = useRef(false);
  const activeTokenRef = useRef(token);
  const fetchSeqRef = useRef(0);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  useEffect(() => {
    activeTokenRef.current = token;
    autoStartedRef.current = false;
    fetchSeqRef.current += 1;
    setLanding(null);
    setMetaError('');
    setMetaMissing(false);
    setMetaLoading(true);
    setCode('');
    setPhase('idle');
    setError('');
    setConverting(false);
    setConvertError('');
    setFile(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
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
        if (!cancelled) {
          const message = errorMessage(loadError);
          if (/已被删除/.test(message)) {
            setMetaMissing(true);
            setMetaError('分享的文件已被删除');
          } else {
            setMetaError(message);
          }
        }
      } finally {
        if (!cancelled) setMetaLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [parsed, token]);

  const applyFile = useCallback((plain: Uint8Array, kindHint?: ShareDocKind, filenameHint?: string) => {
    if (!parsed.ok) return;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    const built = createShareFile(plain, parsed.value.payload, kindHint, filenameHint);
    if (built.previewUrl) previewUrlRef.current = built.previewUrl;
    setFile(built);
  }, [parsed]);

  const fetchShare = useCallback(async (inputCode: string) => {
    if (!parsed.ok) return;
    const value = parsed.value;
    if (activeTokenRef.current !== token) return;
    const needs = landing?.requiresCode ?? payloadKeyLength(value.payload) === 60;
    if (needs && !/^\d{4,8}$/.test(inputCode)) {
      setError('请输入 4–8 位数字访问码');
      setPhase('error');
      return;
    }
    const seq = ++fetchSeqRef.current;
    setPhase('working');
    setError('');
    try {
      if (needs) {
        await apiJson('/share-links/' + value.id + '/verify', {
          method: 'POST',
          body: { code: inputCode },
          auth: false,
          skipAuthRedirect: true,
        });
      }
      const fileKey = await unwrapShareFileKey(value.payload, value.id, inputCode);
      const headers: Record<string, string> = { 'X-Seal-Access': value.access };
      if (needs) headers['X-Seal-Code'] = inputCode;
      const response = await apiFetch('/share-links/' + value.id + '/content', {
        headers,
        auth: false,
        skipAuthRedirect: true,
        timeoutMs: 120000,
      });
      const raw = new Uint8Array(await response.arrayBuffer());
      const plain = await unseal(fileKey, raw, 'seal-data:' + value.payload.i);
      if (seq !== fetchSeqRef.current || activeTokenRef.current !== token) return;
      applyFile(plain);
      if (needs) saveShareCode(value.id, inputCode);
      setPhase('ready');
      setLanding((prev) => (prev ? { ...prev, downloads: prev.downloads + 1 } : prev));
    } catch (fetchError) {
      if (seq !== fetchSeqRef.current || activeTokenRef.current !== token) return;
      const message = errorMessage(fetchError);
      if (/已被删除/.test(message)) {
        setFile(null);
        setMetaMissing(true);
        setMetaError('分享的文件已被删除');
        setPhase('idle');
        return;
      }
      if (needs) clearShareCode(value.id);
      setError(message);
      setPhase('error');
    }
  }, [parsed, landing, token, applyFile]);

  useEffect(() => {
    if (!parsed.ok || !landing || autoStartedRef.current) return;
    if (activeTokenRef.current !== token) return;
    if (metaLoading) return;
    // 等待云空间列表解密完成，才能判断当前登录账号是否就是文件所有者。
    if (cloudStatus === 'loading') return;
    const value = parsed.value;
    const ownDoc: CloudDoc | undefined = docs.find((d) => d.id === value.payload.i);
    if (ownDoc) {
      autoStartedRef.current = true;
      if (ownDoc.deleted > 0) {
        setMetaMissing(true);
        setMetaError('分享的文件已被删除');
        return;
      }
      const seq = ++fetchSeqRef.current;
      setPhase('working');
      setError('');
      const ownKind: ShareDocKind = ownDoc.docType === 'sheet' ? 'sheet' : ownDoc.docType === 'ppt' ? 'ppt' : ownDoc.docType === 'pdf' ? 'pdf' : 'word';
      readContent(ownDoc).then((plain) => {
        if (seq !== fetchSeqRef.current || activeTokenRef.current !== token) return;
        applyFile(plain, ownKind, ownDoc.filename || ownDoc.name);
        setPhase('ready');
      }).catch((loadError) => {
        if (seq !== fetchSeqRef.current || activeTokenRef.current !== token) return;
        const message = errorMessage(loadError);
        if (/已被删除|不存在/.test(message)) {
          setMetaMissing(true);
          setMetaError('分享的文件已被删除');
          setPhase('idle');
          return;
        }
        setError(message);
        setPhase('error');
      });
      return;
    }
    autoStartedRef.current = true;
    const needs = landing.requiresCode;
    if (needs) {
      const saved = readSavedCode(value.id);
      if (saved) {
        setCode(saved);
        void fetchShare(saved);
      }
    } else {
      void fetchShare('');
    }
  }, [parsed, landing, metaLoading, cloudStatus, docs, token, applyFile, fetchShare, readContent]);

  if (!parsed.ok) {
    return (
      <div className="share-viewer share-viewer-plain">
        <div className="share-gate">
          <span className="share-gate-ic bad"><Icon name="lock" size={22} /></span>
          <h1>分享链接不可用</h1>
          <p>{parsed.error}，请向分享者重新获取链接。</p>
          <Link className="btn btn-primary" to="/home">返回我的文档</Link>
        </div>
      </div>
    );
  }

  const { value } = parsed;
  const displayName = stripExtension(value.payload.n || value.payload.f || '') || '未命名文件';
  const needsCode = landing?.requiresCode ?? payloadKeyLength(value.payload) === 60;
  const metaType: 'word' | 'sheet' | 'ppt' | 'pdf' = file?.kind === 'pdf' ? 'pdf' : file?.kind === 'sheet' ? 'sheet' : file?.kind === 'ppt' ? 'ppt' : 'word';
  const docMeta = DOC_META[metaType];
  const permission: SharePermission = landing?.permission === 'rw' ? 'rw' : landing?.permission === 'ro' ? 'ro' : (value.payload.p === 'rw' ? 'rw' : 'ro');
  const canEdit = permission === 'rw';
  const ownDoc = file ? docs.find((d) => d.id === value.payload.i && d.deleted === 0) : undefined;
  const editorPath = (metaType === 'sheet' ? '/sheet/' : metaType === 'ppt' ? '/slide/' : metaType === 'pdf' ? '/pdf/' : '/doc/') + value.payload.i;

  useEffect(() => {
    document.title = (displayName || '分享文件') + ' - 海豹办公';
  }, [displayName]);

  const requestOpen = () => {
    if (phase === 'working') return;
    void fetchShare(needsCode ? code.trim() : '');
  };

  const convertToOwn = async () => {
    if (!file || !canEdit || converting) return;
    if (cloudStatus === 'loading') {
      setConvertError('云空间正在加载，请稍候重试');
      return;
    }
    setConverting(true);
    setConvertError('');
    try {
      const kind = file.kind;
      const name = (file.displayName || '未命名文档').trim() || '未命名文档';
      let copy: CloudDoc;
      if (kind === 'sheet') {
        copy = await createDoc('sheet', { name, content: parseSheetBytes(file.bytes), meta: { imported: true, sourceFormat: 'seal-share' } });
      } else if (kind === 'ppt') {
        copy = await createDoc('ppt', { name, content: parseSlidesBytes(file.bytes, name), meta: { imported: true, sourceFormat: 'seal-share' } });
      } else if (kind === 'pdf') {
        copy = await createDoc('pdf', { name, content: file.bytes, meta: { imported: true, sourceFormat: 'pdf', mime: 'application/pdf' } });
      } else {
        copy = await createDoc('word', { name, content: sanitizeHtml(utf8Text(file.bytes)), meta: { imported: true, sourceFormat: 'seal-share', mime: 'text/html' } });
      }
      navigate('/' + (copy.docType === 'sheet' ? 'sheet' : copy.docType === 'ppt' ? 'slide' : copy.docType === 'pdf' ? 'pdf' : 'doc') + '/' + copy.id);
    } catch (convertErr) {
      setConvertError(errorMessage(convertErr));
      setConverting(false);
    }
  };

  const renderBody = () => {
    if (metaLoading) {
      return (
        <div className="share-state">
          <span className="cloud-spin" aria-hidden="true" />
          <b>正在确认分享链接…</b>
          <p>请稍候，正在向服务器核对有效期与文件状态。</p>
        </div>
      );
    }
    if (metaMissing) {
      return (
        <div className="share-gate">
          <span className="share-gate-ic bad"><Icon name="help" size={22} /></span>
          <h1>文件不存在</h1>
          <p>分享的文件已被删除或不存在，请联系分享者重新分享。</p>
          <Link className="btn btn-primary" to="/home">返回我的文档</Link>
        </div>
      );
    }
    if (metaError) {
      return (
        <div className="share-gate">
          <span className="share-gate-ic bad"><Icon name="lock" size={22} /></span>
          <h1>链接不可用</h1>
          <p>{metaError}</p>
          <Link className="btn btn-primary" to="/home">返回我的文档</Link>
        </div>
      );
    }
    if (file) {
      return (
        <div className="share-doc-viewer">
          {file.previewUrl ? (
            <iframe className="share-pdf-frame" src={file.previewUrl} title={displayName} />
          ) : file.previewHtml !== null ? (
            <div className="share-doc-scroll">
              <article className="share-paper share-doc" dangerouslySetInnerHTML={{ __html: file.previewHtml }} />
            </div>
          ) : file.previewSheet ? (
            <ShareSheetPreview data={file.previewSheet} />
          ) : file.previewSlides ? (
            <div className="share-slides-scroll">
              <ShareSlidesPreview data={file.previewSlides} />
            </div>
          ) : file.previewText !== null ? (
            <div className="share-doc-scroll">
              <article className="share-paper share-plain"><pre>{file.previewText}</pre></article>
            </div>
          ) : (
            <div className="share-state">
              <span className="share-gate-ic"><Icon name="doc" size={22} /></span>
              <b>此文件类型暂不支持在线预览</b>
              <p>可直接下载后用本地应用打开。</p>
            </div>
          )}
        </div>
      );
    }
    if (phase === 'working') {
      return (
        <div className="share-state">
          <span className="cloud-spin" aria-hidden="true" />
          <b>正在打开文件…</b>
          <p>文件内容会在本机浏览器中解密，请稍候。</p>
        </div>
      );
    }
    return (
      <div className="share-gate">
        <span className="share-gate-ic" style={{ background: docMeta?.color, color: '#fff' }}>{docMeta?.badge ?? '文'}</span>
        <h1>{displayName}</h1>
        <p className="share-gate-meta">
          {landing?.expiresAt ? '有效期至 ' + formatDateTime(landing.expiresAt) : '此链接长期有效'}
          {' · '}已下载 {landing?.downloads ?? 0} 次
          {' · '}{canEdit ? '可编辑' : '仅查看'}
          {' · '}端到端加密
        </p>
        <p className="share-gate-desc">
          文件内容会在你的浏览器中解密，服务器只保存密文，无法读取文件内容、文件名或访问码。
          {canEdit ? '打开后可下载当前内容，或将其转存为自己的副本进行编辑。' : '在线预览已过滤脚本，仅用于查看，不提供下载或编辑。'}
        </p>
        {needsCode && landing && !landing.requiresCode ? (
          <div className="form-error">链接中的文件密钥已加密，但服务器未标记访问码，请向分享者重新获取链接。</div>
        ) : needsCode ? (
          <label className="field share-code-field">
            <span>访问码</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              placeholder="请输入分享者提供的访问码"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
              onKeyDown={(e) => { if (e.key === 'Enter') requestOpen(); }}
            />
          </label>
        ) : null}
        {error ? <div className="form-error" role="alert">{error}</div> : null}
        <button className="btn btn-primary share-primary" type="button" onClick={requestOpen}>
          {needsCode ? '打开文件' : '重新打开'}
        </button>
      </div>
    );
  };

  return (
    <div className="share-viewer">
      <header className="share-viewer-top">
        <div className="share-vbrand">
          <Link to="/home" className="share-logo" title="返回首页" aria-label="返回首页">
            <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" />
          </Link>
          <b>海豹办公</b>
          <span className="share-vtag">安全分享</span>
        </div>
        <div className="share-vtitle">
          {file ? (
            <span className="doc-ic" style={{ background: docMeta?.color }}>{docMeta?.badge}</span>
          ) : null}
          <b title={displayName}>{displayName}</b>
          {file ? <small>{Math.max(1, Math.round(file.bytes.byteLength / 1024))} KB · {canEdit ? '可编辑' : '仅查看'}</small> : null}
        </div>
        <div className="share-vactions">
          {file && canEdit ? (
            <button className="btn btn-outline btn-sm" type="button" onClick={() => downloadBytes(file.bytes, file.downloadName, file.mime)}>
              <Icon name="download" size={14} />
              下载文件
            </button>
          ) : null}
          {file ? (
            ownDoc ? (
              <Link className="btn btn-primary btn-sm" to={editorPath}>
                <Icon name="pen" size={14} />
                打开原文档
              </Link>
            ) : canEdit ? (
              <button className="btn btn-primary btn-sm" type="button" onClick={() => void convertToOwn()} disabled={converting}>
                <Icon name="pen" size={14} />
                {converting ? '正在转存…' : '转为我的文件并编辑'}
              </button>
            ) : null
          ) : null}
          <Link className="btn btn-outline btn-sm" to="/home">返回我的文档</Link>
        </div>
      </header>
      {convertError ? <div className="share-convert-error" role="alert">{convertError}</div> : null}
      <main className="share-stage">{renderBody()}</main>
    </div>
  );
}
