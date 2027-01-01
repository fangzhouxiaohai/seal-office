import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { DOC_META } from '../../data/docMeta';
import type { DocType } from '../../types';
import { Icon } from '../Icon';

interface EditorShellProps {
  type: DocType;
  name: string;
  saved?: string;
  saveTone?: 'ok' | 'busy' | 'error';
  tabs?: string[];
  activeTab?: string;
  onTabChange?: (tab: string) => void;
  toolbar?: ReactNode;
  children: ReactNode;
  statusLeft?: ReactNode;
  statusRight?: ReactNode;
  onRename?: () => void;
  onShare?: () => void;
  shareBusy?: boolean;
  headerExtra?: ReactNode;
  initial?: string;
  docId?: string;
  onComments?: () => void;
  commentCount?: number;
}

export function EditorShell({
  type, name, saved, saveTone = 'ok', tabs, activeTab, onTabChange, toolbar, children, statusLeft, statusRight,
  onRename, onShare, shareBusy, headerExtra, initial = '海', docId, onComments, commentCount = 0,
}: EditorShellProps) {
  const meta = DOC_META[type];
  const aiHref = docId ? `/ai?doc=${encodeURIComponent(docId)}` : '/ai';
  const saveIcon = saveTone === 'busy' ? 'sync' : saveTone === 'error' ? 'help' : 'cloudCheck';
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  return (
    <div className="editor-page">
      <header className="ed-top">
        <div className="ed-top-left">
          <Link to="/home" className="ed-logo" title="返回首页" aria-label="返回首页">
            <img src={import.meta.env.BASE_URL + 'logo.png'} alt="" />
          </Link>
          <span className="doc-ic" style={{ background: meta.color }}>
            {meta.badge}
          </span>
          {onRename ? (
            <button className="doc-title" type="button" title="点击重命名" onClick={onRename}>
              {name}
            </button>
          ) : (
            <span className="doc-title" title={name}>{name}</span>
          )}
        </div>
        {tabs && tabs.length > 0 ? (
          <nav className="ed-tabs" aria-label="功能选项卡">
            {tabs.map((t) => (
              <button key={t} type="button" className={'ed-tab' + (activeTab === t ? ' active' : '')} onClick={() => onTabChange?.(t)}>
                {t}
              </button>
            ))}
          </nav>
        ) : null}
        <div className="ed-top-right">
          <span className={'ed-save tone-' + saveTone} title={saved}>
            <Icon name={saveIcon} size={14} />
            <span>{saved ?? '已保存到云端'}</span>
          </span>
          {headerExtra}
          {onComments ? (
            <button className="btn btn-ghost btn-sm ed-comment-btn" type="button" onClick={onComments} title="文档评论" aria-label={commentCount > 0 ? '文档评论，' + commentCount + ' 条未解决' : '文档评论'}>
              <Icon name="comment" size={14} />
              评论
              {commentCount > 0 ? <span className="ed-comment-count">{commentCount}</span> : null}
            </button>
          ) : null}
          <div className="ed-avatars" aria-label="当前账号">
            <span className="wavatar">{initial}</span>
          </div>
          <Link to={aiHref} className="btn btn-ai btn-sm" title={docId ? '让海豹 AI 处理当前文档，并把输出写回这里' : '打开海豹 AI'}>
            <Icon name="sparkle" size={14} />
            AI
          </Link>
          {onShare ? (
            <button className="btn btn-outline btn-sm" type="button" onClick={onShare} disabled={shareBusy}>
              <Icon name="share" size={14} />
              {shareBusy ? '处理中…' : '分享'}
            </button>
          ) : null}
        </div>
      </header>
      {toolbar ? (
        <div className={'ed-toolbar-wrap' + (toolbarCollapsed ? ' collapsed' : '')}>
          {!toolbarCollapsed ? <div className="ed-ribbon">{toolbar}</div> : null}
          <button
            type="button"
            className="ed-ribbon-toggle"
            onClick={() => setToolbarCollapsed((v) => !v)}
            title={toolbarCollapsed ? '展开工具栏' : '收起工具栏'}
            aria-label={toolbarCollapsed ? '展开工具栏' : '收起工具栏'}
            aria-expanded={!toolbarCollapsed}
          >
            <Icon name="chevDown" size={14} />
            <span>{toolbarCollapsed ? '展开工具栏' : '收起工具栏'}</span>
          </button>
        </div>
      ) : null}
      {children}
      <footer className="ed-status">
        <div className="ed-status-l">{statusLeft}</div>
        <span className="sp" />
        <div className="ed-status-r">{statusRight}</div>
      </footer>
    </div>
  );
}

export function RibbonGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="rg">
      <div className="rg-btns">{children}</div>
      <div className="rg-name">{name}</div>
    </div>
  );
}

export function ToolButton({
  icon,
  label,
  active,
  title,
  onClick,
  small,
}: {
  icon: string;
  label?: string;
  active?: boolean;
  title?: string;
  onClick?: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      className={'rbtn' + (active ? ' active' : '') + (small ? ' small' : '')}
      title={title ?? label}
      aria-label={title ?? label}
      aria-pressed={active}
      onMouseDown={(e) => {
        if (onClick) e.preventDefault();
      }}
      onClick={onClick}
    >
      <Icon name={icon} size={17} />
      {label ? <span>{label}</span> : null}
    </button>
  );
}