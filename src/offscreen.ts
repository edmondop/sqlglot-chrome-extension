declare const loadPyodide: any;

console.log("📄 Offscreen document loaded, initializing...");

let pyodide: any = null;
let pyodideReady = false;
let initPromise: Promise<void> | null = null;

async function initPyodide(): Promise<void> {
  if (pyodideReady) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    console.log("⏳ Loading Pyodide...");

    pyodide = await loadPyodide({
      indexURL: chrome.runtime.getURL("pyodide/"),
    });

    console.log("⏳ Installing sqlglot...");
    await pyodide.loadPackage("micropip");
    const micropip = pyodide.pyimport("micropip");
    await micropip.install("sqlglot");

    pyodideReady = true;
    console.log("✅ Pyodide + sqlglot ready!");
  })();

  return initPromise;
}

async function transpileSQL(
  sql: string,
  sourceDialect: string,
  targetDialect: string
): Promise<{ success: boolean; result?: string; error?: string }> {
  try {
    await initPyodide();

    const pythonCode = `
import sqlglot

def transpile(sql, source, target):
    try:
        result = sqlglot.transpile(sql, read=source, write=target, pretty=True)
        return ("success", result[0] if result else sql)
    except Exception as e:
        return ("error", str(e))

transpile(${JSON.stringify(sql)}, ${JSON.stringify(sourceDialect)}, ${JSON.stringify(targetDialect)})
`;

    const [status, result] = pyodide.runPython(pythonCode).toJs();

    if (status === "success") {
      return { success: true, result };
    } else {
      return { success: false, error: result };
    }
  } catch (err) {
    return { success: false, error: String(err) };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  console.log("📥 Offscreen received message:", message);

  if (message.type === "TRANSPILE_SQL") {
    const { sql, sourceDialect, targetDialect, tabId } = message;

    transpileSQL(sql, sourceDialect, targetDialect)
      .then((result) => {
        console.log("📤 Sending result:", result);

        chrome.runtime.sendMessage({
          type: "TRANSPILE_RESULT",
          tabId,
          ...result,
        });

        sendResponse(result);
      })
      .catch((error) => {
        console.error("❌ Error:", error);
        sendResponse({ success: false, error: String(error) });
      });

    return true;
  }
});

// Start loading Pyodide immediately and signal ready when done
initPyodide().then(() => {
  console.log("✅ Signaling ready to background");
  chrome.runtime.sendMessage({ type: "OFFSCREEN_READY" });
});
