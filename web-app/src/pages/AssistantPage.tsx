import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { MarkdownView } from '../components/Markdown';
import { useAuth } from '../auth/AuthContext';
import { useCloud } from '../cloud/CloudContext';
import { canWriteToDoc, resolveAiWriteContent } from '../cloud/aiWrite';
import type { AiWriteMode } from '../cloud/aiWrite';
import type { CloudDoc } from '../cloud/content';
import { DOC_META } from '../data/docMeta';
import { apiFetch, apiJson, errorMessage } from '../services/api';
import { copyText } from '../lib/clipboard';
import { formatTime } from '../lib/format';

interface QuotedMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  stopped?: boolean;
  quote?: QuotedMessage;
  model?: string;
  createdAt?: number;
  forwarded?: boolean;
}

interface ChatSession {
  id: string;
  title: string;
  updated: number;
  messages: ChatMessage[];
}

interface AiConfig {
  available: boolean;
  thinkingEnabled?: boolean;
  thinkingLevel?: string;
  provider?: {
    code: string;
    name: string;
    protocol: string;
    models: string[];
    defaultModel?: string;
    contextTokens?: number;
  };
}

interface AiQuota {
  available: boolean;
  warn: boolean;
  remainingPercent?: number;
}

interface ForwardContext {
  sessionId: string;
  message: ChatMessage;
}

interface WriteContext {
  sessionId: string;
  message: ChatMessage;
}

const STORAGE_KEY = 'seal-web-ai-sessions';

function nextMessageId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function normalizeMessage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.text !== 'string') return null;
  if (item.role !== 'user' && item.role !== 'assistant') return null;
  const quoteRaw = item.quote && typeof item.quote === 'object' ? (item.quote as Record<string, unknown>) : null;
  const quote = quoteRaw && typeof quoteRaw.text === 'string' && (quoteRaw.role === 'user' || quoteRaw.role === 'assistant')
    ? { role: quoteRaw.role as 'user' | 'assistant', text: quoteRaw.text }
    : undefined;
  return {
    id: typeof item.id === 'string' && item.id ? item.id : nextMessageId(),
    role: item.role,
    text: item.text,
    stopped: item.stopped === true,
    quote,
    model: typeof item.model === 'string' ? item.model : undefined,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : undefined,
    forwarded: item.forwarded === true,
  };
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sessions: ChatSession[] = [];
    for (const entry of parsed.slice(0, 40)) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.id !== 'string' || !Array.isArray(item.messages)) continue;
      const messages = item.messages.map(normalizeMessage).filter((m): m is ChatMessage => Boolean(m));
      sessions.push({
        id: item.id,
        title: typeof item.title === 'string' && item.title.trim() ? item.title : '新会话',
        updated: typeof item.updated === 'number' ? item.updated : Date.now(),
        messages,
      });
    }
    return sessions;
  } catch {
    return [];
  }
}

function saveSessions(list: ChatSession[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 40)));
  } catch {
    /* 本地存储不可用时忽略 */
  }
}

function extractDelta(value: Record<string, unknown>): string {
  const candidates = value.candidates;
  if (Array.isArray(candidates)) {
    const first = candidates[0] as Record<string, unknown> | undefined;
    const content = first?.content as Record<string, unknown> | undefined;
    const parts = content?.parts;
    if (Array.isArray(parts)) {
      let text = '';
      for (const part of parts) {
        const item = part as Record<string, unknown>;
        if (item.thought === true) continue;
        if (typeof item.text === 'string') text += item.text;
      }
      return text;
    }
  }
  const choices = value.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const first = choices[0] as Record<string, unknown>;
    const delta = first.delta as Record<string, unknown> | undefined;
    if (delta && typeof delta.content === 'string') return delta.content;
    if (typeof first.text === 'string') return first.text;
  }
  if (value.type === 'content_block_delta') {
    const delta = value.delta as Record<string, unknown> | undefined;
    if (delta && typeof delta.text === 'string') return delta.text;
  }
  if (value.type === 'content_block_start') {
    const block = value.content_block as Record<string, unknown> | undefined;
    if (block && typeof block.text === 'string') return block.text;
  }
  return '';
}

function apiContentForMessage(message: ChatMessage): string {
  if (!message.quote) return message.text;
  const quoted = message.quote.text.replace(/\n/g, '\n> ');
  return '> ' + quoted + '\n\n' + message.text;
}

function conversationMarkdown(session: ChatSession): string {
  return session.messages.map((message) => {
    const speaker = message.role === 'user' ? '我' : '海豹 AI';
    const quote = message.quote
      ? '> 引用：' + message.quote.text.replace(/\n/g, '\n> ') + '\n\n'
      : '';
    return '### ' + speaker + '\n\n' + quote + message.text;
  }).join('\n\n---\n\n');
}

function editorRoute(doc: CloudDoc): string {
  const meta = DOC_META[doc.docType] || DOC_META.word;
  return meta.route + '/' + doc.id;
}

