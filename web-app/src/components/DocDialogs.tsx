import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { CloudDoc } from '../cloud/content';
import type { SharePermission } from '../share/share';
import { useCloud } from '../cloud/CloudContext';
import { apiJson, errorMessage } from '../services/api';
import { formatDateTime } from '../lib/format';
import { Icon } from './Icon';

interface ShareLinkRow {
  id: string;
  nodeId: string;
  expiresAt: number | null;
  expired: boolean;
  requiresCode: boolean;
  permission?: SharePermission;
  downloads: number;
  created: number;
}

const EXPIRY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '永久有效' },
  { value: '1', label: '1 天' },
  { value: '3', label: '3 天' },
  { value: '7', label: '7 天' },
  { value: '30', label: '30 天' },
];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const input = document.createElement('textarea');
      input.value = text;
      input.style.position = 'fixed';
      input.style.opacity = '0';
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand('copy');
      input.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function ShareQr({ value }: { value: string }) {
  const model = useMemo(() => {
    try {
      const qr = qrcode(0, 'M');
      qr.addData(value);
      qr.make();
      const count = qr.getModuleCount();
      let d = '';
      for (let row = 0; row < count; row += 1) {
        for (let col = 0; col < count; col += 1) {
          if (qr.isDark(row, col)) d += 'M' + col + ',' + row + 'h1v1h-1z';
        }
      }
      return { count, d };
    } catch {
      return null;
    }
  }, [value]);
  if (!model || !model.d) return null;
  return (
    <div className="share-qr">
      <div className="share-qr-box">
        <svg viewBox={'0 0 ' + model.count + ' ' + model.count} role="img" aria-label="分享链接二维码" shapeRendering="crispEdges">
          <rect width={model.count} height={model.count} fill="#fff" />
          <path d={model.d} fill="#111827" />
        </svg>
      </div>
      <small>扫码或复制链接发送给对方（打开需先登录海豹办公）</small>
    </div>
  );
}

