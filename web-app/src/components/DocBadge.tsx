import { DOC_META } from '../data/docMeta';
import type { DocType } from '../types';

export function DocBadge({ type, size = 30 }: { type: DocType; size?: number }) {
  const meta = DOC_META[type];
  const fontSize = meta.badge.length > 1 ? (size >= 30 ? 9.5 : 8) : size >= 30 ? 13 : 10;
  return (
    <span
      className="doc-ic"
      style={{
        background: meta.color,
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.23),
        fontSize,
        display: 'grid',
        placeItems: 'center',
        color: '#fff',
        fontWeight: 700,
        flex: 'none',
      }}
    >
      {meta.badge}
    </span>
  );
}
