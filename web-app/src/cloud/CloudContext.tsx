import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import type { Account } from '../auth/AuthContext';
import { apiArrayBuffer, apiJson, errorMessage } from '../services/api';
import { fromBase64, randomBase64Url, randomBytes, randomId, seal, sha256Hex, toBase64, toBase64Url, unseal, utf8Bytes, utf8Text } from '../lib/crypto';
import { deriveShareWrapKey, encodeShareToken } from '../share/share';
import type { SharePermission } from '../share/share';
import { fileExtension, stripExtension } from '../lib/format';
import type { DocType } from '../types';
import {
  buildTemplateContent,
  convertBytes,
  defaultName,
  defaultSheetContent,
  defaultSlidesContent,
  emptySheet,
  inferDocType,
  markdownToHtml,
  mimeForType,
  parseCsv,
  parseSlidesBytes,
  parseSheetBytes,
  sanitizeHtml,
  serializeContent,
  textToHtml,
} from './content';
import type { CloudDoc, CloudMeta, DocContent } from './content';

export type CloudStatus = 'loading' | 'locked' | 'ready' | 'error';

interface RawNode {
  id: string;
  parent: string | null;
  kind: string;
  meta: string;
  version: number;
  deleted: number;
  updated: number;
  bytes?: number | null;
  created?: number | null;
  tagIds?: string[];
}

export interface CreateDocOptions {
  name?: string;
  filename?: string;
  content?: DocContent;
  parent?: string | null;
  kind?: string;
  meta?: Partial<CloudMeta>;
}

interface UploadTicket {
  id: string;
  offset: number;
  chunkSize: number;
}

interface CommitResult {
  id: string;
  version: number;
  used?: number;
}

export interface ShareLinkCreated {
  id: string;
  url: string;
  expiresAt: number | null;
  requiresCode: boolean;
  permission: SharePermission;
}

interface CloudContextValue {
  status: CloudStatus;
  error: string;
  docs: CloudDoc[];
  usage: number;
  quota: number;
  unlock: () => Promise<void>;
  enableSpace: () => Promise<void>;
  createDoc: (type: DocType, options?: CreateDocOptions) => Promise<CloudDoc>;
  createFolder: (name: string, parent?: string | null) => Promise<CloudDoc>;
  duplicateDoc: (doc: CloudDoc) => Promise<CloudDoc>;
  moveDocs: (ids: string[], parent: string | null) => Promise<void>;
  batchTrash: (ids: string[]) => Promise<void>;
  batchRestore: (ids: string[]) => Promise<void>;
  batchDestroy: (ids: string[]) => Promise<void>;
  importFile: (file: File) => Promise<CloudDoc>;
  readContent: (doc: CloudDoc) => Promise<Uint8Array>;
  saveContent: (doc: CloudDoc, content: DocContent) => Promise<CloudDoc>;
  updateMeta: (doc: CloudDoc, patch: Partial<CloudMeta>) => Promise<CloudDoc>;
  renameDoc: (doc: CloudDoc, name: string) => Promise<CloudDoc>;
  toggleStar: (doc: CloudDoc) => Promise<CloudDoc>;
  trashDoc: (doc: CloudDoc) => Promise<void>;
  restoreDoc: (doc: CloudDoc) => Promise<void>;
  destroyDoc: (doc: CloudDoc) => Promise<void>;
  refreshQuiet: () => Promise<void>;
  getDoc: (id: string) => CloudDoc | undefined;
  createShareLink: (doc: CloudDoc, options?: { expiryDays?: number | null; code?: string; permission?: SharePermission }) => Promise<ShareLinkCreated>;
  revokeShareLink: (id: string) => Promise<void>;
}

const CloudContext = createContext<CloudContextValue | null>(null);

function encodeMeta(root: Uint8Array, id: string, meta: CloudMeta): Promise<string> {
  return seal(root, utf8Bytes(JSON.stringify(meta)), 'seal-meta:' + id).then(toBase64);
}

