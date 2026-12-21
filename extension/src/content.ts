import { extractTurns, getConversationTitle } from './adapters';
import { buildConversationMarkdown } from './extractor';

function exportMarkdownLocally() {
  const { title, markdown } = buildConversationMarkdown();
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[\\/:*?"<>|]/g, '_')}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function exportVectorPdfViaEdgePrint() {
  const turns = extractTurns();
  if (turns.length === 0) throw new Error('未检测到对话内容');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${getConversationTitle()}</title></head><body></body></html>`
  );
  doc.close();

  // 复用页面样式以保留 KaTeX 矢量公式渲染
  document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
    doc.head.appendChild(node.cloneNode(true));
  });

  const printStyle = doc.createElement('style');
  printStyle.textContent = `
    @page { size: A4; margin: 18mm 16mm; }
    body { font-family: "Times New Roman", "Microsoft YaHei", sans-serif; color: #111; background: #fff !important; line-height: 1.65; }
    .turn { margin-bottom: 18px; padding-bottom: 14px; border-bottom: 1px solid #e5e7eb; }
    .turn-role { font-weight: 700; font-size: 14px; color: #2563eb; margin-bottom: 6px; }
    pre, blockquote, table, .katex-display { break-inside: avoid; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #f8fafc; font-weight: 600; }
    button, .copy-code-button { display: none !important; }
  `;
  doc.head.appendChild(printStyle);

  let qIdx = 0;
  turns.forEach((turn) => {
    const wrap = doc.createElement('div');
    wrap.className = 'turn';
    const label = doc.createElement('div');
    label.className = 'turn-role';
    label.textContent = turn.role === 'user' ? `Q${++qIdx}` : '回答';
    wrap.appendChild(label);
    wrap.appendChild(turn.element.cloneNode(true));
    doc.body.appendChild(wrap);
  });

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 1500);
  }, 300);
}

function mountFloatingToolbar() {
  if (!document.body || document.getElementById('ai-pandoc-exporter-host')) return;

  const host = document.createElement('div');
  host.id = 'ai-pandoc-exporter-host';
  host.style.cssText = 'position:fixed;right:18px;bottom:84px;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'open' });

  shadow.innerHTML = `
    <style>
      .bar {
        display: flex; flex-direction: column; gap: 6px;
        background: rgba(24, 24, 27, 0.92); color: #fff;
        padding: 8px; border-radius: 10px;
        box-shadow: 0 6px 20px rgba(0,0,0,0.22);
        font-family: system-ui, -apple-system, "Microsoft YaHei", sans-serif;
        font-size: 12px; backdrop-filter: blur(8px);
      }
      .head {
        display: flex; align-items: center; justify-content: space-between;
        gap: 10px; font-size: 11px; color: #a1a1aa; padding: 0 2px;
      }
      .toggle {
        border: 0; background: transparent; color: #d4d4d8;
        cursor: pointer; padding: 0 4px; font-size: 12px; line-height: 1;
      }
      .toggle:hover { color: #fff; background: transparent; }
      .actions { display: flex; flex-direction: column; gap: 6px; }
      .actions.collapsed { display: none; }
      .btn {
        border: 0; border-radius: 6px; padding: 6px 10px;
        background: #27272a; color: #f4f4f5; cursor: pointer;
        text-align: left; transition: background 0.15s; white-space: nowrap;
      }
      .btn:hover { background: #3b82f6; }
      .btn:disabled { opacity: 0.55; cursor: wait; }
      .toast {
        max-width: 220px; font-size: 11px; color: #a1a1aa;
        word-break: break-all; display: none; padding: 2px 4px;
      }
    </style>
    <div class="bar">
      <div class="head">
        <span>Pandoc 导出</span>
        <button id="btn-toggle" class="toggle" title="折叠/展开">—</button>
      </div>
      <div id="actions" class="actions">
        <button id="btn-grid" class="btn">Word (网格表)</button>
        <button id="btn-three" class="btn">Word (三线表)</button>
        <button id="btn-md" class="btn">导出 Markdown</button>
        <button id="btn-pdf" class="btn">矢量 PDF</button>
      </div>
      <div id="toast" class="toast"></div>
    </div>
  `;

  const actions = shadow.getElementById('actions')!;
  const toggleBtn = shadow.getElementById('btn-toggle')!;
  toggleBtn.addEventListener('click', () => {
    const collapsed = actions.classList.toggle('collapsed');
    toggleBtn.textContent = collapsed ? '+' : '—';
  });

  const toast = shadow.getElementById('toast')!;
  const showToast = (msg: string, isErr = false) => {
    toast.style.display = 'block';
    toast.style.color = isErr ? '#fca5a5' : '#86efac';
    toast.textContent = msg;
    setTimeout(() => (toast.style.display = 'none'), 5000);
  };

  const triggerDocx = async (tableStyle: 'grid' | 'threeline', btn: HTMLButtonElement) => {
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Pandoc 转换中...';
    try {
      const { title, markdown } = buildConversationMarkdown();
      const res = await chrome.runtime.sendMessage({
        type: 'EXPORT_DOCX',
        payload: { markdown, filename: title, tableStyle },
      });
      if (res?.ok) {
        showToast(`已保存：${res.path}`);
      } else {
        showToast(res?.error || '导出失败', true);
      }
    } catch (err) {
      showToast(String(err), true);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  };

  shadow.getElementById('btn-grid')!.addEventListener('click', (e) =>
    triggerDocx('grid', e.currentTarget as HTMLButtonElement)
  );
  shadow.getElementById('btn-three')!.addEventListener('click', (e) =>
    triggerDocx('threeline', e.currentTarget as HTMLButtonElement)
  );
  shadow.getElementById('btn-md')!.addEventListener('click', () => {
    try {
      exportMarkdownLocally();
      showToast('Markdown 已下载');
    } catch (err) {
      showToast(String(err), true);
    }
  });
  shadow.getElementById('btn-pdf')!.addEventListener('click', () => {
    try {
      exportVectorPdfViaEdgePrint();
    } catch (err) {
      showToast(String(err), true);
    }
  });

  document.body.appendChild(host);
}

mountFloatingToolbar();
new MutationObserver(() => mountFloatingToolbar()).observe(document.documentElement, {
  childList: true,
  subtree: false,
});
