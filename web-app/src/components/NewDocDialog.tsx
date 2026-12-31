import { useEffect } from 'react';
import { DOC_META } from '../data/docMeta';
import { MOCK_TEMPLATES } from '../data/mock';
import type { DocType, TemplateItem } from '../types';
import { Icon } from './Icon';

const NEW_TYPES: DocType[] = ['word', 'sheet', 'ppt'];

interface NewDocDialogProps {
  open: boolean;
  busyType?: string;
  onClose: () => void;
  onCreate: (type: DocType) => void;
  onUseTemplate: (tpl: TemplateItem) => void;
  onImport: () => void;
}

export function NewDocDialog({ open, busyType, onClose, onCreate, onUseTemplate, onImport }: NewDocDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyType) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, busyType]);

  if (!open) return null;
  const busy = Boolean(busyType);

  return (
    <div className="mask" role="dialog" aria-modal="true" aria-label="新建文档" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal newdoc-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>新建</h2>
          <button className="x" type="button" onClick={onClose} disabled={busy} aria-label="关闭">
            <Icon name="close" size={17} />
          </button>
        </div>
        <div className="modal-body">
          <div className="newdoc-grid">
            {NEW_TYPES.map((type) => {
              const meta = DOC_META[type];
              return (
                <button key={type} type="button" className="newdoc-item" disabled={busy} onClick={() => onCreate(type)}>
                  <span className="newdoc-ic" style={{ background: meta.color, fontSize: meta.badge.length > 1 ? 10 : 14 }}>
                    {meta.badge}
                  </span>
                  <span>
                    <b>{meta.label}</b>
                    <small>{busyType === type ? '创建中…' : '在线新建'}</small>
                  </span>
                </button>
              );
            })}
            <button type="button" className="newdoc-item" disabled={busy} onClick={onImport}>
              <span className="newdoc-ic" style={{ background: 'var(--pdf)' }}>
                <Icon name="cloudUpload" size={17} />
              </span>
              <span>
                <b>导入文件</b>
                <small>Word / 表格 / PDF / 文本</small>
              </span>
            </button>
          </div>
          <div className="newdoc-sec">最近使用模板</div>
          <div className="newdoc-tpls">
            {MOCK_TEMPLATES.slice(0, 4).map((tpl) => (
              <button key={tpl.id} type="button" disabled={busy} onClick={() => onUseTemplate(tpl)}>
                <span className={'newdoc-tpl-cover tone-' + tpl.tone}>
                  <i />
                  <i />
                  <i />
                </span>
                <b>{tpl.title}</b>
                <small>{busyType === 'tpl-' + tpl.id ? '创建中…' : DOC_META[tpl.type].label + '模板'}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}