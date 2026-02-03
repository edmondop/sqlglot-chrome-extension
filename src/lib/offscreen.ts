let offscreenReady = false;
let pendingMessages: Array<{ message: any; resolve: (value: any) => void }> = [];

export function isOffscreenReady(): boolean {
  return offscreenReady;
}

export function getPendingCount(): number {
  return pendingMessages.length;
}

export function resetForTesting(): void {
  offscreenReady = false;
  pendingMessages = [];
}

export function markReady(): void {
  offscreenReady = true;

  for (const pending of pendingMessages) {
    chrome.runtime.sendMessage(pending.message).then(pending.resolve);
  }
  pendingMessages = [];
}

export async function ensureOffscreenDocument(): Promise<void> {
  const offscreenUrl = chrome.runtime.getURL("offscreen.html");

  const existingContexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });

  if (existingContexts.length > 0) {
    console.log("✅ Offscreen document already exists");
    offscreenReady = true;
    return;
  }

  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: "Running Pyodide WASM for SQL transpilation",
  });

  console.log("📄 Offscreen document created");
}

export async function sendToOffscreen(message: any): Promise<any> {
  await ensureOffscreenDocument();

  if (!offscreenReady) {
    console.log("⏳ Offscreen not ready, queuing message...");
    return new Promise((resolve) => {
      pendingMessages.push({ message, resolve });
    });
  }

  return chrome.runtime.sendMessage(message);
}
