import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { NewDocDialog } from '../components/NewDocDialog';
import { Sidebar } from '../components/Sidebar';
import { DocBadge } from '../components/DocBadge';
import { Icon } from '../components/Icon';
import { DOC_META } from '../data/docMeta';
import { useCloud, buildNewContent } from '../cloud/CloudContext';
import { DOC_EXTENSIONS, mimeForType } from '../cloud/content';
import type { CloudDoc } from '../cloud/content';
import { errorMessage } from '../services/api';
import { timeGroup, formatTime, downloadBytes } from '../lib/format';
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

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: 'updated', label: '按修改时间' },
  { value: 'name', label: '按名称' },
  { value: 'size', label: '按大小' },
  { value: 'type', label: '按类型' },
];

const TYPE_ORDER: Record<string, number> = { word: 0, sheet: 1, ppt: 2, pdf: 3 };
const GROUPS: Array<ReturnType<typeof timeGroup>> = ['今天', '昨天', '近 7 天', '更早'];
const OPEN_COUNTS_KEY = 'seal-web-open-counts';

type SortKey = 'updated' | 'name' | 'size' | 'type';

function isSpaceKey(value: string | null): value is SpaceKey {
  return value !== null && value in SPACE_TITLES;
}

function docTags(doc: CloudDoc): string[] {
  const raw = doc.meta.tags;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

function parseTagInput(value: string): string[] {
  return Array.from(new Set(value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)))
    .slice(0, 12)
    .map((item) => item.slice(0, 20));
}

function defaultSortDir(key: SortKey): 'asc' | 'desc' {
  return key === 'updated' || key === 'size' ? 'desc' : 'asc';
}

