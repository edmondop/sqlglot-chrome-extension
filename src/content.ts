type ToastType = "success" | "error";

// Exit silently if chrome.runtime not available (e.g., on extension pages)
// or if already injected
if (!chrome?.runtime?.onMessage || (window as any).__sqlglotInjected) {
  // Silent exit - don't throw, don't log
} else {
  (window as any).__sqlglotInjected = true;
  console.log("🔌 SQLGlot content script loaded");
  console.log("__sqlglotInjected is now:", (window as any).__sqlglotInjected);

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    const selection = window.getSelection()?.toString() || "";
    sendResponse({ text: selection });
    return;
  }

  if (message.type === "TRANSPILE_RESULT") {
    if (message.success) {
      const hasCM6 = !!document.querySelector('.cm-editor');
      const hasCM5 = !!document.querySelector('.CodeMirror');
      if (hasCM6 || hasCM5) {
        // CodeMirror manages its own input - execCommand won't work.
        // Ask background to execute replacement in MAIN world.
        chrome.runtime.sendMessage({
          type: "CODEMIRROR_REPLACE",
          text: message.result,
        });
      } else {
        document.execCommand('insertText', false, message.result);
      }
      showToast("✅ Converted!", "success");
    } else {
      showToast(`❌ ${message.error}`, "error");
    }
  }
});

// Expose function for testing
(window as any).__testTriggerTranspile = (menuItemId: string, selectionText: string) => {
  chrome.runtime.sendMessage({
    type: 'CONTEXT_MENU_CLICK',
    menuItemId,
    selectionText
  });
};

function showToast(text: string, type: ToastType): void {
  const existing = document.getElementById("sql-transpiler-toast");
  if (existing) existing.remove();

  const toast = document.createElement("div");
  toast.id = "sql-transpiler-toast";
  toast.textContent = text;
  toast.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 20px;
    padding: 12px 20px;
    background: ${type === "success" ? "#10b981" : "#ef4444"};
    color: white;
    border-radius: 8px;
    font-family: system-ui, sans-serif;
    font-size: 14px;
    z-index: 999999;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    animation: slideIn 0.2s ease-out;
  `;

  const style = document.createElement("style");
  style.textContent = `
    @keyframes slideIn {
      from { transform: translateX(100%); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `;
  document.head.appendChild(style);
  document.body.appendChild(toast);

  setTimeout(() => toast.remove(), 4000);
}
}
