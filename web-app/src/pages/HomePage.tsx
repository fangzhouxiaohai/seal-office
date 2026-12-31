import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NewDocDialog } from '../components/NewDocDialog';
import { Sidebar } from '../components/Sidebar';
import { DocBadge } from '../components/DocBadge';
import { Icon } from '../components/Icon';
import { DOC_META } from '../data/docMeta';
import { useCloud, buildNewContent } from '../cloud/CloudContext';
import type { CloudDoc } from '../cloud/content';
import { errorMessage } from '../services/api';
import { timeGroup, formatTime } from '../lib/format';
import type { DocType, SpaceKey, TemplateItem } from '../types';

const SPACE_TITLES: Record<SpaceKey, string> = {
  recent: '最近',
  starred: '星标',
  shared: '共享',
  cloud: '我的云文档',
  team: '团队文档',
  knowledge: '知识库',
  device: '我的设备',
  recently: '常用',
  tags: '标签',
  trash: '回收站',
};

const TYPE_FILTERS: Array<{ value: 'all' | DocType; label: string }> = [
  { value: 'all', label: '全部类型' },
  { value: 'word', label: '文字' },
  { value: 'sheet', label: '表格' },
  { value: 'ppt', label: '演示' },
  { value: 'pdf', label: 'PDF' },
];

const GROUPS: Array<ReturnType<typeof timeGroup>> = ['今天', '昨天', '近 7 天', '更早'];

function isSpaceKey(value: string | null): value is SpaceKey {
  return value !== null && value in SPACE_TITLES;
}

function inSpace(doc: CloudDoc, space: SpaceKey): boolean {
  switch (space) {
    case 'trash': return doc.deleted > 0;
    case 'starred': return doc.starred;
    case 'shared': return doc.meta.shared === true;
    case 'team': return doc.meta.team === true;
    case 'knowledge': return doc.kind === 'knowledge';
    case 'device': return doc.meta.device === true;
    case 'recently': return doc.meta.frequent === true;
    case 'tags': return doc.tagIds.length > 0 || Boolean(doc.meta.category);
    default: return true;
  }
}

interface MenuState {
  doc: CloudDoc;
  x: number;
  y: number;
}

