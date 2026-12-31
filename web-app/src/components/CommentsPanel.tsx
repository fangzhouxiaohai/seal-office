import { useEffect, useState } from 'react';
import type { CloudDoc } from '../cloud/content';
import { useCloud } from '../cloud/CloudContext';
import { useAuth } from '../auth/AuthContext';
import { errorMessage } from '../services/api';
import { formatDateTime } from '../lib/format';
import { randomId } from '../lib/crypto';
import { Icon } from './Icon';

export interface DocCommentReply {
  id: string;
  author: string;
  text: string;
  created: number;
}

export interface DocComment {
  id: string;
  author: string;
  text: string;
  created: number;
  resolved?: boolean;
  replies?: DocCommentReply[];
}

export function readComments(meta: unknown): DocComment[] {
  if (!meta || typeof meta !== 'object') return [];
  const raw = (meta as Record<string, unknown>).comments;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is DocComment => Boolean(item) && typeof item === 'object' && typeof (item as DocComment).id === 'string' && typeof (item as DocComment).text === 'string')
    .map((item) => ({
      id: item.id,
      author: typeof item.author === 'string' ? item.author : '我',
      text: item.text,
      created: Number(item.created) || Date.now(),
      resolved: Boolean(item.resolved),
      replies: Array.isArray(item.replies)
        ? item.replies.filter((reply) => reply && typeof reply.text === 'string').map((reply) => ({
          id: String(reply.id || randomId()),
          author: typeof reply.author === 'string' ? reply.author : '我',
          text: reply.text,
          created: Number(reply.created) || Date.now(),
        }))
        : [],
    }));
}

export function countOpenComments(meta: unknown): number {
  return readComments(meta).filter((item) => !item.resolved).length;
}

interface CommentsPanelProps {
  open: boolean;
  doc: CloudDoc | null;
  onClose: () => void;
}

export function CommentsPanel({ open, doc, onClose }: CommentsPanelProps) {
  const { updateMeta } = useCloud();
  const { user } = useAuth();
  const [comments, setComments] = useState<DocComment[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const author = user?.name || '我';

  useEffect(() => {
    if (!open) return;
    setComments(readComments(doc?.meta));
    setError('');
    setText('');
    setReplyTo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, doc?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !doc) return null;

  const persist = async (next: DocComment[]) => {
    setComments(next);
    setSaving(true);
    setError('');
    try {
      await updateMeta(doc, { comments: next });
    } catch (saveError) {
      setError(errorMessage(saveError));
      setComments(readComments(doc.meta));
    } finally {
      setSaving(false);
    }
  };

  const addComment = () => {
    const clean = text.trim();
    if (!clean || saving) return;
    const next: DocComment[] = [
      ...comments,
      { id: randomId(), author, text: clean, created: Date.now(), resolved: false, replies: [] },
    ];
    setText('');
    void persist(next);
  };

  const toggleResolved = (id: string) => {
    if (saving) return;
    void persist(comments.map((item) => (item.id === id ? { ...item, resolved: !item.resolved } : item)));
  };

  const removeComment = (id: string) => {
    if (saving) return;
    if (!window.confirm('确定删除这条评论及其回复吗？')) return;
    void persist(comments.filter((item) => item.id !== id));
  };

  const addReply = (id: string) => {
    const clean = replyText.trim();
    if (!clean || saving) return;
    void persist(comments.map((item) => (item.id === id
      ? { ...item, replies: [...(item.replies ?? []), { id: randomId(), author, text: clean, created: Date.now() }] }
      : item)));
    setReplyText('');
    setReplyTo(null);
  };

  const openCount = comments.filter((item) => !item.resolved).length;
  const resolvedCount = comments.length - openCount;
  const visible = comments.filter((item) => showResolved || !item.resolved);

  return (
    <div className="comments-layer">
      <div className="comments-backdrop" role="presentation" onClick={onClose} />
      <aside className="comments-drawer" role="dialog" aria-modal="true" aria-label="文档评论">
        <div className="comments-head">
          <div>
            <h2>评论</h2>
            <small>{openCount} 条未解决{resolvedCount > 0 ? ' · ' + resolvedCount + ' 条已解决' : ''}</small>
          </div>
          <button type="button" className="x" onClick={onClose} aria-label="关闭评论"><Icon name="close" size={17} /></button>
        </div>
        {resolvedCount > 0 ? (
          <button type="button" className="comments-filter" onClick={() => setShowResolved((v) => !v)}>
            {showResolved ? '隐藏已解决评论' : '显示已解决评论（' + resolvedCount + '）'}
          </button>
        ) : null}
        {error ? <div className="form-error" role="alert">{error}</div> : null}
        <div className="comments-list">
          {visible.length === 0 ? (
            <div className="comments-empty">
              <Icon name="comment" size={22} />
              <b>还没有评论</b>
              <p>在下方输入批注或疑问，评论会加密保存到文档并同步到其他设备。</p>
            </div>
          ) : visible.map((item) => (
            <article key={item.id} className={'comment-card' + (item.resolved ? ' resolved' : '')}>
              <div className="comment-meta">
                <b>{item.author}</b>
                <span>{formatDateTime(item.created)}</span>
                {item.resolved ? <em>已解决</em> : null}
              </div>
              <p className="comment-text">{item.text}</p>
              {(item.replies ?? []).map((reply) => (
                <div key={reply.id} className="comment-reply">
                  <div className="comment-meta"><b>{reply.author}</b><span>{formatDateTime(reply.created)}</span></div>
                  <p className="comment-text">{reply.text}</p>
                </div>
              ))}
              {replyTo === item.id ? (
                <div className="comment-reply-form">
                  <input
                    autoFocus
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="回复评论…"
                    onKeyDown={(e) => { if (e.key === 'Enter') addReply(item.id); }}
                  />
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => addReply(item.id)} disabled={!replyText.trim() || saving}>回复</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReplyTo(null); setReplyText(''); }}>取消</button>
                </div>
              ) : null}
              <div className="comment-actions">
                <button type="button" onClick={() => { setReplyTo(item.id); setReplyText(''); }}>回复</button>
                <button type="button" onClick={() => toggleResolved(item.id)}>{item.resolved ? '重新打开' : '标记解决'}</button>
                <button type="button" className="danger" onClick={() => removeComment(item.id)}>删除</button>
              </div>
            </article>
          ))}
        </div>
        <div className="comment-composer">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="添加评论，Ctrl/⌘ + Enter 发送"
            aria-label="添加评论"
            onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') addComment(); }}
          />
          <button type="button" className="btn btn-primary btn-sm" onClick={addComment} disabled={!text.trim() || saving}>
            {saving ? '保存中…' : '发表评论'}
          </button>
        </div>
      </aside>
    </div>
  );
}