function inSpace(doc: CloudDoc, space: SpaceKey, openCounts: Record<string, { count: number; last: number }>): boolean {
  switch (space) {
    case 'trash': return doc.deleted > 0;
    case 'starred': return doc.starred;
    case 'shared': return doc.meta.shared === true;
    case 'team': return doc.meta.team === true;
    case 'knowledge': return doc.kind === 'knowledge';
    case 'device': return doc.meta.device === true;
    case 'recently': return (openCounts[doc.id]?.count ?? 0) > 0 || doc.meta.frequent === true;
    case 'tags': return docTags(doc).length > 0 || doc.tagIds.length > 0 || Boolean(doc.meta.category);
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
  const {
    status, error, docs, usage, quota, unlock, enableSpace, createDoc, createFolder, duplicateDoc, moveDocs,
    batchTrash, batchRestore, batchDestroy, importFile, readContent, updateMeta, toggleStar, renameDoc, trashDoc, restoreDoc, destroyDoc,
  } = useCloud();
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
  const [sortKey, setSortKey] = useState<SortKey>('updated');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderError, setFolderError] = useState('');
  const [folderBusy, setFolderBusy] = useState(false);
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  const [moveTarget, setMoveTarget] = useState('');
  const [moveError, setMoveError] = useState('');
  const [moveBusy, setMoveBusy] = useState(false);
  const [tagIds, setTagIds] = useState<string[] | null>(null);
  const [tagValue, setTagValue] = useState('');
  const [tagError, setTagError] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [downloadingId, setDownloadingId] = useState('');
  const [openCounts, setOpenCounts] = useState<Record<string, { count: number; last: number }>>(() => {
    try {
      const raw = localStorage.getItem(OPEN_COUNTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, { count: number; last: number }>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch { /* 忽略本地记录损坏 */ }
    return {};
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const rawSpace = params.get('space');
  const space: SpaceKey = isSpaceKey(rawSpace) ? rawSpace : 'recent';
  const q = (params.get('q') ?? '').trim();
  const folderParam = params.get('folder');
  const folderSpaces = space === 'recent' || space === 'cloud';
  const currentFolder = folderSpaces && folderParam && docs.some((d) => d.id === folderParam && d.isFolder && d.deleted === 0) ? folderParam : null;

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 2600);
  };

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    try { localStorage.setItem(OPEN_COUNTS_KEY, JSON.stringify(openCounts)); } catch { /* 存储不可用时忽略 */ }
  }, [openCounts]);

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

  useEffect(() => {
    setSelectedIds(new Set());
  }, [space, currentFolder]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const ids = new Set(docs.map((doc) => doc.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (ids.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [docs]);

  const counts = useMemo(() => {
    const active = docs.filter((d) => d.deleted === 0);
    const result: Partial<Record<SpaceKey, number>> = {};
    (Object.keys(SPACE_TITLES) as SpaceKey[]).forEach((key) => {
      if (key === 'recent') result[key] = active.length;
      else result[key] = key === 'trash' ? docs.filter((d) => d.deleted > 0).length : active.filter((d) => inSpace(d, key, openCounts)).length;
    });
    return result;
  }, [docs, openCounts]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    docs.forEach((doc) => {
      if (doc.deleted > 0) return;
      docTags(doc).forEach((tag) => set.add(tag));
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [docs]);

  useEffect(() => {
    if (tagFilter && !allTags.includes(tagFilter)) setTagFilter('');
  }, [allTags, tagFilter]);

  const folderChain = useMemo(() => {
    const chain: CloudDoc[] = [];
    let current = docs.find((doc) => doc.id === currentFolder);
    const guard = new Set<string>();
    while (current && !guard.has(current.id)) {
      guard.add(current.id);
      chain.unshift(current);
      const parentId = current.parent;
      current = parentId ? docs.find((doc) => doc.id === parentId) : undefined;
    }
    return chain;
  }, [docs, currentFolder]);

  const filtered = useMemo(() => {
    const list = docs.filter((doc) => {
      if (space === 'trash') {
        if (doc.deleted === 0) return false;
      } else {
        if (doc.deleted > 0) return false;
        if (!inSpace(doc, space, openCounts)) return false;
      }
      if (folderSpaces) {
        if ((doc.parent ?? null) !== currentFolder) return false;
      }
      if (typeFilter !== 'all') {
        if (doc.isFolder) return false;
        if (doc.docType !== typeFilter) return false;
      }
      if (tagFilter && !docTags(doc).includes(tagFilter)) return false;
      if (q) {
        const haystack = [doc.name, doc.filename, doc.meta.description, doc.meta.category, doc.meta.text, doc.meta.sourceFormat, docTags(doc).join(' ')]
          .filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(q.toLowerCase())) return false;
      }
      return true;
    });
    list.sort((a, b) => {
      if (folderSpaces && Boolean(a.isFolder) !== Boolean(b.isFolder)) return a.isFolder ? -1 : 1;
      let cmp = 0;
      if (sortKey === 'updated') {
        if (space === 'recently') {
          const la = openCounts[a.id]?.last ?? 0;
          const lb = openCounts[b.id]?.last ?? 0;
          if (la !== lb) cmp = la - lb;
        }
        if (cmp === 0) cmp = a.updated - b.updated;
      } else if (sortKey === 'name') {
        cmp = a.name.localeCompare(b.name, 'zh-CN');
      } else if (sortKey === 'size') {
        cmp = (Number(a.bytes) || 0) - (Number(b.bytes) || 0);
      } else {
        cmp = (TYPE_ORDER[a.docType] ?? 9) - (TYPE_ORDER[b.docType] ?? 9);
        if (cmp === 0) cmp = a.name.localeCompare(b.name, 'zh-CN');
      }
      if (cmp === 0) cmp = b.updated - a.updated;
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [docs, space, openCounts, folderSpaces, currentFolder, typeFilter, tagFilter, q, sortKey, sortDir]);

  const folderUrl = (folderId: string | null) => {
    const base = space === 'cloud' ? '/home?space=cloud' : '/home';
    if (!folderId) return base;
    return base + (base.includes('?') ? '&' : '?') + 'folder=' + encodeURIComponent(folderId);
  };

  const goSpace = (next: SpaceKey) => {
    setSidebarOpen(false);
    setTypeFilter('all');
    setTagFilter('');
    navigate(next === 'recent' ? '/home' : '/home?space=' + next);
  };

  const recordOpen = (docId: string) => {
    setOpenCounts((prev) => {
      const current = prev[docId] ?? { count: 0, last: 0 };
      return { ...prev, [docId]: { count: current.count + 1, last: Date.now() } };
    });
  };

  const openDoc = (doc: CloudDoc) => {
    if (doc.isFolder) {
      navigate(folderUrl(doc.id));
      return;
    }
    recordOpen(doc.id);
    if (doc.docType === 'word' || doc.docType === 'sheet' || doc.docType === 'ppt' || doc.docType === 'pdf') {
      navigate(DOC_META[doc.docType].route + '/' + doc.id);
    }
  };

  const handleCreate = async (type: DocType) => {
    if (busyType) return;
    setBusyType(type);
    try {
      const doc = await createDoc(type, {
        parent: folderSpaces ? currentFolder : null,
        content: buildNewContent(type, DOC_META[type].newName),
      });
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
        parent: folderSpaces ? currentFolder : null,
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
      let doc = await importFile(file);
      if (folderSpaces && currentFolder) {
        await moveDocs([doc.id], currentFolder);
        doc = { ...doc, parent: currentFolder };
      }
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

  const submitFolder = async () => {
    if (folderBusy) return;
    const name = folderName.trim();
    if (!name) { setFolderError('文件夹名称不能为空'); return; }
    if (name.length > 120) { setFolderError('文件夹名称不能超过 120 个字符'); return; }
    setFolderBusy(true);
    setFolderError('');
    try {
      await createFolder(name, folderSpaces ? currentFolder : null);
      setFolderDialogOpen(false);
      setFolderName('');
      showToast('已新建文件夹');
    } catch (createError) {
      setFolderError(errorMessage(createError));
    } finally {
      setFolderBusy(false);
    }
  };

  const downloadDoc = async (doc: CloudDoc) => {
    if (doc.isFolder || downloadingId) return;
    setDownloadingId(doc.id);
    try {
      const bytes = await readContent(doc);
      const ext = DOC_EXTENSIONS[doc.docType as keyof typeof DOC_EXTENSIONS] || 'bin';
      const filename = doc.name + '.' + ext;
      downloadBytes(bytes, filename, mimeForType(doc.docType));
      showToast('已下载 ' + filename);
    } catch (downloadError) {
      showToast(errorMessage(downloadError));
    } finally {
      setDownloadingId('');
    }
  };

  const folderOptions = useMemo(() => {
    if (!moveIds) return [];
    const moving = new Set(moveIds);
    const map = new Map(docs.map((doc) => [doc.id, doc]));
    const pathLabel = (id: string) => {
      const parts: string[] = [];
      let current = map.get(id);
      const guard = new Set<string>();
      while (current && !guard.has(current.id)) {
        guard.add(current.id);
        parts.unshift(current.name);
        current = current.parent ? map.get(current.parent) : undefined;
      }
      return parts.join(' / ');
    };
    const hasMovingAncestor = (doc: CloudDoc) => {
      let current = doc;
      const guard = new Set<string>();
      while (current.parent && !guard.has(current.id)) {
        guard.add(current.id);
        if (moving.has(current.parent)) return true;
        const parent = map.get(current.parent);
        if (!parent) break;
        current = parent;
      }
      return false;
    };
    return docs
      .filter((doc) => doc.isFolder && doc.deleted === 0 && !moving.has(doc.id) && !hasMovingAncestor(doc))
      .map((doc) => ({ id: doc.id, label: pathLabel(doc.id) || doc.name }));
  }, [docs, moveIds]);

  const openMoveDialog = (ids: string[]) => {
    if (ids.length === 0) return;
    const first = docs.find((doc) => doc.id === ids[0]);
    setMoveTarget(first?.parent ?? '');
    setMoveError('');
    setMoveIds(ids);
  };

  const submitMove = async () => {
    if (!moveIds || moveBusy) return;
    setMoveBusy(true);
    setMoveError('');
    try {
      await moveDocs(moveIds, moveTarget || null);
      const count = moveIds.length;
      setMoveIds(null);
      setSelectedIds(new Set());
      showToast('已移动 ' + count + ' 个项目');
    } catch (moveFailure) {
      setMoveError(errorMessage(moveFailure));
    } finally {
      setMoveBusy(false);
    }
  };

  const openTagDialog = (ids: string[]) => {
    if (ids.length === 0) return;
    setTagError('');
    if (ids.length === 1) {
      const target = docs.find((doc) => doc.id === ids[0]);
      setTagValue(target ? docTags(target).join(', ') : '');
    } else {
      setTagValue('');
    }
    setTagIds(ids);
  };

  const submitTags = async () => {
    if (!tagIds || tagBusy) return;
    const tags = parseTagInput(tagValue);
    setTagBusy(true);
    setTagError('');
    try {
      for (const id of tagIds) {
        const target = docs.find((doc) => doc.id === id);
        if (!target) continue;
        await updateMeta(target, { tags });
      }
      const count = tagIds.length;
      setTagIds(null);
      setSelectedIds(new Set());
      showToast('已更新 ' + count + ' 个文档的标签');
    } catch (tagFailure) {
      setTagError(errorMessage(tagFailure));
    } finally {
      setTagBusy(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = filtered.length > 0 && filtered.every((doc) => selectedIds.has(doc.id));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((doc) => doc.id)));
    }
  };

  const runBatch = async (kind: 'trash' | 'restore' | 'destroy') => {
    if (batchBusy || selectedIds.size === 0) return;
    const ids = Array.from(selectedIds);
    if (kind === 'trash' && !window.confirm('确定将选中的 ' + ids.length + ' 个项目移到回收站吗？')) return;
    if (kind === 'destroy' && !window.confirm('彻底删除选中的 ' + ids.length + ' 个项目？删除后无法恢复，分享链接也会同时失效。')) return;
    setBatchBusy(true);
    try {
      if (kind === 'trash') await batchTrash(ids);
      else if (kind === 'restore') await batchRestore(ids);
      else await batchDestroy(ids);
      setSelectedIds(new Set());
      showToast(kind === 'trash' ? '已移到回收站' : kind === 'restore' ? '已恢复到原位置' : '已彻底删除');
    } catch (batchError) {
      showToast(errorMessage(batchError));
    } finally {
      setBatchBusy(false);
    }
  };

  const toggleStarSafe = (doc: CloudDoc) => {
    void toggleStar(doc).catch((starError) => showToast(errorMessage(starError)));
  };

  const renderRow = (doc: CloudDoc) => {
    const tags = docTags(doc);
    const parentFolder = doc.parent ? docs.find((item) => item.id === doc.parent) : undefined;
    const loc = doc.isFolder
      ? '文件夹'
      : space === 'recently'
        ? '已打开 ' + (openCounts[doc.id]?.count ?? 0) + ' 次'
        : tags.length > 0
          ? tags.slice(0, 2).map((tag) => '#' + tag).join(' ') + (tags.length > 2 ? ' +' + (tags.length - 2) : '')
          : parentFolder
            ? parentFolder.name
            : (doc.meta.category ? String(doc.meta.category) : '我的云文档');
    return (
      <div
        key={doc.id}
        className={'docrow' + (selectedIds.has(doc.id) ? ' selected' : '')}
        role="button"
        tabIndex={0}
        onClick={() => openDoc(doc)}
        onKeyDown={(e) => { if (e.key === 'Enter') openDoc(doc); }}
      >
        <label className="doc-check" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={selectedIds.has(doc.id)}
            onChange={() => toggleSelect(doc.id)}
            aria-label={'选择 ' + doc.name}
          />
        </label>
        {doc.isFolder ? (
          <span className="folder-ic"><Icon name="folderOpen" size={20} /></span>
        ) : (
          <DocBadge type={doc.docType} />
        )}
        <span className="dname">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{doc.name}</span>
          {doc.meta.imported ? <small>导入</small> : null}
        </span>
        <span className="dloc">{loc}</span>
        <span className="downer">{doc.deleted > 0 ? '回收站' : '我'}</span>
        <span className="dtime">{formatTime(doc.updated)}</span>
        {doc.deleted === 0 && !doc.isFolder ? (
          <button
            type="button"
            className={'star-btn' + (doc.starred ? ' on' : '')}
            onClick={(e) => {
              e.stopPropagation();
              toggleStarSafe(doc);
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
            setMenu({ doc, x: Math.min(rect.right, window.innerWidth - 180), y: Math.min(rect.bottom + 4, window.innerHeight - 360) });
          }}
        >
          <Icon name="more" size={16} />
        </button>
      </div>
    );
  };

  const batchBar = selectedIds.size > 0 ? (
    <div className="batch-bar" role="region" aria-label="批量操作">
      <span>已选择 <b>{selectedIds.size}</b> 项</span>
      <button type="button" className="btn btn-ghost btn-sm" onClick={toggleSelectAll} disabled={filtered.length === 0}>
        {allSelected ? '取消全选' : '全选'}
      </button>
      <span className="sp" />
      {space === 'trash' ? (
        <>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void runBatch('restore')} disabled={batchBusy}>恢复</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void runBatch('destroy')} disabled={batchBusy}>彻底删除</button>
        </>
      ) : (
        <>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => openMoveDialog(Array.from(selectedIds))}>移动到…</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => openTagDialog(Array.from(selectedIds))}>加标签</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => void runBatch('trash')} disabled={batchBusy}>删除</button>
        </>
      )}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelectedIds(new Set())} aria-label="取消选择">取消选择</button>
    </div>
  ) : null;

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
          <b>
            {space === 'trash'
              ? '回收站是空的'
              : q || tagFilter || typeFilter !== 'all'
                ? '没有找到匹配的文档'
                : currentFolder
                  ? '这个文件夹还是空的'
                  : '这里还没有文档'}
          </b>
          {space === 'trash'
            ? '删除的文档会暂存在这里，可恢复或彻底删除'
            : q || tagFilter || typeFilter !== 'all'
              ? '没有找到匹配的文档，换个关键词或筛选条件试试'
              : currentFolder
                ? '点击右上角“新建”创建文档，或把现有文档移动到这里'
                : '点击左侧“新建”创建第一份文档，或从本地导入文件'}
        </div>
      );
    }
    if (!folderSpaces && sortKey === 'updated') {
      return GROUPS.map((group) => {
        const rows = filtered.filter((d) => timeGroup(d.updated) === group);
        if (rows.length === 0) return null;
        return (
          <section key={group}>
            <div className="wgroup-title">{group}</div>
            {rows.map(renderRow)}
          </section>
        );
      });
    }
    return (
      <section>
        {folderSpaces && folderChain.length > 0 ? (
          <div className="wgroup-title">{currentFolder ? '当前文件夹' : '全部项目'}</div>
        ) : null}
        {filtered.map(renderRow)}
      </section>
    );
  };

  const menuDoc = menu?.doc;
  const menuTags = menuDoc ? docTags(menuDoc) : [];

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
              {filtered.length} 个项目
            </span>
            <div className="right">
              {folderSpaces ? (
                <button className="btn btn-outline btn-sm" type="button" onClick={() => { setFolderError(''); setFolderName(''); setFolderDialogOpen(true); }} disabled={status === 'locked'}>
                  <Icon name="folder" size={14} />
                  新建文件夹
                </button>
              ) : null}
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
            <span className="wf-sort-wrap">
              <Icon name="sort" size={15} />
              <select
                className="wf-sort"
                value={sortKey}
                aria-label="排序方式"
                onChange={(e) => {
                  const next = e.target.value as SortKey;
                  setSortKey(next);
                  setSortDir(defaultSortDir(next));
                }}
              >
                {SORT_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select>
            </span>
            <button
              type="button"
              className="wfilter strong"
              onClick={() => setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))}
              title={sortDir === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'}
              aria-label={sortDir === 'asc' ? '升序，点击切换为降序' : '降序，点击切换为升序'}
            >
              <Icon name={sortDir === 'asc' ? 'chevRight' : 'chevDown'} size={13} style={sortDir === 'asc' ? { transform: 'rotate(-90deg)' } : undefined} />
              {sortDir === 'asc' ? '升序' : '降序'}
            </button>
          </div>

          {allTags.length > 0 ? (
            <div className="wfilters tag-filters" aria-label="标签筛选">
              <button type="button" className={'tag-chip' + (tagFilter === '' ? ' active' : '')} onClick={() => setTagFilter('')}>全部标签</button>
              {allTags.map((tag) => (
                <button key={tag} type="button" className={'tag-chip' + (tagFilter === tag ? ' active' : '')} onClick={() => setTagFilter(tagFilter === tag ? '' : tag)}>
                  #{tag}
                </button>
              ))}
            </div>
          ) : null}

          {folderSpaces ? (
            <nav className="crumb" aria-label="文件夹路径">
              <button type="button" onClick={() => navigate(folderUrl(null))} className={currentFolder ? '' : 'current'}>
                <Icon name="folderOpen" size={14} />
                我的云文档
              </button>
              {folderChain.map((folder, index) => (
                <span key={folder.id} className="crumb-seg">
                  <Icon name="chevRight" size={12} />
                  <button
                    type="button"
                    className={index === folderChain.length - 1 ? 'current' : ''}
                    onClick={() => navigate(folderUrl(folder.id))}
                  >
                    {folder.name}
                  </button>
                </span>
              ))}
            </nav>
          ) : null}
        </div>

        <div className="wpanel-body">
          {batchBar}
          {renderBody()}
        </div>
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

      {menu && menuDoc ? (
        <div className="docmenu" style={{ left: menu.x, top: menu.y, transform: 'translateX(-100%)' }} onClick={(e) => e.stopPropagation()}>
          {menuDoc.deleted === 0 ? (
            <>
              <button type="button" onClick={() => { setMenu(null); openDoc(menuDoc); }}>
                <Icon name="open" size={15} /> 打开
              </button>
              <button type="button" onClick={() => { setRenameValue(menuDoc.name); setRenameError(''); setRenaming(menuDoc); setMenu(null); }}>
                <Icon name="pen" size={15} /> 重命名
              </button>
              {!menuDoc.isFolder ? (
                <button type="button" onClick={() => { openTagDialog([menuDoc.id]); setMenu(null); }}>
                  <Icon name="tag" size={15} /> {menuTags.length > 0 ? '编辑标签' : '添加标签'}
                </button>
              ) : null}
              {!menuDoc.isFolder ? (
                <button type="button" onClick={() => { setMenu(null); void duplicateDoc(menuDoc).then(() => showToast('已创建副本')).catch((dupError) => showToast(errorMessage(dupError))); }}>
                  <Icon name="copy" size={15} /> 创建副本
                </button>
              ) : null}
              <button type="button" onClick={() => { openMoveDialog([menuDoc.id]); setMenu(null); }}>
                <Icon name="folderOpen" size={15} /> 移动到…
              </button>
              {!menuDoc.isFolder ? (
                <button type="button" onClick={() => { setMenu(null); void downloadDoc(menuDoc); }}>
                  <Icon name="download" size={15} /> {downloadingId === menuDoc.id ? '下载中…' : '下载文件'}
                </button>
              ) : null}
              {!menuDoc.isFolder ? (
                <button type="button" onClick={() => { toggleStarSafe(menuDoc); setMenu(null); }}>
                  <Icon name={menuDoc.starred ? 'star' : 'starFill'} size={15} /> {menuDoc.starred ? '取消星标' : '设为星标'}
                </button>
              ) : null}
              <div className="sep" />
              <button type="button" className="danger" onClick={() => { setConfirmTrash(menuDoc); setMenu(null); }}>
                <Icon name="trash" size={15} /> 移到回收站
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => { void restoreDoc(menuDoc).then(() => showToast('已恢复')).catch((restoreError) => showToast(errorMessage(restoreError))); setMenu(null); }}>
                <Icon name="undo" size={15} /> 恢复文档
              </button>
              <button type="button" className="danger" onClick={() => { setConfirmDestroy(menuDoc); setMenu(null); }}>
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

      {folderDialogOpen ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="新建文件夹" onMouseDown={(e) => e.target === e.currentTarget && !folderBusy && setFolderDialogOpen(false)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>新建文件夹</h2>
              <button className="x" type="button" onClick={() => setFolderDialogOpen(false)} disabled={folderBusy} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              {folderError ? <div className="form-error">{folderError}</div> : null}
              <label className="field">
                <span>文件夹名称</span>
                <input
                  autoFocus
                  value={folderName}
                  maxLength={120}
                  placeholder="例如：项目资料"
                  onChange={(e) => setFolderName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void submitFolder(); }}
                />
              </label>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setFolderDialogOpen(false)} disabled={folderBusy}>取消</button>
              <button className="btn btn-primary" type="button" onClick={() => void submitFolder()} disabled={folderBusy}>{folderBusy ? '创建中…' : '创建'}</button>
            </div>
          </div>
        </div>
      ) : null}

      {moveIds ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="移动项目" onMouseDown={(e) => e.target === e.currentTarget && !moveBusy && setMoveIds(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>移动到文件夹</h2>
              <button className="x" type="button" onClick={() => setMoveIds(null)} disabled={moveBusy} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              {moveError ? <div className="form-error">{moveError}</div> : null}
              <p className="single-meta">将 {moveIds.length} 个项目移动到：</p>
              <label className="field">
                <span>目标文件夹</span>
                <select value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
                  <option value="">我的云文档（根目录）</option>
                  {folderOptions.map((folder) => <option key={folder.id} value={folder.id}>{folder.label}</option>)}
                </select>
              </label>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setMoveIds(null)} disabled={moveBusy}>取消</button>
              <button className="btn btn-primary" type="button" onClick={() => void submitMove()} disabled={moveBusy}>{moveBusy ? '移动中…' : '移动'}</button>
            </div>
          </div>
        </div>
      ) : null}

      {tagIds ? (
        <div className="mask" role="dialog" aria-modal="true" aria-label="编辑标签" onMouseDown={(e) => e.target === e.currentTarget && !tagBusy && setTagIds(null)}>
          <div className="modal modal-sm">
            <div className="modal-head">
              <h2>{tagIds.length > 1 ? '批量添加标签' : '编辑标签'}</h2>
              <button className="x" type="button" onClick={() => setTagIds(null)} disabled={tagBusy} aria-label="关闭"><Icon name="close" size={17} /></button>
            </div>
            <div className="modal-body">
              {tagError ? <div className="form-error">{tagError}</div> : null}
              {tagIds.length > 1 ? <p className="single-meta">将用下方标签覆盖这 {tagIds.length} 个文档原有的标签；留空则清除标签。</p> : null}
              <label className="field">
                <span>标签（用逗号分隔，最多 12 个）</span>
                <input
                  autoFocus
                  value={tagValue}
                  maxLength={240}
                  placeholder="例如：工作, 重要"
                  onChange={(e) => setTagValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void submitTags(); }}
                />
              </label>
              <p className="single-meta" style={{ marginBottom: 0 }}>标签会保存在加密文档 meta 中并同步，不经过服务器明文。</p>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-ghost" type="button" onClick={() => setTagIds(null)} disabled={tagBusy}>取消</button>
              <button className="btn btn-primary" type="button" onClick={() => void submitTags()} disabled={tagBusy}>{tagBusy ? '保存中…' : '保存'}</button>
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