export function HomePage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { status, error, docs, usage, quota, unlock, enableSpace, createDoc, importFile, toggleStar, renameDoc, trashDoc, restoreDoc, destroyDoc } = useCloud();
  const [typeFilter, setTypeFilter] = useState<'all' | DocType>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [busyType, setBusyType] = useState('');
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [renaming, setRenaming] = useState<CloudDoc | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState('');
  const [confirmDestroy, setConfirmDestroy] = useState<CloudDoc | null>(null);
  const [confirmTrash, setConfirmTrash] = useState<CloudDoc | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [toast, setToast] = useState('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const rawSpace = params.get('space');
  const space: SpaceKey = isSpaceKey(rawSpace) ? rawSpace : 'recent';
  const q = (params.get('q') ?? '').trim();

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [menu]);

  const counts = useMemo(() => {
    const active = docs.filter((d) => d.deleted === 0);
    const result: Partial<Record<SpaceKey, number>> = {};
    (Object.keys(SPACE_TITLES) as SpaceKey[]).forEach((key) => {
      if (key === 'recent') result[key] = active.length;
      else result[key] = key === 'trash' ? docs.filter((d) => d.deleted > 0).length : active.filter((d) => inSpace(d, key)).length;
    });
    return result;
  }, [docs]);

  const filtered = useMemo(() => {
    return docs.filter((doc) => {
      if (space === 'trash') {
        if (doc.deleted === 0) return false;
      } else {
        if (doc.deleted > 0) return false;
        if (!inSpace(doc, space)) return false;
      }
      if (typeFilter !== 'all' && doc.docType !== typeFilter) return false;
      if (q) {
        const haystack = [doc.name, doc.filename, doc.meta.description, doc.meta.category, doc.meta.text, doc.meta.sourceFormat]
          .filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q.toLowerCase())) return false;
      }
      return true;
    }).sort((a, b) => b.updated - a.updated);
  }, [docs, space, typeFilter, q]);

  const goSpace = (next: SpaceKey) => {
    setSidebarOpen(false);
    setTypeFilter('all');
    navigate(next === 'recent' ? '/home' : '/home?space=' + next);
  };

  const openDoc = (doc: CloudDoc) => {
    if (doc.docType === 'word' || doc.docType === 'sheet' || doc.docType === 'ppt' || doc.docType === 'pdf') {
      navigate(DOC_META[doc.docType].route + '/' + doc.id);
    }
  };

  const handleCreate = async (type: DocType) => {
    if (busyType) return;
    setBusyType(type);
    try {
      const doc = await createDoc(type, { content: buildNewContent(type, DOC_META[type].newName) });
      setDialogOpen(false);
      openDoc(doc);
    } catch (createError) {
      showToast(errorMessage(createError));
    } finally {
      setBusyType('');
    }
  };

  const handleUseTemplate = async (tpl: TemplateItem) => {
    if (busyType) return;
    setBusyType('tpl-' + tpl.id);
    try {
      const doc = await createDoc(tpl.type, {
        name: tpl.title,
        content: buildNewContent(tpl.type, tpl.title, tpl.desc),
        meta: { template: tpl.id, category: tpl.category, description: tpl.desc },
      });
      setDialogOpen(false);
      openDoc(doc);
    } catch (createError) {
      showToast(errorMessage(createError));
    } finally {
      setBusyType('');
    }
  };

  const onImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || importing) return;
    if (file.size > 50 * 1024 * 1024) {
      showToast('文件超过 50 MB，暂不支持导入');
      return;
    }
    setImporting(true);
    setDialogOpen(false);
    try {
      const doc = await importFile(file);
      showToast('已导入「' + doc.name + '」');
      openDoc(doc);
    } catch (importError) {
      showToast(errorMessage(importError));
    } finally {
      setImporting(false);
    }
  };

  const submitRename = async () => {
    if (!renaming) return;
    const next = renameValue.trim();
    if (!next) {
      setRenameError('名称不能为空');
      return;
    }
    if (next.length > 120) {
      setRenameError('名称不能超过 120 个字符');
      return;
    }
    try {
      await renameDoc(renaming, next);
      setRenaming(null);
      showToast('已重命名');
    } catch (renameError) {
      setRenameError(errorMessage(renameError));
    }
  };

  const onEnable = async () => {
    if (enabling) return;
    setEnabling(true);
    try {
      await enableSpace();
      showToast('云空间已开通，密钥已在浏览器端生成');
    } catch (enableError) {
      showToast(errorMessage(enableError));
    } finally {
      setEnabling(false);
    }
  };

  const renderBody = () => {
    if (status === 'loading') {
      return (
        <div className="cloud-state">
          <span className="cloud-spin" aria-hidden="true" />
          <b>正在同步云文档…</b>
          <p>正在从服务器获取加密节点并在本地解密。</p>
        </div>
      );
    }
    if (status === 'locked') {
      return (
        <div className="cloud-state">
          <span className="cs-ic"><Icon name="shield" size={22} /></span>
          <b>云空间尚未开通</b>
          <p>开通后会在你的浏览器内生成加密密钥，文档内容加密后才会上传到服务器，服务器无法读取明文。</p>
          <button className="btn btn-primary" type="button" onClick={onEnable} disabled={enabling}>
            {enabling ? '开通中…' : '同意协议并开通云空间'}
          </button>
        </div>
      );
    }
    if (status === 'error') {
      return (
        <div className="cloud-state">
          <span className="cs-ic"><Icon name="cloud" size={22} /></span>
          <b>云文档加载失败</b>
          <p>{error || '请检查网络后重试'}</p>
          <button className="btn btn-outline" type="button" onClick={() => void unlock()}>重新加载</button>
        </div>
      );
    }
    if (filtered.length === 0) {
      return (
        <div className="wempty">
          <b>{space === 'trash' ? '回收站是空的' : q ? '没有找到匹配的文档' : '这里还没有文档'}</b>
          {space === 'trash'
            ? '删除的文档会暂存在这里，可恢复或彻底删除'
            : q
              ? '没有找到匹配的文档，换个关键词试试'
              : '点击左侧“新建”创建第一份文档，或从本地导入文件'}
        </div>
      );
    }
    return GROUPS.map((group) => {
      const rows = filtered.filter((d) => timeGroup(d.updated) === group);
      if (rows.length === 0) return null;
      return (
        <section key={group}>
          <div className="wgroup-title">{group}</div>
          {rows.map((doc) => (
            <div
              key={doc.id}
              className="docrow"
              role="button"
              tabIndex={0}
              onClick={() => openDoc(doc)}
              onKeyDown={(e) => e.key === 'Enter' && openDoc(doc)}
            >
              <DocBadge type={doc.docType} />
              <span className="dname">
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{doc.name}</span>
                {doc.meta.imported ? <small>导入</small> : null}
              </span>
              <span className="dloc">{doc.meta.category ? String(doc.meta.category) : '我的云文档'}</span>
              <span className="downer">{doc.deleted > 0 ? '回收站' : '我'}</span>
              <span className="dtime">{formatTime(doc.updated)}</span>
              {doc.deleted === 0 ? (
                <button
                  type="button"
                  className={'star-btn' + (doc.starred ? ' on' : '')}
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleStar(doc).catch((starError) => showToast(errorMessage(starError)));
                  }}
                  title={doc.starred ? '取消星标' : '设为星标'}
                  aria-label={doc.starred ? '取消星标' : '设为星标'}
                >
                  <Icon name={doc.starred ? 'starFill' : 'star'} size={15} />
                </button>
              ) : null}
              <button
                type="button"
                className="dots"
                aria-label="更多操作"
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setMenu({ doc, x: Math.min(rect.right, window.innerWidth - 170), y: Math.min(rect.bottom + 4, window.innerHeight - 260) });
                }}
              >
                <Icon name="more" size={16} />
              </button>
            </div>
          ))}
        </section>
      );
    });
  };

  return (
    <div className="wbody">
      {sidebarOpen ? <div className="side-backdrop show" onClick={() => setSidebarOpen(false)} /> : null}
      <Sidebar
        active={space}
        counts={counts}
        open={sidebarOpen}
        usage={usage}
        quota={quota}
        enabled={status !== 'locked'}
        onNavigate={goSpace}
        onNew={() => setDialogOpen(true)}
        onImport={() => fileRef.current?.click()}
        onTemplates={() => navigate('/templates')}
        onAi={() => navigate('/ai')}
      />
      <input
        ref={fileRef}
        type="file"
        hidden
        onChange={onImportChange}
        accept=".docx,.doc,.rtf,.odt,.wps,.txt,.md,.html,.htm,.xlsx,.xls,.csv,.tsv,.ods,.et,.pdf,.sldoc,.sealdoc,.slxls,.sealsheet,.spdf"
      />

      <main className="wpanel">
        <div className="wpanel-head">
          <div className="wtitle-row">
            <button className="wfilter mobile-only" type="button" onClick={() => setSidebarOpen(true)} aria-label="打开导航">
              <Icon name="grid" size={17} />
            </button>
            <h1>{SPACE_TITLES[space]}</h1>
            <span className="sub">
              {q ? '搜索 “' + q + '” · ' : ''}
              {filtered.length} 个文档
            </span>
            <div className="right">
              <button className="refresh" type="button" onClick={() => void unlock()} title="刷新" aria-label="刷新">
                <Icon name="refresh" size={16} />
              </button>
              <button className="btn btn-primary btn-sm" type="button" onClick={() => setDialogOpen(true)} disabled={status === 'locked'}>
                <Icon name="plus" size={15} />
                新建
              </button>
            </div>
          </div>

          <div className="wfilters">
            {TYPE_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={'wfilter' + (typeFilter === f.value ? ' active' : '')}
                onClick={() => setTypeFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
            <span className="sp" />
            {importing ? <span className="wfilter strong">正在导入…</span> : null}
            <span className="wfilter strong">
              <Icon name="sort" size={15} />
              按修改时间
            </span>
          </div>
        </div>

        <div className="wpanel-body">{renderBody()}</div>
      </main>

      <button className="ai-fab" type="button" onClick={() => navigate('/ai')} title="海豹 AI" aria-label="打开海豹 AI">
        <Icon name="sparkle" size={24} />
      </button>

      <NewDocDialog
        open={dialogOpen}
        busyType={busyType}
        onClose={() => setDialogOpen(false)}
        onCreate={handleCreate}
        onUseTemplate={handleUseTemplate}
        onImport={() => fileRef.current?.click()}
      />

      {menu ? (
        <div className="docmenu" style={{ left: menu.x, top: menu.y, transform: 'translateX(-100%)' }} onClick={(e) => e.stopPropagation()}>
          {menu.doc.deleted === 0 ? (
            <>
              <button type="button" onClick={() => { setMenu(null); openDoc(menu.doc); }}>
                <Icon name="open" size={15} /> 打开
              </button>
              <button type="button" onClick={() => { setRenameValue(menu.doc.name); setRenameError(''); setRenaming(menu.doc); setMenu(null); }}>
                <Icon name="pen" size={15} /> 重命名
              </button>
              <button type="button" onClick={() => { void toggleStar(menu.doc).catch((starError) => showToast(errorMessage(starError))); setMenu(null); }}>
                <Icon name={menu.doc.starred ? 'star' : 'starFill'} size={15} /> {menu.doc.starred ? '取消星标' : '设为星标'}
              </button>
              <div className="sep" />
              <button type="button" className="danger" onClick={() => { setConfirmTrash(menu.doc); setMenu(null); }}>
                <Icon name="trash" size={15} /> 移到回收站
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => { void restoreDoc(menu.doc).then(() => showToast('已恢复')).catch((restoreError) => showToast(errorMessage(restoreError))); setMenu(null); }}>
                <Icon name="undo" size={15} /> 恢复文档
              </button>
              <button type="button" className="danger" onClick={() => { setConfirmDestroy(menu.doc); setMenu(null); }}>
                <Icon name="trash" size={15} /> 彻底删除
              </button>
            </>
          )}
        </div>
      ) : null}

      {renaming ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="重命名文档" onMouseDown={(e) => e.target === e.currentTarget && setRenaming(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>重命名</h2>
              <button className="x" type="button" onClick={() => setRenaming(null)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              {renameError ? <div className="form-error">{renameError}</div> : null}
              <label className="field">
                <span>文档名称</span>
                <input
                  autoFocus
                  value={renameValue}
                  maxLength={120}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void submitRename(); }}
                />
              </label>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setRenaming(null)}>取消</button>
              <button className="btn btn-primary" type="button" onClick={() => void submitRename()}>保存</button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmTrash ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="移到回收站" onMouseDown={(e) => e.target === e.currentTarget && setConfirmTrash(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>移到回收站</h2>
              <button className="x" type="button" onClick={() => setConfirmTrash(null)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              <p className="single-meta">确定将「{confirmTrash.name}」移到回收站吗？之后可以在回收站恢复，或彻底删除。</p>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmTrash(null)}>取消</button>
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  const target = confirmTrash;
                  setConfirmTrash(null);
                  void trashDoc(target).then(() => showToast('已移到回收站')).catch((trashError) => showToast(errorMessage(trashError)));
                }}
              >
                移到回收站
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmDestroy ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="彻底删除" onMouseDown={(e) => e.target === e.currentTarget && setConfirmDestroy(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>彻底删除</h2>
              <button className="x" type="button" onClick={() => setConfirmDestroy(null)} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              <p className="single-meta">彻底删除后「{confirmDestroy.name}」及其服务端密文将无法恢复，分享链接也会同时失效。</p>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setConfirmDestroy(null)}>取消</button>
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  const target = confirmDestroy;
                  setConfirmDestroy(null);
                  void destroyDoc(target).then(() => showToast('已彻底删除')).catch((destroyError) => showToast(errorMessage(destroyError)));
                }}
              >
                彻底删除
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}