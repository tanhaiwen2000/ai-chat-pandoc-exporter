const HOST_NAME = 'com.aichat.pandoc';

interface ExportDocxMessage {
  type: 'EXPORT_DOCX';
  payload: {
    markdown: string;
    filename: string;
    tableStyle: 'grid' | 'threeline';
  };
}

chrome.runtime.onMessage.addListener((message: ExportDocxMessage, _sender, sendResponse) => {
  if (message?.type !== 'EXPORT_DOCX') return false;

  chrome.runtime.sendNativeMessage(HOST_NAME, message.payload, (response) => {
    if (chrome.runtime.lastError) {
      sendResponse({
        ok: false,
        error: `本地桥接未连通：${chrome.runtime.lastError.message}`,
      });
      return;
    }
    sendResponse(response);
  });

  return true;
});
