import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { extractTurns, getConversationTitle } from './adapters';

function createTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    hr: '***',
  });
  td.use(gfm);
  return td;
}

function readTexFromNode(node: HTMLElement): string | null {
  const direct = node.getAttribute('data-math');
  if (direct && direct.trim()) return direct.trim();
  const ann = node.querySelector('annotation[encoding="application/x-tex"]');
  if (ann?.textContent?.trim()) return ann.textContent.trim();
  return null;
}

function sanitizeTexForTable(tex: string): string {
  return tex
    .replace(/\r?\n+/g, ' ')
    .replace(/\\\|/g, '\\Vert ')
    .replace(/\|/g, '\\vert ')
    .trim();
}

function escapeLiteralPipesInCell(cell: HTMLElement): void {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }
  for (const t of textNodes) {
    if (t.nodeValue && t.nodeValue.includes('|')) {
      t.nodeValue = t.nodeValue.replace(/\|/g, 'XZQPIPETOKEN');
    }
  }
}

function convertElementToMarkdown(sourceEl: HTMLElement): string {
  const clone = sourceEl.cloneNode(true) as HTMLElement;
  const mathTokens = new Map<string, string>();
  let tokenIdx = 0;

  const makeToken = (replacement: string): string => {
    const key = `XZQMATHTOKEN${tokenIdx++}END`;
    mathTokens.set(key, replacement);
    return key;
  };

  // 1. 移除按钮、复制工具栏等干扰节点
  clone
    .querySelectorAll('button, .copy-code-button, [role="button"], svg.icon, style, script')
    .forEach((el) => el.remove());

  // 2. 优先处理表格单元格内部的公式（降级为单行行内公式并转义竖线）
  clone
    .querySelectorAll<HTMLElement>(
      'td .katex-display, th .katex-display, td .math-block, th .math-block, td .katex, th .katex, td .math-inline, th .math-inline'
    )
    .forEach((node) => {
      if (!node.isConnected) return;
      const tex = readTexFromNode(node);
      if (tex) {
        const safe = sanitizeTexForTable(tex);
        node.replaceWith(document.createTextNode(makeToken(`$${safe}$`)));
      }
    });

  // 3. 清洗表格单元格内的换行、多段落以及普通文本中的竖线 |
  clone.querySelectorAll<HTMLElement>('td, th').forEach((cell) => {
    cell.querySelectorAll('br').forEach((br) => {
      br.replaceWith(document.createTextNode('XZQBRTOKEN'));
    });
    const paras = Array.from(cell.querySelectorAll('p, li'));
    if (paras.length > 1) {
      paras.forEach((p, idx) => {
        if (idx > 0) p.before(document.createTextNode('XZQBRTOKEN'));
      });
    }
    escapeLiteralPipesInCell(cell);
  });

  // 4. 处理正文块级公式
  clone.querySelectorAll<HTMLElement>('.katex-display, .math-block').forEach((node) => {
    if (!node.isConnected) return;
    const tex = readTexFromNode(node);
    if (tex) {
      node.replaceWith(document.createTextNode(`\n\n${makeToken(`$$\n${tex}\n$$`)}\n\n`));
    }
  });

  // 5. 处理正文行内公式
  clone.querySelectorAll<HTMLElement>('.katex, .math-inline').forEach((node) => {
    if (!node.isConnected) return;
    const tex = readTexFromNode(node);
    if (tex) {
      node.replaceWith(document.createTextNode(makeToken(`$${tex}$`)));
    }
  });

  // 6. 执行 HTML -> GFM Markdown 转换
  const td = createTurndown();
  let md = td.turndown(clone.innerHTML).trim();

  // 7. 还原未受转义污染的原始 LaTeX 公式、表格内换行与管道符
  for (const [key, value] of mathTokens.entries()) {
    md = md.split(key).join(value);
  }
  md = md.replace(/XZQBRTOKEN/g, '<br>');
  md = md.replace(/XZQPIPETOKEN/g, '\\|');

  // 8. 合并多余空行
  return md.replace(/\n{3,}/g, '\n\n');
}

export function buildConversationMarkdown(): { title: string; markdown: string } {
  const title = getConversationTitle();
  const turns = extractTurns();

  if (turns.length === 0) {
    throw new Error('未检测到对话内容，请确认页面已加载完成。');
  }

  let qIndex = 0;
  const blocks = turns.map((turn) => {
    const body = convertElementToMarkdown(turn.element);
    if (turn.role === 'user') {
      qIndex += 1;
      return `## Q${qIndex}\n\n${body}`;
    }
    return `### 回答\n\n${body}`;
  });

  const header = [
    `# ${title}`,
    '',
    `> 导出时间：${new Date().toLocaleString()} | 来源：${location.href}`,
    '',
    '***',
    '',
  ].join('\n');

  return {
    title,
    markdown: header + blocks.join('\n\n***\n\n') + '\n',
  };
}
