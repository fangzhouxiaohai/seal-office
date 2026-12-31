import { useCallback, useEffect, useRef, useState } from 'react';
import { useCloud } from './CloudContext';
import { parseSheetBytes, parseSlidesBytes, sanitizeHtml } from './content';
import type { CloudDoc } from './content';
import { utf8Text } from '../lib/crypto';
import { ApiError, errorMessage } from '../services/api';
import type { DocType } from '../types';

type EditDocType = 'word' | 'sheet' | 'ppt' | 'pdf';

export type EditorPhase = 'loading' | 'ready' | 'error';
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

export interface LoadedContent {
  word: string;
  sheet: ReturnType<typeof parseSheetBytes>;
  ppt: ReturnType<typeof parseSlidesBytes>;
  pdf: Uint8Array;
}

function parseContent(type: EditDocType, bytes: Uint8Array, title: string): unknown {
  if (type === 'word') return sanitizeHtml(utf8Text(bytes));
  if (type === 'sheet') return parseSheetBytes(bytes);
  if (type === 'ppt') return parseSlidesBytes(bytes, title);
  return bytes;
}

export function useCloudDoc<T>(expected: EditDocType, id: string | undefined) {
  const { status, docs, readContent, saveContent } = useCloud();
  const doc = id ? docs.find((item) => item.id === id) : undefined;
  const docRef = useRef<CloudDoc | undefined>(doc);
  docRef.current = doc;

  const [phase, setPhase] = useState<EditorPhase>('loading');
  const [error, setError] = useState('');
  const [content, setContent] = useState<T | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const contentRef = useRef<T | null>(null);
  const dirtyRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const savingRef = useRef<Promise<CloudDoc | null> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // 加载文档内容：在云空间同步完成后按 id 拉取并解密一次。
  useEffect(() => {
    let cancelled = false;
    if (status === 'loading') {
      setPhase('loading');
      setError('');
      return;
    }
    if (status === 'locked') {
      setPhase('error');
      setError('云空间尚未开通，请先到首页或个人中心开通云空间');
      return;
    }
    if (status === 'error') {
      setPhase('error');
      setError('云文档同步失败，请返回首页重试');
      return;
    }
    if (!id || !doc) {
      setPhase('error');
      setError('文档不存在或已被删除');
      return;
    }
    if (doc.docType !== expected) {
      setPhase('error');
      setError('文档类型不匹配，无法在此编辑器中打开');
      return;
    }
    if (doc.deleted > 0) {
      setPhase('error');
      setError('文档位于回收站中，请先恢复后再打开');
      return;
    }
    if (awaitableVersion(doc) < 1) {
      setContent(parseContent(expected, new Uint8Array(), doc.name) as T);
      contentRef.current = parseContent(expected, new Uint8Array(), doc.name) as T;
      setPhase('ready');
      setError('');
      return;
    }
    setPhase('loading');
    setError('');
    setConflict(false);
    (async () => {
      try {
        const bytes = await readContent(doc);
        if (cancelled) return;
        const parsed = parseContent(expected, bytes, doc.name) as T;
        contentRef.current = parsed;
        dirtyRef.current = false;
        setContent(parsed);
        setSaveState('saved');
        setSaveError('');
        setPhase('ready');
      } catch (loadError) {
        if (cancelled) return;
        setPhase('error');
        setError(errorMessage(loadError));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, id, expected, reloadKey, doc?.version === 0]);

  useEffect(() => {
    if (doc) document.title = doc.name + ' - 海豹办公';
    return () => { document.title = '海豹办公'; };
  }, [doc?.name]);

  const persist = useCallback(async (): Promise<CloudDoc | null> => {
    if (savingRef.current) {
      try { await savingRef.current; } catch { /* 由上次调用处理 */ }
    }
    const currentDoc = docRef.current;
    const value = contentRef.current;
    if (!currentDoc || value === null || !dirtyRef.current) return currentDoc ?? null;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    dirtyRef.current = false;
    setSaveState('saving');
    setSaveError('');
    const task = saveContent(currentDoc, value as never);
    savingRef.current = task;
    try {
      const updated = await task;
      docRef.current = updated;
      if (mountedRef.current) {
        // 保存期间如有新编辑，保持 dirty 并在稍后继续保存。
        if (dirtyRef.current) {
          setSaveState('dirty');
          timerRef.current = window.setTimeout(() => { void persist(); }, 1200);
        } else {
          setSaveState('saved');
        }
      }
      return updated;
    } catch (saveFailure) {
      if (mountedRef.current) {
        dirtyRef.current = true;
        setSaveState('error');
        setSaveError(errorMessage(saveFailure));
        if (saveFailure instanceof ApiError && saveFailure.status === 409) setConflict(true);
      }
      return null;
    } finally {
      savingRef.current = null;
    }
  }, [saveContent]);

  const applyContent = useCallback((updater: (prev: T) => T) => {
    const prev = contentRef.current;
    if (prev === null) return;
    const next = updater(prev);
    contentRef.current = next;
    setContent(next);
    dirtyRef.current = true;
    setSaveState('dirty');
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => { void persist(); }, 1200);
  }, [persist]);

  useEffect(() => () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (dirtyRef.current) void persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveNow = useCallback(async () => {
    return persist();
  }, [persist]);

  const reload = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    dirtyRef.current = false;
    setSaveState('saved');
    setSaveError('');
    setReloadKey((k) => k + 1);
  }, []);

  const saveText = saveState === 'saving'
    ? '保存中…'
    : saveState === 'dirty'
      ? '有未保存更改'
      : saveState === 'error'
        ? (conflict ? '版本冲突，请重新加载' : '保存失败')
        : '已保存到云端';

  return {
    doc,
    phase,
    error,
    content,
    setContent: applyContent,
    saveState,
    saveError,
    conflict,
    saveText,
    saveNow,
    reload,
    status,
  };
}

function awaitableVersion(doc: CloudDoc): number {
  return Number(doc.version) || 0;
}

export type { EditDocType, DocType };