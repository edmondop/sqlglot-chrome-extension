import { getConfig } from "./lib/config";
import { ensureOffscreenDocument, sendToOffscreen, markReady } from "./lib/offscreen";

async function ensureContentScript(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });

    console.log(`✅ Content script injected into tab ${tabId}`);
  } catch (err) {
    console.error(`Failed to inject content script:`, err);
  }
}

async function handleTranspile(
  sql: string,
  sourceDialect: string,
  targetDialect: string,
  tabId: number
) {
  console.log(`🔄 Transpiling: ${sourceDialect} → ${targetDialect}`);

  try {
    await ensureContentScript(tabId);

    await sendToOffscreen({
      type: "TRANSPILE_SQL",
      sql,
      sourceDialect,
      targetDialect,
      tabId,
    });
  } catch (err) {
    console.error("❌ Transpile error:", err);
    chrome.tabs.sendMessage(tabId, {
      type: "TRANSPILE_RESULT",
      success: false,
      error: String(err),
    }).catch(() => {});
  }
}

async function setupContextMenus(): Promise<void> {
  try {
    await chrome.contextMenus.removeAll();

    const config = await getConfig();

    console.log("Setting up context menus with config:", config);

    chrome.contextMenus.create({
      id: "sqlglot-root",
      title: "SQLGlot",
      contexts: ["selection"],
      documentUrlPatterns: config.domains,
    });

    chrome.contextMenus.create({
      id: "sqlglot-convert",
      parentId: "sqlglot-root",
      title: "Convert",
      contexts: ["selection"],
      documentUrlPatterns: config.domains,
    });

    for (const targetDialect of config.dialects) {
      const parentId = `to-${targetDialect}`;

      chrome.contextMenus.create({
        id: parentId,
        parentId: "sqlglot-convert",
        title: `To ${targetDialect.toUpperCase()}`,
        contexts: ["selection"],
        documentUrlPatterns: config.domains,
      });

      for (const sourceDialect of config.dialects) {
        if (sourceDialect === targetDialect) continue;

        chrome.contextMenus.create({
          id: `${sourceDialect}-to-${targetDialect}`,
          parentId: parentId,
          title: `From ${sourceDialect.toUpperCase()}`,
          contexts: ["selection"],
          documentUrlPatterns: config.domains,
        });
      }
    }

    console.log("✅ Context menus created successfully");
  } catch (error) {
    console.error("❌ Failed to setup context menus:", error);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  console.log("🔧 Extension installed");
  await setupContextMenus();
  await ensureOffscreenDocument();
});

chrome.runtime.onStartup.addListener(async () => {
  await setupContextMenus();
  await ensureOffscreenDocument();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!info.selectionText || !tab?.id) return;

  const menuItemId = info.menuItemId as string;

  if (!menuItemId.includes("-to-")) return;

  const [sourceDialect, targetDialect] = menuItemId.split("-to-");

  const sql = info.selectionText;
  await handleTranspile(sql, sourceDialect, targetDialect, tab.id);
});

chrome.commands.onCommand.addListener(async (command) => {
  console.log("⌨️ Keyboard command triggered:", command);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    console.error("❌ No active tab found");
    return;
  }

  console.log("📋 Getting selection from tab:", tab.id);

  chrome.tabs.sendMessage(tab.id, { type: "GET_SELECTION" }, async (response) => {
    console.log("📥 Selection response:", response);

    if (chrome.runtime.lastError) {
      console.error("❌ Error getting selection:", chrome.runtime.lastError);
      return;
    }

    if (!response?.text) {
      console.warn("⚠️ No text selected");
      return;
    }

    if (command === "convert-to-spark") {
      console.log("🔄 Converting to Spark...");
      await handleTranspile(response.text, "presto", "spark", tab.id!);
    } else if (command === "convert-to-presto") {
      console.log("🔄 Converting to Presto...");
      await handleTranspile(response.text, "spark", "presto", tab.id!);
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log("📨 Background received message:", message);

  if (message.type === "OFFSCREEN_READY") {
    console.log("✅ Offscreen document is ready!");
    markReady();
    return;
  }

  if (message.type === "TEST_TRANSPILE") {
    console.log("🧪 Test transpile request received");
    const { sql, sourceDialect, targetDialect, tabId } = message;
    handleTranspile(sql, sourceDialect, targetDialect, tabId).then(() => {
      console.log("✅ Test transpile completed");
      sendResponse({ success: true });
    }).catch((error) => {
      console.error("❌ Test transpile failed:", error);
      sendResponse({ success: false, error: error.message });
    });
    return true; // Keep channel open for async response
  }

  if (message.type === "RELOAD_MENUS") {
    setupContextMenus().then(() => {
      sendResponse({ success: true });
    }).catch((error) => {
      console.error("Failed to reload menus:", error);
      sendResponse({ success: false, error: error.message });
    });
    return true;
  }

  if (message.type === "CODEMIRROR_REPLACE") {
    const tabId = sender.tab?.id;
    if (!tabId) return;

    chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (text: string) => {
        // Try CodeMirror 6 first (.cm-content → cmView → EditorView)
        const cmContent = document.querySelector('.cm-content') as any;
        const view = cmContent?.cmView?.view;
        if (view) {
          const { from, to } = view.state.selection.main;
          view.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          });
          view.focus();
          return;
        }

        // Fall back to CodeMirror 5 (.CodeMirror → replaceSelection)
        const cm5El = document.querySelector('.CodeMirror') as any;
        const cm5 = cm5El?.CodeMirror;
        if (cm5) {
          cm5.replaceSelection(text);
        }
      },
      args: [message.text],
    }).catch((err) => {
      console.error("Failed to replace in CodeMirror:", err);
    });
    return;
  }

  if (message.type === "TRANSPILE_RESULT" && message.tabId) {
    chrome.tabs.sendMessage(message.tabId, message).catch((err) => {
      console.error("Failed to send transpile result to tab:", err);
    });
    return;
  }

  if (message.type === "CONTEXT_MENU_CLICK") {
    const { menuItemId, selectionText } = message;
    const tabId = sender.tab?.id;

    if (!tabId || !selectionText || !menuItemId.includes("-to-")) {
      sendResponse({ success: false, error: "Invalid message" });
      return;
    }

    const [sourceDialect, targetDialect] = menuItemId.split("-to-");

    handleTranspile(selectionText, sourceDialect, targetDialect, tabId).then(() => {
      sendResponse({ success: true });
    }).catch((error) => {
      sendResponse({ success: false, error: error.message });
    });

    return true;
  }
});

// Expose handleTranspile for testing
(globalThis as any).handleTranspile = handleTranspile;
