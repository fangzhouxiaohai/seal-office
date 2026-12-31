export interface MarkdownOptions {
  /** 为 false 时生成适合写入云文档的干净 HTML，不包含复制按钮等交互元素。 */
  interactive?: boolean;
}

interface ListItemNode {
  text: string;
  ordered: boolean;
  indent: number;
  task: 'unchecked' | 'checked' | null;
  children: ListItemNode[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(raw: string): string | null {
  const value = raw.trim();
  if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) return value;
  return null;
}

function renderInline(raw: string): string {
  if (!raw) return '';
  const tokens: string[] = [];
  const stash = (html: string) => {
    const key = '\u0000T' + tokens.length + '\u0000';
    tokens.push(html);
    return key;
  };

  let text = raw.replace(/\r\n?/g, '\n');

  // 行内代码优先保护，避免其中的星号、链接被继续解析。
  text = text.replace(/(`+)([^`\n]+?)\1/g, (_match, _fence, code: string) => stash('<code>' + escapeHtml(code.trim()) + '</code>'));

  // 图片转为安全链接，避免在页面内加载外链图片。
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g, (_match, alt: string, url: string) => {
    const href = safeHref(url);
    if (!href) return alt || '';
    return stash('<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(alt || '图片') + '</a>');
  });

  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g, (_match, label: string, url: string) => {
    const href = safeHref(url);
    const labelHtml = renderInline(label);
    if (!href) return stash(labelHtml);
    return stash('<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' + labelHtml + '</a>');
  });

  text = escapeHtml(text);

  // 裸链接自动识别。
  text = text.replace(/(^|[\s(（])(https?:\/\/[^\s<)）]+)/g, (match, prefix: string, url: string) => {
    let clean = url;
    let suffix = '';
    const trailing = /[.,;:!?，。；：！？）)]+$/.exec(clean);
    if (trailing) {
      suffix = trailing[0];
      clean = clean.slice(0, -suffix.length);
    }
    if (!clean) return match;
    return prefix + stash('<a href="' + clean + '" target="_blank" rel="noopener noreferrer">' + clean + '</a>') + suffix;
  });

  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~\n]+)~~/g, '<s>$1</s>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');

  // 还原占位符，允许链接文字里嵌套行内代码等格式。
  for (let i = 0; i < 3 && /\u0000T\d+\u0000/.test(text); i += 1) {
    text = text.replace(/\u0000T(\d+)\u0000/g, (_match, index: string) => tokens[Number(index)] ?? '');
  }
  return text;
}

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|')) value = value.slice(0, -1);
  return value.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  if (!line.includes('-')) return false;
  const cells = splitTableRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function tableAlign(cell: string): string {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  if (left && right) return ' style="text-align:center"';
  if (right) return ' style="text-align:right"';
  if (left) return ' style="text-align:left"';
  return '';
}

function renderListNodes(nodes: ListItemNode[], interactive: boolean): string {
  if (nodes.length === 0) return '';
  let out = '';
  let tag: 'ul' | 'ol' | '' = '';
  for (const node of nodes) {
    const nextTag = node.ordered ? 'ol' : 'ul';
    if (tag !== nextTag) {
      if (tag) out += '</' + tag + '>';
      tag = nextTag;
      out += '<' + tag + '>';
    }
    let taskPrefix = '';
    if (node.task) {
      if (interactive) {
        taskPrefix = '<span class="md-task ' + node.task + '" aria-hidden="true">' + (node.task === 'checked' ? '✓' : '○') + '</span>';
      } else {
        taskPrefix = node.task === 'checked' ? '✓ ' : '○ ';
      }
    }
    out += '<li' + (node.task ? ' class="md-task-item"' : '') + '>' + taskPrefix + renderInline(node.text);
    if (node.children.length > 0) out += renderListNodes(node.children, interactive);
    out += '</li>';
  }
  if (tag) out += '</' + tag + '>';
  return out;
}

