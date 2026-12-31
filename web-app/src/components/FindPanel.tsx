import { useEffect } from 'react';
import { Icon } from './Icon';

interface FindPanelProps {
  open: boolean;
  onClose: () => void;
  value: string;
  onValueChange: (value: string) => void;
  replacement: string;
  onReplacementChange: (value: string) => void;
  count: number;
  onReplaceAll: () => void;
  hint?: string;
}

export function FindPanel({ open, onClose, value, onValueChange, replacement, onReplacementChange, count, onReplaceAll, hint }: FindPanelProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="find-panel" role="dialog" aria-label="查找和替换">
      <div className="find-row">
        <input
          autoFocus
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          placeholder="查找内容"
          aria-label="查找内容"
        />
        <span className="find-count">{value ? '找到 ' + count + ' 处' : '输入关键词'}</span>
        <button type="button" className="x" onClick={onClose} aria-label="关闭查找替换"><Icon name="close" size={15} /></button>
      </div>
      <div className="find-row">
        <input
          value={replacement}
          onChange={(e) => onReplacementChange(e.target.value)}
          placeholder="替换为"
          aria-label="替换为"
          onKeyDown={(e) => { if (e.key === 'Enter' && count > 0) onReplaceAll(); }}
        />
        <button type="button" className="btn btn-primary btn-sm" onClick={onReplaceAll} disabled={!value || count === 0}>全部替换</button>
      </div>
      {hint ? <div className="find-hint">{hint}</div> : null}
    </div>
  );
}
