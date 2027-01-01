import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { downloadBytes, formatBytes } from '../lib/format';

export interface ExportNotice {
  filename: string;
  bytes: Uint8Array;
  mime: string;
}

interface DirEntryHandle {
  kind: 'file' | 'directory';
  name: string;
}

interface DirHandle {
  name: string;
  values: () => AsyncIterable<DirEntryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: Uint8Array) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

type DirectoryPicker = (options?: { mode?: 'read' | 'readwrite' }) => Promise<DirHandle>;

function getDirectoryPicker(): DirectoryPicker | null {
  if (typeof window === 'undefined') return null;
  const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  return typeof picker === 'function' ? picker : null;
}

function describePickerError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'AbortError') return '';
  if (name === 'SecurityError') return '浏览器不允许当前页面访问该目录，请直接在弹窗中授权目录。';
  if (name === 'NotAllowedError') return '未获得目录写入权限，请重新选择并允许写入。';
  if (name === 'NotFoundError') return '所选目录已不存在，请重新选择。';
  return '无法向该目录写入文件，请重新选择目录，或使用浏览器默认下载目录。';
}

function ExportNoticeToast({ notice, onClose }: { notice: ExportNotice; onClose: () => void }) {
  const [open, setOpen] = useState(false);
  const [dirName, setDirName] = useState('');
  const [entries, setEntries] = useState<DirEntryHandle[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const supported = Boolean(getDirectoryPicker());

  useEffect(() => {
    setOpen(false);
    setDirName('');
    setEntries([]);
    setStatus('');
    setError('');
    setBusy(false);
  }, [notice.filename, notice.bytes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const writeToDir = async (dir: DirHandle) => {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const fileHandle = await dir.getFileHandle(notice.filename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(notice.bytes);
      await writable.close();
      const list: DirEntryHandle[] = [];
      for await (const entry of dir.values()) list.push({ kind: entry.kind, name: entry.name });
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
        if (a.name === notice.filename) return -1;
        if (b.name === notice.filename) return 1;
        return a.name.localeCompare(b.name, 'zh-CN');
      });
      setDirName(dir.name);
      setEntries(list);
      setStatus('已把「' + notice.filename + '」写入所选目录');
    } catch (writeError) {
      const message = describePickerError(writeError);
      setError(message || '已取消选择目录');
    } finally {
      setBusy(false);
    }
  };

  const chooseDirectory = async () => {
    const picker = getDirectoryPicker();
    if (!picker) {
      setError('当前浏览器不支持选择保存目录');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const dir = await picker({ mode: 'readwrite' });
      await writeToDir(dir);
    } catch (pickError) {
      const message = describePickerError(pickError);
      if (message) setError(message);
      setBusy(false);
    }
  };

  const openLocation = () => {
    setOpen(true);
    setError('');
    if (supported) void chooseDirectory();
  };

  const redownload = () => {
    downloadBytes(notice.bytes, notice.filename, notice.mime);
    setStatus('已再次下载，文件会保存到浏览器默认下载目录');
  };

  return (
    <>
      <div className="export-toast" role="status" aria-live="polite">
        <span className="export-toast-ic"><Icon name="check" size={15} /></span>
        <div className="export-toast-main">
          <b>已导出 {notice.filename}</b>
          <small>{formatBytes(notice.bytes.byteLength)} · 已开始下载</small>
        </div>
        <div className="export-toast-actions">
          <button type="button" className="btn btn-outline btn-sm" onClick={openLocation}>
            <Icon name="folderOpen" size={13} />
            打开所在目录
          </button>
          <button type="button" className="export-toast-close" onClick={onClose} aria-label="关闭导出提示">
            <Icon name="close" size={14} />
          </button>
        </div>
      </div>

      {open ? (
        <div className="mask export-loc-mask" role="dialog" aria-modal="true" aria-label="导出所在目录" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="modal export-loc-modal">
            <div className="modal-head">
              <h2>已导出文件</h2>
              <button className="x" type="button" onClick={() => setOpen(false)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              <div className="export-loc-file">
                <span className="export-loc-ic"><Icon name="doc" size={18} /></span>
                <div>
                  <b>{notice.filename}</b>
                  <small>{formatBytes(notice.bytes.byteLength)} · 浏览器默认下载目录中已保存一份</small>
                </div>
                <button type="button" className="btn btn-outline btn-sm" onClick={redownload}>
                  <Icon name="download" size={13} />
                  再次下载
                </button>
              </div>

              {supported ? (
                <>
                  <p className="export-loc-desc">浏览器不能直接唤起系统文件夹窗口，但可以指定一个目录：选择后会把文件另存一份到该目录，并在这里列出目录中的实际文件。</p>
                  {error ? <div className="form-error" role="alert">{error}</div> : null}
                  {status ? <div className="form-notice" role="status">{status}</div> : null}
                  {dirName ? (
                    <div className="export-loc-browser">
                      <div className="export-loc-dirhead">
                        <span><Icon name="folderOpen" size={15} /> {dirName}</span>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void chooseDirectory()} disabled={busy}>
                          {busy ? '正在读取…' : '重新选择目录'}
                        </button>
                      </div>
                      {entries.length === 0 ? (
                        <p className="single-meta">目录中暂无可显示的文件</p>
                      ) : (
                        <ul className="export-loc-list">
                          {entries.map((entry) => (
                            <li key={entry.kind + ':' + entry.name} className={entry.name === notice.filename ? 'exported' : ''}>
                              <Icon name={entry.kind === 'directory' ? 'folder' : 'doc'} size={14} />
                              <span>{entry.name}</span>
                              {entry.name === notice.filename ? <em>刚刚导出</em> : null}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <div className="export-loc-actions">
                      <button type="button" className="btn btn-primary" onClick={() => void chooseDirectory()} disabled={busy}>
                        <Icon name="folderOpen" size={14} />
                        {busy ? '等待选择目录…' : '选择保存目录并查看文件'}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="export-loc-note" role="note">
                    <b>当前浏览器无法直接打开系统文件夹</b>
                    <span>导出的文件保存在浏览器的默认下载目录（通常是系统的「下载」文件夹）。你可以在浏览器的下载记录中点击「在访达中显示」或「在文件夹中显示」来定位文件。</span>
                  </div>
                  {status ? <div className="form-notice" role="status">{status}</div> : null}
                  <div className="export-loc-actions">
                    <button type="button" className="btn btn-primary" onClick={redownload}>
                      <Icon name="download" size={14} />
                      再次下载
                    </button>
                  </div>
                </>
              )}
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function ExportToast({ notice, onClose }: { notice: ExportNotice | null; onClose: () => void }) {
  if (!notice) return null;
  return <ExportNoticeToast notice={notice} onClose={onClose} />;
}