export function ShareDialog({ doc, open, onClose }: { doc: CloudDoc | null; open: boolean; onClose: () => void }) {
  const { createShareLink, revokeShareLink } = useCloud();
  const [expiry, setExpiry] = useState('');
  const [code, setCode] = useState('');
  const [permission, setPermission] = useState<SharePermission>('ro');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [links, setLinks] = useState<ShareLinkRow[]>([]);
  const [createdUrls, setCreatedUrls] = useState<Record<string, string>>({});
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [revokingId, setRevokingId] = useState('');

  const loadLinks = async (nodeId: string) => {
    setLoadingLinks(true);
    try {
      const data = await apiJson<{ items: ShareLinkRow[] }>('/share-links');
      setLinks((data.items || []).filter((item) => item.nodeId === nodeId && !item.expired));
    } catch {
      setLinks([]);
    } finally {
      setLoadingLinks(false);
    }
  };

  useEffect(() => {
    if (!open || !doc) return;
    setError('');
    setNotice('');
    setExpiry('');
    setCode('');
    setPermission('ro');
    void loadLinks(doc.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open || !doc) return null;

  const create = async () => {
    if (busy) return;
    if (code && !/^\d{4,8}$/.test(code.trim())) {
      setError('访问码须为 4–8 位数字');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await createShareLink(doc, { expiryDays: expiry ? Number(expiry) : null, code: code.trim() || undefined, permission });
      setCreatedUrls((prev) => ({ ...prev, [result.id]: result.url }));
      setNotice('分享链接已生成，复制后发送给对方');
      setCode('');
      await loadLinks(doc.id);
    } catch (createError) {
      setError(errorMessage(createError));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (url: string) => {
    const ok = await copyText(url);
    setNotice(ok ? '已复制到剪贴板' : '复制失败，请手动选中链接复制');
  };

  const revoke = async (id: string) => {
    if (revokingId) return;
    setRevokingId(id);
    try {
      await revokeShareLink(id);
      setLinks((prev) => prev.filter((item) => item.id !== id));
      setCreatedUrls((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setNotice('分享链接已取消');
    } catch (revokeError) {
      setError(errorMessage(revokeError));
    } finally {
      setRevokingId('');
    }
  };

  const latestUrl = Object.entries(createdUrls).map(([id, url]) => ({ id, url })).find((entry) => links.some((l) => l.id === entry.id))?.url;

  return (
    <div className="mask" role="dialog" aria-modal="true" aria-label="分享文档" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal modal-md">
        <div className="modal-head">
          <h2>分享「{doc.name}」</h2>
          <button className="x" type="button" onClick={onClose} disabled={busy} aria-label="关闭"><Icon name="close" size={17} /></button>
        </div>
        <div className="modal-body">
          <p className="single-meta">链接采用端到端加密：文件密钥只放在链接片段中，服务器仅保存带链接凭证校验的密文。收到链接的人需要先登录海豹办公，链接打开的是最近一次已保存的内容。</p>
          <div className="share-perm-note" role="note">
            <b>{permission === 'rw' ? '权限：可编辑' : '权限：仅查看'}</b>
            <span>
              {permission === 'rw'
                ? '获得链接的人登录后可在线预览，并可下载当前已保存的内容、转存为自己的副本进行编辑，不会修改原文档。'
                : '获得链接的人登录后仅可在线预览当前已保存的内容，不能下载或编辑原文档。'}
              设置了访问码时需输入访问码，验证通过后本机会记住，无需重复输入；文件所有者打开自己的链接无需访问码。链接到期或被取消后立即失效。
            </span>
          </div>
          {error ? <div className="form-error" role="alert">{error}</div> : null}
          {notice ? <div className="form-notice" role="status">{notice}</div> : null}
          <div className="share-perm-field">
            <span>分享权限</span>
            <div className="share-perm-pick" role="radiogroup" aria-label="分享权限">
              <button
                type="button"
                role="radio"
                aria-checked={permission === 'ro'}
                className={'share-perm-opt' + (permission === 'ro' ? ' active' : '')}
                onClick={() => setPermission('ro')}
              >
                仅查看
                <small>只可在线预览，不可下载和编辑</small>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={permission === 'rw'}
                className={'share-perm-opt' + (permission === 'rw' ? ' active' : '')}
                onClick={() => setPermission('rw')}
              >
                可编辑
                <small>可下载，并可转存为自己的文件编辑</small>
              </button>
            </div>
          </div>
          <div className="share-form-row">
            <label className="field">
              <span>有效期</span>
              <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                {EXPIRY_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>访问码（可选，4–8 位数字）</span>
              <input value={code} inputMode="numeric" maxLength={8} placeholder="不设置则无需访问码" onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} />
            </label>
          </div>
          <button className="btn btn-primary" type="button" onClick={() => void create()} disabled={busy}>
            {busy ? '生成中…' : '生成分享链接'}
          </button>

          {latestUrl ? (
            <>
              <div className="share-url">
                <input readOnly value={latestUrl} aria-label="新生成的分享链接" onFocus={(e) => e.currentTarget.select()} />
                <button className="btn btn-outline btn-sm" type="button" onClick={() => void copy(latestUrl)}>复制链接</button>
              </div>
              <ShareQr value={latestUrl} />
            </>
          ) : null}

          <div className="share-list-title">已生成的有效链接</div>
          {loadingLinks ? (
            <p className="single-meta">正在加载…</p>
          ) : links.length === 0 ? (
            <p className="single-meta">暂无有效链接</p>
          ) : (
            <div className="share-list">
              {links.map((link) => (
                <div key={link.id} className="share-item">
                  <div className="share-item-main">
                    <b>{link.requiresCode ? '需要访问码' : '公开链接'} · {link.permission === 'rw' ? '可编辑' : '仅查看'}</b>
                    <small>
                      创建于 {formatDateTime(link.created)} · {link.expiresAt ? '有效期至 ' + formatDateTime(link.expiresAt) : '永久有效'} · 已下载 {link.downloads} 次
                    </small>
                  </div>
                  {createdUrls[link.id] ? (
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => void copy(createdUrls[link.id])}>复制</button>
                  ) : null}
                  <button className="btn btn-ghost btn-sm share-revoke" type="button" onClick={() => void revoke(link.id)} disabled={revokingId === link.id}>
                    {revokingId === link.id ? '取消中…' : '取消'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="modal-foot">
          <span className="sp" />
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>关闭</button>
        </div>
      </div>
    </div>
  );
}

export function RenameDialog({
  open, initial, onClose, onSubmit,
}: {
  open: boolean;
  initial: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setValue(initial);
      setError('');
    }
  }, [open, initial]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const submit = async () => {
    if (busy) return;
    const name = value.trim();
    if (!name) { setError('名称不能为空'); return; }
    if (name.length > 120) { setError('名称不能超过 120 个字符'); return; }
    setBusy(true);
    setError('');
    try {
      await onSubmit(name);
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mask" role="dialog" aria-modal="true" aria-label="重命名文档" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal modal-sm">
        <div className="modal-head">
          <h2>重命名</h2>
          <button className="x" type="button" onClick={onClose} disabled={busy} aria-label="关闭"><Icon name="close" size={17} /></button>
        </div>
        <div className="modal-body">
          {error ? <div className="form-error">{error}</div> : null}
          <label className="field">
            <span>文档名称</span>
            <input
              autoFocus
              value={value}
              maxLength={120}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
            />
          </label>
        </div>
        <div className="modal-foot">
          <span className="sp" />
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={busy}>取消</button>
          <button className="btn btn-primary" type="button" onClick={() => void submit()} disabled={busy}>{busy ? '保存中…' : '保存'}</button>
        </div>
      </div>
    </div>
  );
}