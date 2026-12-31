import { useMemo, useRef } from 'react';
import type { MouseEvent } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { copyText } from '../lib/clipboard';

export function MarkdownView({ text, className = '' }: { text: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(text || ''), [text]);
  const rootRef = useRef<HTMLDivElement>(null);

  const onClick = async (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest('.md-code-copy') as HTMLButtonElement | null;
    if (!button || !rootRef.current) return;
    const code = button.closest('.md-code')?.querySelector('pre code')?.textContent ?? '';
    if (!code) return;
    const ok = await copyText(code);
    const previous = button.textContent || '复制代码';
    button.textContent = ok ? '已复制' : '复制失败';
    button.disabled = true;
    window.setTimeout(() => {
      if (button.isConnected) {
        button.textContent = previous;
        button.disabled = false;
      }
    }, 1500);
  };

  return (
    <div
      ref={rootRef}
      className={'md-body ' + className}
      onClick={(event) => void onClick(event)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