async function decodeNode(raw: RawNode, root: Uint8Array): Promise<CloudDoc> {
  const metaText = utf8Text(await unseal(root, fromBase64(raw.meta), 'seal-meta:' + raw.id));
  const meta = JSON.parse(metaText) as CloudMeta;
  const filename = typeof meta.filename === 'string' && meta.filename ? meta.filename : (typeof meta.name === 'string' ? meta.name : '未命名文档');
  const name = typeof meta.name === 'string' && meta.name ? meta.name : (stripExtension(filename) || '未命名文档');
  return {
    id: raw.id,
    parent: raw.parent ?? null,
    kind: raw.kind,
    docType: inferDocType(meta, filename),
    name,
    filename,
    meta,
    version: Number(raw.version) || 0,
    deleted: Number(raw.deleted) || 0,
    updated: Number(raw.updated) || Date.now(),
    created: raw.created ?? null,
    bytes: raw.bytes ?? null,
    tagIds: Array.isArray(raw.tagIds) ? raw.tagIds : [],
    starred: meta.starred === true,
    isFolder: raw.kind === 'folder',
  };
}

function extensionForFilename(original: string, newName: string): string {
  const ext = fileExtension(original || '');
  const base = stripExtension(newName.trim()) || '未命名文档';
  return ext ? base + '.' + ext : base;
}