function isBlockStart(line: string, nextLine: string | undefined): boolean {
  const value = line.trim();
  if (!value) return true;
  if (/^\s*(`{3,}|~{3,})/.test(line)) return true;
  if (/^#{1,6}\s+/.test(value)) return true;
  if (/^(\*\s*){3,}$|^(\-\s*){3,}$|^(\_\s*){3,}$/.test(value)) return true;
  if (/^>/.test(value)) return true;
  if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) return true;
  if (value.includes('|') && nextLine !== undefined && isTableSeparator(nextLine)) return true;
  return false;
}

export function renderMarkdown(markdown: string, options: MarkdownOptions = {}): string {
  const interactive = options.interactive !== false;
  const lines = (markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 围栏代码块（未闭合时也按代码块渲染，便于流式输出时保持稳定）。
    const fence = /^\s*(`{3,}|~{3,})\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const length = fence[1].length;
      const lang = fence[2] || '';
      const codeLines: string[] = [];
      i += 1;
      const closeRe = new RegExp('^\\s*' + (marker === '`' ? '`' : '~') + '{' + length + ',}\\s*$');
      while (i < lines.length) {
        if (closeRe.test(lines[i])) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const code = escapeHtml(codeLines.join('\n'));
      if (interactive) {
        html.push(
          '<div class="md-code">'
          + '<div class="md-code-head"><span>' + escapeHtml(lang || '代码') + '</span>'
          + '<button type="button" class="md-code-copy">复制代码</button></div>'
          + '<pre><code' + (lang ? ' class="language-' + escapeHtml(lang) + '"' : '') + '>' + code + '</code></pre>'
          + '</div>',
        );
      } else {
        html.push('<pre><code>' + code + '</code></pre>');
      }
      continue;
    }

    // 标题
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      html.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
      i += 1;
      continue;
    }

    // 分隔线
    if (/^(\*\s*){3,}$|^(\-\s*){3,}$|^(\_\s*){3,}$/.test(trimmed)) {
      html.push('<hr>');
      i += 1;
      continue;
    }

    // 表格
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      const separators = splitTableRow(lines[i + 1]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        if (/^\s*(`{3,}|~{3,})/.test(rowLine) || /^#{1,6}\s+/.test(rowLine.trim())) break;
        rows.push(splitTableRow(rowLine));
        i += 1;
      }
      let table = '<div class="md-table-wrap"><table><thead><tr>';
      headers.forEach((header, index) => {
        table += '<th' + tableAlign(separators[index] || '') + '>' + renderInline(header) + '</th>';
      });
      table += '</tr></thead><tbody>';
      rows.forEach((row) => {
        table += '<tr>';
        headers.forEach((_header, index) => {
          table += '<td' + tableAlign(separators[index] || '') + '>' + renderInline(row[index] || '') + '</td>';
        });
        table += '</tr>';
      });
      table += '</tbody></table></div>';
      html.push(table);
      continue;
    }

    // 引用
    if (/^\s*>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      html.push('<blockquote>' + renderMarkdown(quoteLines.join('\n'), options) + '</blockquote>');
      continue;
    }

    // 列表（支持缩进嵌套与任务列表）
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const items: ListItemNode[] = [];
      while (i < lines.length) {
        const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!match) break;
        const indent = match[1].replace(/\t/g, '  ').length;
        const ordered = /\d/.test(match[2]);
        let content = match[3];
        let task: 'unchecked' | 'checked' | null = null;
        const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(content);
        if (taskMatch) {
          task = taskMatch[1].toLowerCase() === 'x' ? 'checked' : 'unchecked';
          content = taskMatch[2];
        }
        items.push({ text: content, ordered, indent, task, children: [] });
        i += 1;
      }
      const roots: ListItemNode[] = [];
      const stack: ListItemNode[] = [];
      for (const item of items) {
        while (stack.length > 0 && item.indent <= stack[stack.length - 1].indent) stack.pop();
        if (stack.length > 0) stack[stack.length - 1].children.push(item);
        else roots.push(item);
        stack.push(item);
      }
      html.push(renderListNodes(roots, interactive));
      continue;
    }

    // 段落
    const paragraph: string[] = [];
    while (i < lines.length) {
      const current = lines[i];
      if (!current.trim()) break;
      if (paragraph.length > 0 && isBlockStart(current, lines[i + 1])) break;
      paragraph.push(current.trim());
      i += 1;
    }
    if (paragraph.length === 0) {
      i += 1;
      continue;
    }
    html.push('<p>' + paragraph.map((item) => renderInline(item)).join('<br>') + '</p>');
  }

  return html.join('') || '';
}
