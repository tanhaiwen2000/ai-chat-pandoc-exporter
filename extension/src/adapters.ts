export interface ChatTurn {
  role: 'user' | 'assistant';
  element: HTMLElement;
}

export function getConversationTitle(): string {
  const raw = document.title
    .replace(/\s*[-|–]\s*(Gemini|Google Gemini|ChatGPT|DeepSeek).*$/i, '')
    .trim();
  return raw || 'AI_Conversation';
}

export function extractTurns(): ChatTurn[] {
  const host = location.hostname;
  const turns: ChatTurn[] = [];

  if (host.includes('chatgpt.com') || host.includes('chat.openai.com')) {
    document.querySelectorAll<HTMLElement>('[data-message-author-role]').forEach((el) => {
      const role = el.getAttribute('data-message-author-role') === 'user' ? 'user' : 'assistant';
      const content =
        el.querySelector<HTMLElement>('.markdown, .whitespace-pre-wrap') || el;
      if (content.textContent?.trim()) {
        turns.push({ role, element: content });
      }
    });
  } else if (host.includes('gemini.google.com')) {
    document.querySelectorAll<HTMLElement>('user-query, model-response').forEach((el) => {
      const isUser = el.tagName.toLowerCase() === 'user-query';
      const content = isUser
        ? el.querySelector<HTMLElement>('.query-text, .query-content') || el
        : el.querySelector<HTMLElement>('message-content, .markdown') || el;
      if (content.textContent?.trim()) {
        turns.push({ role: isUser ? 'user' : 'assistant', element: content });
      }
    });
  } else if (host.includes('deepseek.com')) {
    const nodes = document.querySelectorAll<HTMLElement>(
      '.ds-markdown, [class*="fbb737a4"], [data-role="user"]'
    );
    nodes.forEach((el) => {
      // 跳过思维链折叠区内的次级容器（如需导出思考过程可移除此判断）
      if (el.closest('[class*="think"], .ds-think-content')) return;
      const isAssistant = el.classList.contains('ds-markdown');
      if (el.textContent?.trim()) {
        turns.push({ role: isAssistant ? 'assistant' : 'user', element: el });
      }
    });
  }

  return turns;
}