function appendHint(type: CloudDoc['docType']): string {
  if (type === 'sheet') return '把 AI 输出中的表格或文字追加到当前工作表末尾，自动空一行';
  if (type === 'ppt') return '按 Markdown 标题拆分内容，在演示文稿末尾追加新幻灯片';
  return '把 Markdown 转为富文本并追加到文档末尾';
}

function previewText(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max) + '…' : flat;
}

export function AssistantPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { account } = useAuth();
  const { status: cloudStatus, docs, readContent, saveContent, getDoc } = useCloud();
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [quote, setQuote] = useState<QuotedMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [model, setModel] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [toast, setToast] = useState('');
  const [showJump, setShowJump] = useState(false);
  const [histOpen, setHistOpen] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ChatSession | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ChatSession | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [forwardCtx, setForwardCtx] = useState<ForwardContext | null>(null);
  const [writeCtx, setWriteCtx] = useState<WriteContext | null>(null);
  const [writeDocId, setWriteDocId] = useState('');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('append');
  const [writeBusy, setWriteBusy] = useState(false);
  const [writeError, setWriteError] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const chatRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoScrollRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);

  const activeSession = sessions.find((s) => s.id === activeId) ?? null;
  const messages = activeSession?.messages ?? [];
  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => b.updated - a.updated), [sessions]);

  const docParam = searchParams.get('doc') || '';
  const targetDoc = docParam ? docs.find((doc) => doc.id === docParam && doc.deleted === 0) ?? null : null;
  const writableDocs = useMemo(() => docs.filter((doc) => doc.deleted === 0 && canWriteToDoc(doc)), [docs]);
  const writableTarget = targetDoc && canWriteToDoc(targetDoc) ? targetDoc : null;
  const writeDoc = writeDocId ? docs.find((doc) => doc.id === writeDocId) ?? null : null;

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 2800);
  };

  const updateTargetDoc = (id: string) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('doc', id);
    else next.delete('doc');
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await apiJson<AiConfig>('/ai/config', { skipAuthRedirect: true });
        if (cancelled) return;
        setConfig(cfg);
        if (cfg.provider?.defaultModel) setModel(cfg.provider.defaultModel);
        else if (cfg.provider?.models?.length) setModel(cfg.provider.models[0]);
        const q = await apiJson<AiQuota>('/ai/quota', { skipAuthRedirect: true });
        if (!cancelled) setQuota(q);
      } catch (loadFailure) {
        if (!cancelled) setLoadError(errorMessage(loadFailure));
      } finally {
        if (!cancelled) setLoadingConfig(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => {
    abortRef.current?.abort();
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }, []);

  useEffect(() => {
    if (!autoScrollRef.current) return;
    const el = chatRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [streamText, messages.length, busy]);

  useEffect(() => {
    autoScrollRef.current = true;
    setShowJump(false);
    const frame = window.requestAnimationFrame(() => {
      const el = chatRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeId]);

  const refreshQuota = async () => {
    try {
      const q = await apiJson<AiQuota>('/ai/quota', { skipAuthRedirect: true });
      setQuota(q);
    } catch {
      /* 额度刷新失败不影响本轮回复 */
    }
  };

  const persistSessionMessages = (sessionId: string, nextMessages: ChatMessage[]) => {
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, messages: nextMessages, updated: Date.now() } : s)));
  };

  const runReply = async (sessionId: string, priorMessages: ChatMessage[]) => {
    if (!config?.available) {
      setError('海豹 AI 暂不可用，请稍后重试');
      return;
    }
    setError('');
    setQuotaWarning(false);
    setBusy(true);
    setStreamText('');
    stopRequestedRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    let full = '';
    try {
      const response = await apiFetch('/ai/chat', {
        method: 'POST',
        body: {
          messages: priorMessages.map((m) => ({ role: m.role, content: apiContentForMessage(m) })),
          model: model || undefined,
          stream: true,
        },
        signal: controller.signal,
        timeoutMs: 0,
        skipAuthRedirect: true,
      });
      if (!response.body) throw new Error('浏览器不支持流式响应');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let done = false;
      while (!done) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        let newlineIndex = buffer.indexOf('\n');
        while (newlineIndex >= 0) {
          const line = buffer.slice(0, newlineIndex).replace(/\r$/, '');
          buffer = buffer.slice(newlineIndex + 1);
          newlineIndex = buffer.indexOf('\n');
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const payload = trimmed.slice(5).trim();
          if (!payload) continue;
          if (payload === '[DONE]') { done = true; break; }
          let event: Record<string, unknown> | null = null;
          try {
            const parsed: unknown = JSON.parse(payload);
            if (parsed && typeof parsed === 'object') event = parsed as Record<string, unknown>;
          } catch {
            event = null;
          }
          if (!event) continue;
          if (event.done === true) {
            if (event.quotaWarning === true) setQuotaWarning(true);
            continue;
          }
          if (typeof event.error === 'string' && event.error) throw new Error(event.error);
          const delta = extractDelta(event);
          if (delta) {
            full += delta;
            setStreamText(full);
          }
        }
      }
      const reply: ChatMessage = {
        id: nextMessageId(),
        role: 'assistant',
        text: full.trim() || '（模型没有返回可显示的文字内容）',
        model: model || config?.provider?.defaultModel,
        createdAt: Date.now(),
      };
      persistSessionMessages(sessionId, [...priorMessages, reply]);
      setStreamText('');
    } catch (sendError) {
      if (stopRequestedRef.current) {
        if (full.trim()) {
          const reply: ChatMessage = {
            id: nextMessageId(),
            role: 'assistant',
            text: full.trim(),
            stopped: true,
            model: model || config?.provider?.defaultModel,
            createdAt: Date.now(),
          };
          persistSessionMessages(sessionId, [...priorMessages, reply]);
        }
        setStreamText('');
      } else {
        setError(errorMessage(sendError));
        if (full.trim()) {
          const reply: ChatMessage = {
            id: nextMessageId(),
            role: 'assistant',
            text: full,
            stopped: true,
            model: model || config?.provider?.defaultModel,
            createdAt: Date.now(),
          };
          persistSessionMessages(sessionId, [...priorMessages, reply]);
        }
        setStreamText('');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      void refreshQuota();
    }
  };

  const send = async (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    if (!config?.available) {
      setError('海豹 AI 暂不可用，请稍后重试');
      return;
    }
    const prior = activeSession?.messages ?? [];
    const userMsg: ChatMessage = {
      id: nextMessageId(),
      role: 'user',
      text: content,
      quote: quote ? { ...quote } : undefined,
      createdAt: Date.now(),
    };
    const nextMessages = [...prior, userMsg];
    let sessionId = activeId;
    if (sessionId) {
      persistSessionMessages(sessionId, nextMessages);
    } else {
      sessionId = nextMessageId();
      const title = content.replace(/\s+/g, ' ').slice(0, 28) || '新会话';
      const session: ChatSession = { id: sessionId, title, updated: Date.now(), messages: nextMessages };
      setSessions((prev) => [session, ...prev]);
      setActiveId(sessionId);
    }
    setInput('');
    setQuote(null);
    autoScrollRef.current = true;
    setShowJump(false);
    await runReply(sessionId, nextMessages);
  };

  const stop = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const regenerateAt = async (messageId: string) => {
    if (busy || !activeSession) return;
    const list = activeSession.messages;
    const assistantIndex = list.findIndex((m) => m.id === messageId);
    if (assistantIndex < 0) return;
    let userIndex = -1;
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (list[i].role === 'user') {
        userIndex = i;
        break;
      }
    }
    if (userIndex < 0) return;
    const base = list.slice(0, userIndex + 1);
    persistSessionMessages(activeSession.id, base);
    autoScrollRef.current = true;
    setShowJump(false);
    await runReply(activeSession.id, base);
  };

  const newSession = () => {
    if (busy) return;
    setActiveId(null);
    setStreamText('');
    setError('');
    setQuotaWarning(false);
    setQuote(null);
    setHistOpen(false);
    inputRef.current?.focus();
  };

  const handleChatScroll = () => {
    const el = chatRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distance < 80;
    autoScrollRef.current = nearBottom;
    setShowJump(!nearBottom && el.scrollHeight - el.clientHeight > 160);
  };

  const scrollToBottom = () => {
    autoScrollRef.current = true;
    setShowJump(false);
    const el = chatRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const removeSession = (sessionId: string, message: string) => {
    if (activeId === sessionId) {
      if (busy) {
        stopRequestedRef.current = true;
        abortRef.current?.abort();
      }
      setActiveId(null);
      setStreamText('');
      setError('');
      setQuote(null);
    }
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    showToast(message);
  };

  const confirmDeleteSession = () => {
    if (!deleteTarget) return;
    removeSession(deleteTarget.id, '已删除会话');
    setDeleteTarget(null);
  };

  const confirmClearAll = () => {
    if (busy) {
      stopRequestedRef.current = true;
      abortRef.current?.abort();
    }
    setSessions([]);
    setActiveId(null);
    setStreamText('');
    setError('');
    setQuote(null);
    setClearAllOpen(false);
    setHistOpen(false);
    showToast('已清空全部会话');
  };

  const startRename = (session: ChatSession) => {
    setRenameTarget(session);
    setRenameValue(session.title || '');
  };

  const submitRename = () => {
    if (!renameTarget) return;
    const title = renameValue.trim().slice(0, 60);
    if (!title) {
      showToast('会话名称不能为空');
      return;
    }
    setSessions((prev) => prev.map((s) => (s.id === renameTarget.id ? { ...s, title } : s)));
    setRenameTarget(null);
    showToast('已重命名会话');
  };

  const copyMessage = async (text: string, label = '已复制') => {
    const ok = await copyText(text);
    showToast(ok ? label : '复制失败，请手动复制');
  };

  const copyConversation = async () => {
    if (!activeSession) return;
    await copyMessage(conversationMarkdown(activeSession), '已复制整段会话');
  };

  const startQuote = (message: ChatMessage) => {
    setQuote({ role: message.role, text: message.text });
    window.setTimeout(() => inputRef.current?.focus(), 0);
    showToast(message.role === 'assistant' ? '已引用海豹 AI 回复' : '已引用消息');
  };

  const startForward = (sessionId: string, message: ChatMessage) => {
    setForwardCtx({ sessionId, message });
  };

  const forwardTo = (targetSessionId: string) => {
    if (!forwardCtx) return;
    const message = forwardCtx.message;
    const forwarded: ChatMessage = {
      id: nextMessageId(),
      role: message.role === 'assistant' ? 'assistant' : 'user',
      text: message.text,
      model: message.model,
      createdAt: Date.now(),
      forwarded: true,
    };
    if (targetSessionId === 'new') {
      const sessionId = nextMessageId();
      const title = '转发：' + (previewText(message.text, 20) || '消息');
      const session: ChatSession = { id: sessionId, title, updated: Date.now(), messages: [forwarded] };
      setSessions((prev) => [session, ...prev]);
      setActiveId(sessionId);
      setStreamText('');
      setError('');
      showToast('已转发到新会话');
    } else {
      const target = sessions.find((s) => s.id === targetSessionId);
      if (!target) return;
      setSessions((prev) => prev.map((s) => (s.id === targetSessionId ? { ...s, messages: [...s.messages, forwarded], updated: Date.now() } : s)));
      showToast('已转发到「' + (target.title || '新会话') + '」');
    }
    setForwardCtx(null);
  };

  const openWriteDialog = (sessionId: string, message: ChatMessage) => {
    setWriteError('');
    setWriteMode('append');
    const preferred = writableTarget || (writableDocs.length === 1 ? writableDocs[0] : null);
    setWriteDocId(preferred?.id ?? '');
    setWriteCtx({ sessionId, message });
  };

  const handleWrite = async () => {
    if (!writeCtx) return;
    const doc = docs.find((item) => item.id === writeDocId && item.deleted === 0);
    if (!doc || !canWriteToDoc(doc)) {
      setWriteError('请选择文字文档、电子表格或演示文稿');
      return;
    }
    if (cloudStatus === 'locked') {
      setWriteError('云空间尚未开通，请先开通云空间');
      return;
    }
    if (cloudStatus !== 'ready') {
      setWriteError('云文档尚未加载完成，请稍后重试');
      return;
    }
    setWriteBusy(true);
    setWriteError('');
    try {
      const latest = getDoc(doc.id) || doc;
      const content = await resolveAiWriteContent(latest, writeCtx.message.text, writeMode, readContent);
      const saved = await saveContent(latest, content);
      if (saved.id !== docParam) updateTargetDoc(saved.id);
      setWriteCtx(null);
      showToast((writeMode === 'replace' ? '已写入' : '已追加到') + '《' + saved.name + '》');
    } catch (writeFailure) {
      setWriteError(errorMessage(writeFailure));
    } finally {
      setWriteBusy(false);
    }
  };

  const identityBlocked = Boolean(loadError && /手机号|验证|实名|AI_IDENTITY/.test(loadError));
  const unavailable = Boolean(config && !config.available);
  const remainingPercent = quota
    ? Math.max(0, Math.min(100, typeof quota.remainingPercent === 'number'
      ? quota.remainingPercent
      : quota.available ? (quota.warn ? 15 : 100) : 0))
    : 0;
  const quotaTone = quota ? (!quota.available ? ' empty' : quota.warn ? ' low' : '') : ' loading';

  return (
    <>
      <div className="wbody">
        <aside className={'wside is-templates' + (histOpen ? ' open' : '')}>
          <button className="wnew" type="button" onClick={newSession} disabled={busy}>
            <Icon name="plus" size={17} />
            新建会话
          </button>
          <div className="wnav-sec ai-hist-head">
            <span>会话历史</span>
            {sessions.length > 0 ? (
              <button type="button" onClick={() => setClearAllOpen(true)} disabled={busy}>清空</button>
            ) : null}
          </div>
          <nav className="wnav ai-session-list" style={{ marginTop: 4 }}>
            {sortedSessions.length === 0 ? (
              <div className="ai-hist-empty">暂无历史会话，发送第一条消息后会自动保存在本机浏览器。</div>
            ) : sortedSessions.map((s) => (
              <div key={s.id} className={'ai-session' + (activeId === s.id ? ' active' : '')}>
                <button
                  type="button"
                  className="ai-session-main"
                  onClick={() => { if (!busy) { setActiveId(s.id); setError(''); setStreamText(''); setQuote(null); setHistOpen(false); } }}
                  disabled={busy && activeId !== s.id}
                  title={s.title || '新会话'}
                >
                  <span className="ai-session-title">{s.title || '新会话'}</span>
                  <small>{formatTime(s.updated)}</small>
                </button>
                <button
                  type="button"
                  className="ai-session-act"
                  aria-label={'重命名会话 ' + (s.title || '新会话')}
                  title="重命名"
                  disabled={busy}
                  onClick={(e) => { e.stopPropagation(); startRename(s); }}
                >
                  <Icon name="pen" size={13} />
                </button>
                <button
                  type="button"
                  className="ai-session-act danger"
                  aria-label={'删除会话 ' + (s.title || '新会话')}
                  title="删除会话"
                  disabled={busy}
                  onClick={(e) => { e.stopPropagation(); setDeleteTarget(s); }}
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
            ))}
          </nav>
          <div className="wnav-sp" />
          <div className="wquota">
            <div className="row">
              <b>今日剩余可用量</b>
              <span className="expand" role="button" tabIndex={0} onClick={() => navigate('/settings')} onKeyDown={(e) => { if (e.key === 'Enter') navigate('/settings'); }}>个人中心</span>
            </div>
            <div className={'bar' + quotaTone} role="progressbar" aria-label="今日剩余可用量">
              <i style={{ width: remainingPercent + '%' }} />
            </div>
            {!quota || !quota.available || quota.warn ? (
              <div className={'tip' + quotaTone}>
                {!quota ? '正在获取额度状态…' : !quota.available ? '今日可用量已用完，可开通 VIP 或明日再试' : '今日可用量即将用尽'}
              </div>
            ) : null}
          </div>
        </aside>

        <main className="wpanel">
          <div className="wpanel-head">
            <div className="wtitle-row">
              <h1>海豹 AI</h1>
              <span className="sub">
                {config?.provider?.name ? config.provider.name + (config.thinkingEnabled === false ? '' : ' · 深度思考') : '写作 · 改写 · 总结 · 问答'}
              </span>
              <div className="right">
                <button className="btn btn-outline btn-sm mobile-only" type="button" onClick={() => setHistOpen(true)} aria-label="打开会话历史">
                  <Icon name="comment" size={13} />
                  会话
                </button>
                {activeSession && messages.length > 0 ? (
                  <>
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => void copyConversation()} title="复制整段会话为 Markdown">
                      <Icon name="copy" size={13} />
                      复制全文
                    </button>
                    <button className="btn btn-ghost btn-sm ai-danger-btn" type="button" onClick={() => setDeleteTarget(activeSession)} title="删除当前会话">
                      <Icon name="trash" size={13} />
                      删除会话
                    </button>
                  </>
                ) : null}
                <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate(targetDoc ? editorRoute(targetDoc) : '/home')}>
                  <Icon name="home" size={14} />
                  返回文档
                </button>
              </div>
            </div>
          </div>

          {loadingConfig ? (
            <div className="cloud-state" style={{ flex: 1 }}>
              <span className="cloud-spin" aria-hidden="true" />
              <b>正在检查 AI 服务配置…</b>
            </div>
          ) : loadError ? (
            <div className="cloud-state" style={{ flex: 1 }}>
              <span className="cs-ic"><Icon name={identityBlocked ? 'phone' : 'sparkle'} size={22} /></span>
              <b>{identityBlocked ? '需要完成手机号验证' : '海豹 AI 暂不可用'}</b>
              <p>{identityBlocked ? '使用海豹 AI 需要先使用手机号短信验证登录。' + (account?.identityVerified ? '' : '当前账号尚未完成实名校验。') : loadError}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/home')}>返回文档</button>
                <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate('/settings')}>查看账号状态</button>
              </div>
            </div>
          ) : unavailable ? (
            <div className="cloud-state" style={{ flex: 1 }}>
              <span className="cs-ic"><Icon name="sparkle" size={22} /></span>
              <b>海豹 AI 暂不可用</b>
              <p>管理员尚未完成 AI 模型服务配置，请稍后再试。</p>
              <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/home')}>返回文档</button>
            </div>
          ) : (
            <>
              <div className="ai-target-bar">
                <span className="ai-target-label"><Icon name="doc" size={14} /> 写入目标</span>
                {cloudStatus === 'ready' ? (
                  <>
                    <select
                      className="export-select ai-target-select"
                      value={writableTarget?.id ?? ''}
                      onChange={(e) => updateTargetDoc(e.target.value)}
                      aria-label="AI 写入目标文档"
                    >
                      <option value="">不指定（写入时选择）</option>
                      {writableDocs.map((doc) => (
                        <option key={doc.id} value={doc.id}>{DOC_META[doc.docType].label} · {doc.name}</option>
                      ))}
                    </select>
                    {targetDoc ? (
                      <>
                        <span className={'ai-target-doc' + (canWriteToDoc(targetDoc) ? '' : ' bad')} title={targetDoc.name}>
                          <span className="doc-ic" style={{ background: DOC_META[targetDoc.docType].color }}>{DOC_META[targetDoc.docType].badge}</span>
                          <span className="ai-target-name">{targetDoc.name}</span>
                          {!canWriteToDoc(targetDoc) ? <small>PDF 暂不支持写入</small> : null}
                        </span>
                        <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate(editorRoute(targetDoc))}>
                          <Icon name="open" size={13} />
                          打开文档
                        </button>
                      </>
                    ) : null}
                    {writableDocs.length === 0 ? <span className="ai-target-empty">暂无云文档，可先在首页新建</span> : null}
                  </>
                ) : cloudStatus === 'locked' ? (
                  <span className="ai-target-empty">
                    云空间未开通，开通后可把 AI 输出直接写入云文档
                    <button type="button" className="ai-link-btn" onClick={() => navigate('/home')}>去开通</button>
                  </span>
                ) : cloudStatus === 'loading' ? (
                  <span className="ai-target-empty">正在加载云文档…</span>
                ) : (
                  <span className="ai-target-empty">云文档暂不可用，请稍后重试</span>
                )}
              </div>

              <div className="ai-chat-wrap">
                <div className="ai-chat" ref={chatRef} onScroll={handleChatScroll} aria-live="polite">
                  {messages.length === 0 && !busy ? (
                    <div className="ai-msg assistant">
                      <span className="ai-avatar assistant"><Icon name="sparkle" size={16} /></span>
                      <div className="ai-msg-main">
                        <div className="ai-bubble">
                          <p>你好，我是海豹 AI。可以帮你改写、润色、总结内容，或回答你的问题。回复支持 Markdown 格式，可复制、引用、转发，也可以直接写入当前打开的云文档。</p>
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {messages.map((m, idx) => {
                    const hasPrecedingUser = messages.some((item, i) => i < idx && item.role === 'user');
                    const canRegenerate = m.role === 'assistant' && !m.forwarded && hasPrecedingUser;
                    return (
                      <div key={m.id} className={'ai-msg ' + m.role}>
                        <span className={'ai-avatar ' + m.role}>{m.role === 'assistant' ? <Icon name="sparkle" size={16} /> : '海'}</span>
                        <div className="ai-msg-main">
                          <div className="ai-bubble">
                            {m.quote ? (
                              <div className="ai-quote-block">
                                <span>引用{m.quote.role === 'assistant' ? '海豹 AI' : '消息'}</span>
                                <p>{m.quote.text}</p>
                              </div>
                            ) : null}
                            {m.role === 'assistant'
                              ? <MarkdownView text={m.text} />
                              : <p className="ai-user-text">{m.text}</p>}
                            {m.stopped && m.role === 'assistant' ? <small className="ai-stopped">已停止生成</small> : null}
                            {m.forwarded ? <small className="ai-forwarded">转发内容</small> : null}
                          </div>
                          <div className="ai-actions">
                            {m.role === 'assistant' ? (
                              <>
                                <button type="button" onClick={() => void copyMessage(m.text, '已复制回复')} title="复制回复（Markdown）">
                                  <Icon name="copy" size={13} />复制
                                </button>
                                <button type="button" onClick={() => startQuote(m)} title="引用这条回复继续提问">
                                  <Icon name="comment" size={13} />引用
                                </button>
                                <button type="button" onClick={() => startForward(activeSession?.id || '', m)} title="转发到其他会话">
                                  <Icon name="share" size={13} />转发
                                </button>
                                <button type="button" onClick={() => openWriteDialog(activeSession?.id || '', m)} title="把回复写入云文档">
                                  <Icon name="cloudUpload" size={13} />写入文档
                                </button>
                                {canRegenerate ? (
                                  <button type="button" onClick={() => void regenerateAt(m.id)} disabled={busy} title="重新生成这条回复">
                                    <Icon name="refresh" size={13} />重新生成
                                  </button>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <button type="button" onClick={() => void copyMessage(m.text)} title="复制消息">
                                  <Icon name="copy" size={13} />复制
                                </button>
                                <button type="button" onClick={() => startQuote(m)} title="引用这条消息继续提问">
                                  <Icon name="comment" size={13} />引用
                                </button>
                              </>
                            )}
                            {m.createdAt || m.model ? (
                              <span className="ai-msg-meta">
                                {m.model ? <em>{m.model}</em> : null}
                                {m.createdAt ? formatTime(m.createdAt) : null}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {busy ? (
                    <div className="ai-msg assistant">
                      <span className="ai-avatar assistant"><Icon name="sparkle" size={16} /></span>
                      <div className="ai-msg-main">
                        <div className="ai-bubble">
                          {streamText ? (
                            <MarkdownView text={streamText} />
                          ) : (
                            <div className="ai-thinking">海豹 AI 正在思考…</div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
                {showJump ? (
                  <button className="ai-jump" type="button" onClick={scrollToBottom}>
                    <Icon name="chevDown" size={14} />
                    回到底部
                  </button>
                ) : null}
              </div>

              <div className="ai-composer">
                {error ? <div className="form-error" role="alert">{error}</div> : null}
                {quotaWarning ? <div className="form-notice" role="status">今日剩余可用量即将用尽，可开通 VIP 获得更多可用量。</div> : null}
                {quote ? (
                  <div className="ai-quote-chip">
                    <div className="ai-quote-chip-main">
                      <b>引用{quote.role === 'assistant' ? '海豹 AI' : '消息'}</b>
                      <span>{previewText(quote.text, 140)}</span>
                    </div>
                    <button type="button" onClick={() => setQuote(null)} aria-label="取消引用" title="取消引用">
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                ) : null}
                <div className="ai-suggest">
                  {['帮我总结一段文字', '把邮件改写得更正式', '生成周报大纲'].map((s) => (
                    <button key={s} type="button" className="pill gray" onClick={() => void send(s)} disabled={busy}>
                      {s}
                    </button>
                  ))}
                  {config?.provider?.models && config.provider.models.length > 0 ? (
                    <select
                      className="export-select"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      aria-label="选择模型"
                      style={{ marginLeft: 'auto' }}
                      disabled={busy}
                    >
                      {config.provider.models.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  ) : null}
                </div>
                <form
                  className="ai-input"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send();
                  }}
                >
                  <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="向海豹 AI 提问，Enter 发送，Shift+Enter 换行"
                    rows={2}
                    disabled={busy}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        void send();
                      }
                    }}
                  />
                  {busy ? (
                    <button className="btn btn-outline" type="button" onClick={stop}>
                      停止
                    </button>
                  ) : (
                    <button className="btn btn-primary" type="submit" disabled={!input.trim()}>
                      <Icon name="sparkle" size={15} />
                      发送
                    </button>
                  )}
                </form>
                <div className="ai-note">
                  回复由海豹 AI 服务实时生成，请自行核实重要信息。会话记录仅保存在当前浏览器；回复下方的「写入文档」可直接保存到云文档。
                </div>
              </div>
            </>
          )}
        </main>
        {histOpen ? <div className="side-backdrop show" role="presentation" onClick={() => setHistOpen(false)} /> : null}
      </div>

      {deleteTarget ? (
        <div className="mask" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="删除会话">
            <div className="modal-head">
              <h2>删除会话</h2>
              <button className="x" type="button" onClick={() => setDeleteTarget(null)} aria-label="关闭"><Icon name="close" size={16} /></button>
            </div>
            <div className="modal-body">
              <p className="single-meta" style={{ marginBottom: 0 }}>
                确定删除会话「{deleteTarget.title || '新会话'}」吗？其中的 {deleteTarget.messages.length} 条消息将一并删除，且无法恢复。
              </p>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-outline" type="button" onClick={() => setDeleteTarget(null)}>取消</button>
              <button className="btn btn-danger" type="button" onClick={confirmDeleteSession}>删除</button>
            </div>
          </div>
        </div>
      ) : null}

      {clearAllOpen ? (
        <div className="mask" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setClearAllOpen(false); }}>
          <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="清空会话">
            <div className="modal-head">
              <h2>清空所有会话</h2>
              <button className="x" type="button" onClick={() => setClearAllOpen(false)} aria-label="关闭"><Icon name="close" size={16} /></button>
            </div>
            <div className="modal-body">
              <p className="single-meta" style={{ marginBottom: 0 }}>确定清空全部 {sessions.length} 个会话吗？所有聊天记录将从本机浏览器删除，且无法恢复。</p>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-outline" type="button" onClick={() => setClearAllOpen(false)}>取消</button>
              <button className="btn btn-danger" type="button" onClick={confirmClearAll}>清空</button>
            </div>
          </div>
        </div>
      ) : null}

      {renameTarget ? (
        <div className="mask" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setRenameTarget(null); }}>
          <div className="modal modal-sm" role="dialog" aria-modal="true" aria-label="重命名会话">
            <div className="modal-head">
              <h2>重命名会话</h2>
              <button className="x" type="button" onClick={() => setRenameTarget(null)} aria-label="关闭"><Icon name="close" size={16} /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); submitRename(); }}>
              <div className="modal-body">
                <label className="field" style={{ marginBottom: 0 }}>
                  <span>会话名称</span>
                  <input autoFocus value={renameValue} onChange={(e) => setRenameValue(e.target.value)} maxLength={60} placeholder="输入会话名称" />
                </label>
              </div>
              <div className="modal-foot">
                <span className="sp" />
                <button className="btn btn-outline" type="button" onClick={() => setRenameTarget(null)}>取消</button>
                <button className="btn btn-primary" type="submit" disabled={!renameValue.trim()}>保存</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {forwardCtx ? (
        <div className="mask" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setForwardCtx(null); }}>
          <div className="modal modal-md" role="dialog" aria-modal="true" aria-label="转发消息">
            <div className="modal-head">
              <h2>转发消息</h2>
              <button className="x" type="button" onClick={() => setForwardCtx(null)} aria-label="关闭"><Icon name="close" size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="ai-forward-preview">{previewText(forwardCtx.message.text, 180)}</div>
              <div className="ai-forward-sec">选择转发目标</div>
              <div className="ai-forward-list">
                <button type="button" className="ai-forward-target new" onClick={() => forwardTo('new')}>
                  <span className="ai-forward-ic"><Icon name="plus" size={15} /></span>
                  <div><b>新建会话</b><small>把这条消息转发到一个新的对话</small></div>
                </button>
                {sortedSessions.map((s) => (
                  <button key={s.id} type="button" className="ai-forward-target" onClick={() => forwardTo(s.id)}>
                    <span className="ai-forward-ic"><Icon name="comment" size={15} /></span>
                    <div><b>{s.title || '新会话'}</b><small>{s.messages.length} 条消息 · {formatTime(s.updated)}</small></div>
                  </button>
                ))}
              </div>
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-outline" type="button" onClick={() => setForwardCtx(null)}>取消</button>
            </div>
          </div>
        </div>
      ) : null}

      {writeCtx ? (
        <div className="mask" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !writeBusy) setWriteCtx(null); }}>
          <div className="modal modal-md ai-write-modal" role="dialog" aria-modal="true" aria-label="写入云文档">
            <div className="modal-head">
              <h2>写入云文档</h2>
              <button className="x" type="button" onClick={() => setWriteCtx(null)} aria-label="关闭" disabled={writeBusy}><Icon name="close" size={16} /></button>
            </div>
            <div className="modal-body">
              <div className="ai-write-preview">
                <span>AI 输出预览</span>
                <p>{previewText(writeCtx.message.text, 220)}</p>
              </div>
              {cloudStatus === 'locked' ? (
                <div className="form-error">
                  云空间尚未开通，开通后才能把 AI 输出写入云文档。
                  <div style={{ marginTop: 8 }}>
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => { setWriteCtx(null); navigate('/home'); }}>去开通云空间</button>
                  </div>
                </div>
              ) : cloudStatus === 'loading' ? (
                <div className="form-notice">正在加载云文档，请稍候…</div>
              ) : cloudStatus !== 'ready' ? (
                <div className="form-error">云文档暂不可用，请稍后重试。</div>
              ) : writableDocs.length === 0 ? (
                <div className="form-error">
                  暂无可用云文档，请先新建文字文档、电子表格或演示文稿。
                  <div style={{ marginTop: 8 }}>
                    <button className="btn btn-outline btn-sm" type="button" onClick={() => { setWriteCtx(null); navigate('/home'); }}>前往首页</button>
                  </div>
                </div>
              ) : (
                <>
                  <label className="field">
                    <span>目标文档</span>
                    <select value={writeDocId} onChange={(e) => { setWriteDocId(e.target.value); setWriteError(''); }}>
                      <option value="">请选择要写入的文档</option>
                      {writableDocs.map((doc) => (
                        <option key={doc.id} value={doc.id}>{DOC_META[doc.docType].label} · {doc.name}</option>
                      ))}
                    </select>
                  </label>
                  {targetDoc && !canWriteToDoc(targetDoc) ? (
                    <div className="form-notice" style={{ background: '#fdf0e6', color: '#b85c12' }}>
                      当前打开的《{targetDoc.name}》是 PDF 文件，暂不支持写入，请选择其他文档。
                    </div>
                  ) : null}
                  {writeDoc ? (
                    <div className="ai-write-docinfo">
                      <span className="doc-ic" style={{ background: DOC_META[writeDoc.docType].color }}>{DOC_META[writeDoc.docType].badge}</span>
                      <div>
                        <b>{writeDoc.name}</b>
                        <small>{writeMode === 'append' ? appendHint(writeDoc.docType) : '将用 AI 输出替换该文档的全部现有内容'}</small>
                      </div>
                    </div>
                  ) : null}
                  <div className="ai-write-modes" role="radiogroup" aria-label="写入方式">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={writeMode === 'append'}
                      className={'ai-write-mode' + (writeMode === 'append' ? ' selected' : '')}
                      onClick={() => setWriteMode('append')}
                    >
                      <b>追加到文档</b>
                      <small>{writeDoc ? appendHint(writeDoc.docType) : '保留原内容，在末尾追加 AI 输出'}</small>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={writeMode === 'replace'}
                      className={'ai-write-mode danger' + (writeMode === 'replace' ? ' selected' : '')}
                      onClick={() => setWriteMode('replace')}
                    >
                      <b>覆盖原内容</b>
                      <small>用 AI 输出替换文档现有内容，保存后不可撤销</small>
                    </button>
                  </div>
                  {writeMode === 'replace' ? (
                    <div className="form-error" style={{ background: '#fdf0e6', color: '#b85c12' }}>
                      覆盖操作会清空该文档原有内容，请确认文档无误后再继续。
                    </div>
                  ) : null}
                  {writeError ? <div className="form-error" role="alert">{writeError}</div> : null}
                </>
              )}
            </div>
            <div className="modal-foot">
              <span className="sp" />
              <button className="btn btn-outline" type="button" onClick={() => setWriteCtx(null)} disabled={writeBusy}>取消</button>
              <button
                className={writeMode === 'replace' ? 'btn btn-danger' : 'btn btn-primary'}
                type="button"
                onClick={() => void handleWrite()}
                disabled={writeBusy || cloudStatus !== 'ready' || !writeDoc || !canWriteToDoc(writeDoc)}
              >
                {writeBusy ? '正在写入…' : writeMode === 'replace' ? '确认覆盖并写入' : '写入文档'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </>
  );
}
