import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useAuth } from '../auth/AuthContext';
import { apiFetch, apiJson, errorMessage } from '../services/api';
import { formatTime } from '../lib/format';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  stopped?: boolean;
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

const STORAGE_KEY = 'seal-web-ai-sessions';

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages)).slice(0, 30);
  } catch {
    return [];
  }
}

function saveSessions(list: ChatSession[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 30)));
  } catch {
    /* 本地存储不可用时忽略 */
  }
}

function nextMessageId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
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

export function AssistantPage() {
  const navigate = useNavigate();
  const { account } = useAuth();
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [quota, setQuota] = useState<AiQuota | null>(null);
  const [model, setModel] = useState('');
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const streamEndRef = useRef<HTMLDivElement>(null);

  const activeSession = sessions.find((s) => s.id === activeId) ?? null;
  const messages = activeSession?.messages ?? [];
  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => b.updated - a.updated), [sessions]);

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

  useEffect(() => () => { abortRef.current?.abort(); }, []);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ block: 'end' });
  }, [streamText, messages.length, busy]);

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

  const send = async (text?: string, baseMessages?: ChatMessage[]) => {
    const content = (text ?? input).trim();
    if (!content || busy) return;
    if (!config?.available) {
      setError('海豹 AI 暂不可用，请稍后重试');
      return;
    }
    setError('');
    setQuotaWarning(false);
    const prior = baseMessages ?? messages;
    const userMsg: ChatMessage = { id: nextMessageId(), role: 'user', text: content };
    const nextMessages = [...prior, userMsg];
    let sessionId = activeId;
    if (sessionId) {
      persistSessionMessages(sessionId, nextMessages);
    } else {
      sessionId = nextMessageId();
      const session: ChatSession = { id: sessionId, title: content.slice(0, 28), updated: Date.now(), messages: nextMessages };
      setSessions((prev) => [session, ...prev]);
      setActiveId(sessionId);
    }
    const finalSessionId = sessionId;
    setInput('');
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
          messages: nextMessages.map((m) => ({ role: m.role, content: m.text })),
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
          try {
            const event = JSON.parse(payload) as Record<string, unknown>;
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
          } catch (parseError) {
            if (parseError instanceof Error && parseError.message && !/JSON|Unexpected|token/i.test(parseError.message)) {
              throw parseError;
            }
          }
        }
      }
      const reply: ChatMessage = { id: nextMessageId(), role: 'assistant', text: full.trim() || '（模型没有返回可显示的文字内容）' };
      persistSessionMessages(finalSessionId, [...nextMessages, reply]);
      setStreamText('');
    } catch (sendError) {
      if (stopRequestedRef.current) {
        const reply: ChatMessage = { id: nextMessageId(), role: 'assistant', text: full.trim() || '已停止生成', stopped: true };
        if (full.trim()) persistSessionMessages(finalSessionId, [...nextMessages, reply]);
        setStreamText('');
      } else {
        setError(errorMessage(sendError));
        if (full.trim()) {
          const reply: ChatMessage = { id: nextMessageId(), role: 'assistant', text: full, stopped: true };
          persistSessionMessages(finalSessionId, [...nextMessages, reply]);
        }
        setStreamText('');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
      void refreshQuota();
    }
  };

  const stop = () => {
    stopRequestedRef.current = true;
    abortRef.current?.abort();
  };

  const regenerate = async () => {
    if (busy || messages.length === 0) return;
    let lastUserIndex = -1;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user') { lastUserIndex = i; break; }
    }
    if (lastUserIndex < 0) return;
    const lastUser = messages[lastUserIndex];
    const base = messages.slice(0, lastUserIndex);
    if (activeId) persistSessionMessages(activeId, base);
    await send(lastUser.text, base);
  };

  const newSession = () => {
    if (busy) return;
    setActiveId(null);
    setStreamText('');
    setError('');
    setQuotaWarning(false);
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
    <div className="wbody">
      <aside className="wside is-templates">
        <button className="wnew" type="button" onClick={newSession} disabled={busy}>
          <Icon name="plus" size={17} />
          新建会话
        </button>
        <div className="wnav-sec">会话历史</div>
        <nav className="wnav" style={{ marginTop: 4 }}>
          {sortedSessions.length === 0 ? (
            <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--t3)', lineHeight: 1.6 }}>暂无历史会话，发送第一条消息后会自动保存在本机浏览器。</div>
          ) : sortedSessions.map((s) => (
            <button
              key={s.id}
              type="button"
              className={'wnav-item' + (activeId === s.id ? ' active' : '')}
              onClick={() => { if (!busy) { setActiveId(s.id); setError(''); setStreamText(''); } }}
              style={{ height: 'auto', padding: '8px 10px', alignItems: 'flex-start', flexDirection: 'column', gap: 2 }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', whiteSpace: 'nowrap' }}>{s.title || '新会话'}</span>
              <small style={{ fontSize: 11, color: 'var(--t3)', fontWeight: 400 }}>{formatTime(s.updated)}</small>
            </button>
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
              <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/home')}>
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
            <div className="ai-chat" aria-live="polite">
              {messages.length === 0 && !busy ? (
                <div className="ai-msg assistant">
                  <span className="ai-avatar assistant"><Icon name="sparkle" size={16} /></span>
                  <div className="ai-bubble">
                    <p>你好，我是海豹 AI。可以帮你改写、润色、总结内容，或回答你的问题。请选择下方快捷提问，或直接输入你的需求。</p>
                  </div>
                </div>
              ) : null}
              {messages.map((m) => (
                <div key={m.id} className={'ai-msg ' + m.role}>
                  <span className={'ai-avatar ' + m.role}>{m.role === 'assistant' ? <Icon name="sparkle" size={16} /> : '海'}</span>
                  <div className="ai-bubble">
                    <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>
                    {m.stopped && m.role === 'assistant' ? <small style={{ color: 'var(--t3)' }}>已停止生成</small> : null}
                  </div>
                </div>
              ))}
              {busy ? (
                <div className="ai-msg assistant">
                  <span className="ai-avatar assistant"><Icon name="sparkle" size={16} /></span>
                  <div className="ai-bubble">
                    {streamText ? (
                      <p style={{ whiteSpace: 'pre-wrap' }}>{streamText}</p>
                    ) : (
                      <div className="ai-thinking">海豹 AI 正在思考…</div>
                    )}
                  </div>
                </div>
              ) : null}
              <div ref={streamEndRef} />
            </div>

            <div className="ai-composer">
              {error ? <div className="form-error" role="alert">{error}</div> : null}
              {quotaWarning ? <div className="form-notice" role="status">今日剩余可用量即将用尽，可开通 VIP 获得更多可用量。</div> : null}
              {messages.length > 0 && !busy && messages[messages.length - 1].role === 'assistant' ? (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                  <button className="btn btn-ghost btn-sm" type="button" onClick={() => void regenerate()}>
                    <Icon name="refresh" size={13} />
                    重新生成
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
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="向海豹 AI 提问，Enter 发送，Shift+Enter 换行"
                  rows={2}
                  disabled={busy}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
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
                回复由海豹 AI 服务实时生成，请自行核实重要信息。会话记录仅保存在当前浏览器。
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}