export function CloudProvider({ children }: { children: ReactNode }) {
  const { account, updateAccount, refreshAccount } = useAuth();
  const [status, setStatus] = useState<CloudStatus>('loading');
  const [error, setError] = useState('');
  const [docs, setDocs] = useState<CloudDoc[]>([]);
  const docsRef = useRef<CloudDoc[]>([]);
  const rootRef = useRef<Uint8Array | null>(null);
  const accountRef = useRef<Account | null>(account);
  const loadSeq = useRef(0);
  accountRef.current = account;

  const applyDocs = useCallback((updater: CloudDoc[] | ((prev: CloudDoc[]) => CloudDoc[])) => {
    const next = typeof updater === 'function' ? (updater as (prev: CloudDoc[]) => CloudDoc[])(docsRef.current) : updater;
    docsRef.current = next;
    setDocs(next);
  }, []);

  const requireRoot = useCallback((): Uint8Array => {
    if (!rootRef.current) throw new Error('云空间尚未就绪，请稍后重试');
    return rootRef.current;
  }, []);

  const loadFor = useCallback(async (acc: Account | null, quiet = false) => {
    const seq = ++loadSeq.current;
    if (!acc) {
      rootRef.current = null;
      applyDocs([]);
      setStatus('loading');
      return;
    }
    if (!acc.enabled) {
      rootRef.current = null;
      applyDocs([]);
      setError('');
      setStatus('locked');
      return;
    }
    if (!quiet) setStatus('loading');
    setError('');
    try {
      const key = await apiJson<{ key: string; revision: number }>('/space/key');
      if (seq !== loadSeq.current) return;
      const root = fromBase64(key.key);
      const list = await apiJson<{ items: RawNode[] }>('/nodes');
      if (seq !== loadSeq.current) return;
      rootRef.current = root;
      const decoded: CloudDoc[] = [];
      for (const raw of list.items) {
        if (raw.kind !== 'file' && raw.kind !== 'knowledge' && raw.kind !== 'folder') continue;
        try {
          decoded.push(await decodeNode(raw, root));
        } catch (decodeError) {
          console.warn('跳过无法解密的云节点', raw.id, decodeError);
        }
      }
      decoded.sort((a, b) => b.updated - a.updated);
      applyDocs(decoded);
      setStatus('ready');
      if (typeof key.revision === 'number' && key.revision !== acc.keyRevision) {
        void refreshAccount();
      }
    } catch (loadError) {
      if (seq !== loadSeq.current) return;
      rootRef.current = null;
      applyDocs([]);
      setError(errorMessage(loadError));
      setStatus('error');
    }
  }, [applyDocs, refreshAccount]);

  useEffect(() => {
    void loadFor(account);
    // 仅在账号身份、开通状态或密钥版本变化时重新同步。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.id, account?.enabled, account?.keyRevision]);

  const unlock = useCallback(async () => {
    await loadFor(accountRef.current);
  }, [loadFor]);

  const refreshQuiet = useCallback(async () => {
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const enableSpace = useCallback(async () => {
    const acc = accountRef.current;
    if (!acc) throw new Error('请先登录');
    const updated = await apiJson<Account>('/space/enable', {
      method: 'POST',
      body: { consent: true, agreementVersion: acc.agreementVersion },
    });
    accountRef.current = updated;
    updateAccount(updated);
    await loadFor(updated);
  }, [loadFor, updateAccount]);

  const uploadContent = useCallback(async (doc: CloudDoc, content: DocContent): Promise<CloudDoc> => {
    const root = requireRoot();
    if (!doc.meta.key) throw new Error('该云文件缺少加密密钥，无法保存内容');
    const fileKey = await unseal(root, fromBase64(doc.meta.key), 'seal-key:' + doc.id);
    const plain = serializeContent(doc, content);
    const sealed = await seal(fileKey, plain, 'seal-data:' + doc.id);
    const ticket = await apiJson<UploadTicket>('/uploads', {
      method: 'POST',
      body: { nodeId: doc.id, expected: doc.version, bytes: sealed.byteLength, automatic: false },
    });
    let uploadId: string | null = ticket.id;
    try {
      let offset = Number(ticket.offset) || 0;
      const chunkSize = Math.max(1, Number(ticket.chunkSize) || 1048576);
      while (offset < sealed.byteLength) {
        const chunk = sealed.subarray(offset, Math.min(sealed.byteLength, offset + chunkSize));
        const reply = await apiJson<{ offset: number }>('/uploads/' + ticket.id, {
          method: 'PUT',
          headers: { 'X-Seal-Offset': String(offset), 'Content-Type': 'application/octet-stream' },
          body: chunk,
          timeoutMs: 120000,
        });
        const next = Number(reply.offset);
        if (!Number.isFinite(next) || next <= offset) throw new Error('上传进度异常，请重试');
        offset = next;
      }
      const committed = await apiJson<CommitResult>('/uploads/' + ticket.id + '/commit', { method: 'POST', timeoutMs: 60000 });
      uploadId = null;
      const updated: CloudDoc = {
        ...doc,
        version: Number(committed.version),
        updated: Date.now(),
        bytes: sealed.byteLength,
      };
      applyDocs((prev) => prev.map((item) => (item.id === doc.id ? updated : item)));
      const acc = accountRef.current;
      if (acc && typeof committed.used === 'number') {
        const nextAccount = { ...acc, used: committed.used };
        accountRef.current = nextAccount;
        updateAccount(nextAccount);
      }
      return updated;
    } catch (uploadError) {
      if (uploadId) {
        try { await apiJson('/uploads/' + uploadId, { method: 'DELETE' }); } catch { /* 清理失败不覆盖原始错误 */ }
      }
      throw uploadError;
    }
  }, [applyDocs, requireRoot, updateAccount]);

  const createDoc = useCallback(async (type: DocType, options: CreateDocOptions = {}): Promise<CloudDoc> => {
    const root = requireRoot();
    const id = randomId();
    const name = (options.name || defaultName(type)).trim() || defaultName(type);
    const ext = type === 'sheet' || type === 'ppt' ? 'json' : type === 'pdf' ? 'pdf' : 'html';
    const filename = options.filename || name + '.' + ext;
    const fileKey = randomBytes(32);
    const wrappedKey = toBase64(await seal(root, fileKey, 'seal-key:' + id));
    const meta: CloudMeta = {
      name,
      filename,
      template: '',
      text: '',
      cover: '',
      category: '',
      description: '',
      license: '',
      docType: type,
      mime: mimeForType(type),
      starred: false,
      key: wrappedKey,
      ...options.meta,
    };
    const encoded = await encodeMeta(root, id, meta);
    const raw = await apiJson<RawNode>('/nodes', {
      method: 'POST',
      body: { id, kind: options.kind || 'file', parent: options.parent ?? null, meta: encoded },
    });
    let doc = await decodeNode(raw, root);
    doc = { ...doc, name, filename, docType: type, meta, starred: meta.starred === true };
    applyDocs((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)]);
    if (options.content !== undefined) {
      doc = await uploadContent(doc, options.content);
    }
    return doc;
  }, [applyDocs, requireRoot, uploadContent]);

  const createFolder = useCallback(async (name: string, parent: string | null = null): Promise<CloudDoc> => {
    const root = requireRoot();
    const clean = name.trim();
    if (!clean) throw new Error('文件夹名称不能为空');
    if (clean.length > 120) throw new Error('文件夹名称不能超过 120 个字符');
    const id = randomId();
    const meta: CloudMeta = { name: clean, filename: clean, docType: 'word', mime: '', starred: false, key: '' };
    const encoded = await encodeMeta(root, id, meta);
    const raw = await apiJson<RawNode>('/nodes', {
      method: 'POST',
      body: { id, kind: 'folder', parent: parent ?? null, meta: encoded },
    });
    const folder = await decodeNode(raw, root);
    const created: CloudDoc = { ...folder, kind: 'folder', isFolder: true, name: clean, filename: clean, meta };
    applyDocs((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
    return created;
  }, [applyDocs, requireRoot]);

  const readContent = useCallback(async (doc: CloudDoc): Promise<Uint8Array> => {
    const root = requireRoot();
    const encrypted = new Uint8Array(await apiArrayBuffer('/nodes/' + doc.id + '/content', { timeoutMs: 120000 }));
    if (!doc.meta.key) throw new Error('该云文件缺少加密密钥，无法读取内容');
    const fileKey = await unseal(root, fromBase64(doc.meta.key), 'seal-key:' + doc.id);
    return unseal(fileKey, encrypted, 'seal-data:' + doc.id);
  }, [requireRoot]);

  const duplicateDoc = useCallback(async (doc: CloudDoc): Promise<CloudDoc> => {
    if (doc.docType === 'pdf') {
      const bytes = await readContent(doc);
      return createDoc('pdf', {
        name: doc.name + ' 副本',
        parent: doc.parent,
        content: bytes,
        meta: { category: doc.meta.category, description: doc.meta.description, imported: doc.meta.imported, sourceFormat: doc.meta.sourceFormat },
      });
    }
    const bytes = await readContent(doc);
    const content = doc.docType === 'word'
      ? sanitizeHtml(utf8Text(bytes))
      : doc.docType === 'sheet'
        ? parseSheetBytes(bytes)
        : parseSlidesBytes(bytes, doc.name);
    return createDoc(doc.docType, {
      name: doc.name + ' 副本',
      parent: doc.parent,
      content,
      meta: {
        category: doc.meta.category,
        description: doc.meta.description,
        tags: Array.isArray(doc.meta.tags) ? doc.meta.tags : undefined,
        template: doc.meta.template,
        imported: doc.meta.imported,
        sourceFormat: doc.meta.sourceFormat,
      },
    });
  }, [createDoc, readContent]);

  const moveDocs = useCallback(async (ids: string[], parent: string | null) => {
    if (ids.length === 0) return;
    await apiJson<{ items: RawNode[] }>('/nodes/move', { method: 'POST', body: { ids, parent } });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const batchTrash = useCallback(async (ids: string[]) => {
    for (const id of ids) await apiJson('/nodes/' + id, { method: 'DELETE' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const batchRestore = useCallback(async (ids: string[]) => {
    for (const id of ids) await apiJson('/nodes/' + id + '/restore', { method: 'POST' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const batchDestroy = useCallback(async (ids: string[]) => {
    for (const id of ids) await apiJson('/nodes/' + id + '/destroy', { method: 'DELETE' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const importFile = useCallback(async (file: File): Promise<CloudDoc> => {
    const ext = fileExtension(file.name);
    const baseName = stripExtension(file.name).trim() || '导入的文档';
    if (['txt', 'md', 'markdown', 'html', 'htm'].includes(ext)) {
      const text = utf8Text(new Uint8Array(await file.arrayBuffer()));
      const html = ext === 'html' || ext === 'htm' ? sanitizeHtml(text) : ext === 'txt' ? textToHtml(text) : markdownToHtml(text);
      return createDoc('word', { name: baseName, filename: file.name, content: html, meta: { imported: true, sourceFormat: ext, mime: 'text/html' } });
    }
    if (['docx', 'doc', 'rtf', 'odt', 'wps', 'sldoc', 'sealdoc'].includes(ext)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const converted = await convertBytes(ext, 'html', 'word', bytes);
      const html = sanitizeHtml(utf8Text(converted.bytes));
      return createDoc('word', { name: baseName, filename: file.name, content: html, meta: { imported: true, sourceFormat: ext, mime: 'text/html' } });
    }
    if (['csv', 'tsv'].includes(ext)) {
      const text = utf8Text(new Uint8Array(await file.arrayBuffer()));
      const cells = parseCsv(text, ext === 'tsv' ? '\t' : ',');
      const content = { version: 1 as const, sheets: [{ name: baseName.slice(0, 24) || '工作表 1', cells }], activeSheet: 0 };
      return createDoc('sheet', { name: baseName, filename: file.name, content, meta: { imported: true, sourceFormat: ext, mime: 'application/json' } });
    }
    if (['xlsx', 'xls', 'ods', 'et', 'slxls', 'sealsheet'].includes(ext)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const converted = await convertBytes(ext, 'csv', 'table', bytes);
      const cells = parseCsv(utf8Text(converted.bytes));
      const content = { version: 1 as const, sheets: [{ name: '工作表 1', cells }], activeSheet: 0 };
      return createDoc('sheet', { name: baseName, filename: file.name, content, meta: { imported: true, sourceFormat: ext, mime: 'application/json' } });
    }
    if (ext === 'pdf' || ext === 'spdf') {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return createDoc('pdf', { name: baseName, filename: file.name, content: bytes, meta: { imported: true, sourceFormat: ext, mime: 'application/pdf' } });
    }
    throw new Error('暂不支持导入 .' + (ext || '未知') + ' 文件，请导入 Word、文本、表格或 PDF 文件');
  }, [createDoc]);


  const saveContent = useCallback(async (doc: CloudDoc, content: DocContent): Promise<CloudDoc> => {
    return uploadContent(doc, content);
  }, [uploadContent]);

  const updateMeta = useCallback(async (doc: CloudDoc, patch: Partial<CloudMeta>): Promise<CloudDoc> => {
    const root = requireRoot();
    const nextMeta: CloudMeta = { ...doc.meta, ...patch };
    if (patch.name !== undefined && patch.filename === undefined) {
      nextMeta.filename = extensionForFilename(doc.meta.filename || doc.filename, String(patch.name));
    }
    if (patch.filename !== undefined && patch.name === undefined) {
      nextMeta.name = stripExtension(String(patch.filename)) || doc.name;
    }
    const encoded = await encodeMeta(root, doc.id, nextMeta);
    const raw = await apiJson<RawNode>('/nodes/' + doc.id, {
      method: 'PATCH',
      body: { parent: doc.parent ?? null, meta: encoded },
    });
    const updated = await decodeNode(raw, root);
    applyDocs((prev) => prev.map((item) => (item.id === doc.id ? updated : item)));
    return updated;
  }, [applyDocs, requireRoot]);

  const renameDoc = useCallback(async (doc: CloudDoc, name: string) => {
    const clean = name.trim();
    if (!clean) throw new Error('名称不能为空');
    if (clean.length > 120) throw new Error('名称不能超过 120 个字符');
    return updateMeta(doc, { name: clean });
  }, [updateMeta]);

  const toggleStar = useCallback(async (doc: CloudDoc) => {
    return updateMeta(doc, { starred: !doc.starred });
  }, [updateMeta]);

  const trashDoc = useCallback(async (doc: CloudDoc) => {
    await apiJson('/nodes/' + doc.id, { method: 'DELETE' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const restoreDoc = useCallback(async (doc: CloudDoc) => {
    await apiJson('/nodes/' + doc.id + '/restore', { method: 'POST' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const destroyDoc = useCallback(async (doc: CloudDoc) => {
    await apiJson('/nodes/' + doc.id + '/destroy', { method: 'DELETE' });
    await loadFor(accountRef.current, true);
  }, [loadFor]);

  const getDoc = useCallback((id: string) => docsRef.current.find((item) => item.id === id), []);

  const createShareLink = useCallback(async (doc: CloudDoc, options: { expiryDays?: number | null; code?: string; permission?: SharePermission } = {}): Promise<ShareLinkCreated> => {
    const root = requireRoot();
    if (!doc.meta.key) throw new Error('该云文件缺少加密密钥，无法创建分享链接');
    if (!doc.version) throw new Error('请等待文件保存完成后再生成分享链接');
    const expiryDays = options.expiryDays ?? null;
    const code = (options.code || '').trim();
    const permission: SharePermission = options.permission === 'rw' ? 'rw' : 'ro';
    if (code && !/^\d{4,8}$/.test(code)) throw new Error('访问码须为 4–8 位数字');
    const fileKey = await unseal(root, fromBase64(doc.meta.key), 'seal-key:' + doc.id);
    const id = randomId();
    const access = randomBase64Url(32);
    const accessHash = await sha256Hex(access);
    const storedKey = code ? await seal(await deriveShareWrapKey(code, id), fileKey, 'seal-share-link:' + id) : fileKey;
    const shareType = doc.docType === 'sheet' ? 'sheet' : doc.docType === 'ppt' ? 'ppt' : doc.docType === 'pdf' ? 'pdf' : 'word';
    const token = encodeShareToken({
      id,
      access,
      payload: {
        v: 1,
        n: doc.name,
        k: toBase64Url(storedKey),
        i: doc.id,
        t: shareType,
        p: permission,
        ...(doc.filename ? { f: doc.filename } : {}),
      },
    });
    const info = await apiJson<{ id: string; expiresAt: number | null; requiresCode: boolean; permission?: string }>('/share-links', {
      method: 'POST',
      body: { id, nodeId: doc.id, accessHash, expiryDays, code: code || null, permission },
    });
    const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : import.meta.env.BASE_URL + '/';
    return {
      id: info?.id || id,
      url: window.location.origin + base + 'share/' + token,
      expiresAt: info?.expiresAt ?? null,
      requiresCode: Boolean(code),
      permission: info?.permission === 'rw' ? 'rw' : permission,
    };
  }, [requireRoot]);

  const revokeShareLink = useCallback(async (id: string) => {
    await apiJson('/share-links/' + id, { method: 'DELETE' });
  }, []);

  const usage = account?.used ?? 0;
  const quota = account?.quota ?? 0;
  const value = useMemo<CloudContextValue>(() => ({
    status, error, docs, usage, quota,
    unlock, enableSpace, createDoc, createFolder, duplicateDoc, moveDocs, batchTrash, batchRestore, batchDestroy, importFile, readContent, saveContent, updateMeta, renameDoc, toggleStar, trashDoc, restoreDoc, destroyDoc, refreshQuiet, getDoc, createShareLink, revokeShareLink,
  }), [status, error, docs, usage, quota, unlock, enableSpace, createDoc, createFolder, duplicateDoc, moveDocs, batchTrash, batchRestore, batchDestroy, importFile, readContent, saveContent, updateMeta, renameDoc, toggleStar, trashDoc, restoreDoc, destroyDoc, refreshQuiet, getDoc, createShareLink, revokeShareLink]);

  return <CloudContext.Provider value={value}>{children}</CloudContext.Provider>;
}

export function useCloud(): CloudContextValue {
  const ctx = useContext(CloudContext);
  if (!ctx) throw new Error('useCloud 必须在 CloudProvider 内使用');
  return ctx;
}

export function buildNewContent(type: DocType, title: string, desc = ''): DocContent {
  if (type === 'sheet') return defaultSheetContent(title, desc);
  if (type === 'ppt') return defaultSlidesContent(title, desc);
  if (type === 'pdf') return new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);
  return buildTemplateContent('word', title, desc);
}

export function emptySheetContent(): DocContent {
  return emptySheet();
}

export function sheetFromBytes(bytes: Uint8Array) {
  return parseSheetBytes(bytes);
}

export function slidesFromBytes(bytes: Uint8Array, title: string) {
  return parseSlidesBytes(bytes, title);
}