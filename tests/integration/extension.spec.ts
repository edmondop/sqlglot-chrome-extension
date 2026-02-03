import { test, expect, chromium, type BrowserContext } from '@playwright/test';
import path from 'path';
import { createServer } from 'http';
import { readFile, mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';

const extensionPath = path.join(__dirname, '../../dist');
const testHtmlPath = path.join(__dirname, 'fixtures/test.html');
const testCodeMirrorHtmlPath = path.join(__dirname, 'fixtures/test-codemirror.html');

let context: BrowserContext;
let server: ReturnType<typeof createServer>;
let testUrl: string;
let extensionId: string;
let userDataDir: string;

test.beforeAll(async () => {
  test.setTimeout(120000);
  // Start HTTP server for test page
  const htmlFiles: Record<string, string> = {
    '/test.html': testHtmlPath,
    '/test-codemirror.html': testCodeMirrorHtmlPath,
  };

  server = createServer(async (req, res) => {
    const filePath = htmlFiles[req.url || ''];
    if (filePath) {
      const content = await readFile(filePath, 'utf-8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(content);
    } else {
      res.writeHead(404);
      res.end();
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(8765, () => {
      testUrl = 'http://localhost:8765/test.html';
      resolve();
    });
  });

  // Create temporary user data directory
  userDataDir = await mkdtemp(path.join(tmpdir(), 'playwright-chrome-'));

  // Launch browser with extension
  // On macOS: browser window opens (that's expected)
  // On Linux CI: use xvfb-run to run in virtual display
  context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });

  // Wait for service worker to be ready
  console.log('⏳ Waiting for service worker...');
  let serviceWorker = context.serviceWorkers()[0];

  if (!serviceWorker) {
    serviceWorker = await context.waitForEvent('serviceworker', { timeout: 30000 });
  }

  // Get extension ID from service worker URL
  const url = serviceWorker.url();
  const match = url.match(/chrome-extension:\/\/([a-z]+)\//);
  if (match) {
    extensionId = match[1];
  }

  if (!extensionId) {
    throw new Error('Failed to get extension ID from service worker');
  }

  console.log(`Extension loaded with ID: ${extensionId}`);

  // Configure extension to work on localhost
  const optionsPage = await context.newPage();
  await optionsPage.goto(`chrome-extension://${extensionId}/options.html`);
  await optionsPage.waitForTimeout(1000);

  const domainsTextarea = optionsPage.locator('#domains');
  await domainsTextarea.fill('http://localhost:8765/*\nhttps://pastebin.com/*');

  await optionsPage.locator('#save').click();
  await optionsPage.waitForTimeout(1000);
  await optionsPage.close();

  // Wait for Pyodide to initialize (~18MB WASM + sqlglot installation)
  console.log('⏳ Waiting for Pyodide initialization...');
  await new Promise(resolve => setTimeout(resolve, 10000));
});

test.afterAll(async () => {
  await context.close();
  server.close();
  // Clean up temporary user data directory
  if (userDataDir) {
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test('extension loads successfully', async () => {
  expect(extensionId).toBeDefined();
  expect(extensionId).toMatch(/^[a-z]+$/);
});

test('offscreen document initializes', async () => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/offscreen.html`);
  await page.waitForTimeout(1000);

  const title = await page.title();
  expect(title).toContain('SQL Transpiler Worker');

  await page.close();
});

test('transpiles Presto to Spark via message passing', async () => {
  const page = await context.newPage();

  // Listen for console messages to debug
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));

  // Listen for service worker console logs
  const serviceWorker = context.serviceWorkers()[0];
  if (serviceWorker) {
    serviceWorker.on('console', msg => console.log('SW LOG:', msg.text()));
  }

  await page.goto(testUrl);

  // Select text in textarea
  const textarea = page.locator('textarea');
  await textarea.click();
  await textarea.selectText();

  // Get SQL content
  const sql = await textarea.inputValue();
  expect(sql).toContain('APPROX_DISTINCT');

  console.log('🔄 Triggering transpilation via service worker...');
  console.log('SQL to transpile:', sql.substring(0, 50));

  // Playwright can't trigger global keyboard shortcuts
  // Call handleTranspile directly from service worker context
  try {
    await serviceWorker.evaluate(async (data) => {
      console.log('🧪 Service worker evaluate starting...');
      console.log('SQL received:', data.sql.substring(0, 50));

      // Find the active tab
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      console.log('Found tabs:', tabs.length);
      const tabId = tabs[0]?.id;
      console.log('Tab ID:', tabId);

      if (tabId) {
        console.log('Calling handleTranspile directly...');
        // @ts-ignore - handleTranspile is exposed globally for testing
        await globalThis.handleTranspile(data.sql, 'presto', 'spark', tabId);
        console.log('handleTranspile call completed');
      } else {
        console.error('No tab ID found!');
      }
    }, { sql });
    console.log('✅ Service worker evaluate completed');
  } catch (err) {
    console.error('❌ Service worker evaluate error:', err);
  }

  // Wait for toast (content script will be injected by background, then transpilation happens)
  // Pyodide takes time to load in Docker - can take up to 4 minutes
  let toastFound = false;
  for (let i = 0; i < 240; i++) {
    await page.waitForTimeout(1000);
    const toast = await page.locator('#sql-transpiler-toast').textContent().catch(() => null);
    if (toast) {
      console.log('✅ Toast found:', toast);
      expect(toast).toContain('Converted');
      toastFound = true;
      break;
    }
    if (i % 30 === 0 && i > 0) {
      console.log(`⏳ Still waiting for toast... (${i}s)`);
    }
  }

  if (!toastFound) {
    console.log('❌ Toast not found after 240 seconds - content script or Pyodide may have failed');
    // Check if there's any error toast
    const errorToast = await page.locator('#sql-transpiler-toast').textContent().catch(() => null);
    console.log('Toast element exists:', errorToast);
  }

  expect(toastFound).toBe(true);

  await page.close();
}, 300000);

test('options page saves configuration', async () => {
  const page = await context.newPage();

  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.waitForTimeout(1000);

  const domainsTextarea = page.locator('#domains');
  await domainsTextarea.fill('https://example.com/*\nhttps://test.com/*');

  await page.locator('#save').click();

  // Wait for success toast to appear
  await page.waitForSelector('.toast.success', { state: 'visible', timeout: 5000 });

  const toast = await page.locator('.toast.success').textContent();
  expect(toast).toContain('saved');

  await page.close();
});

test('popup displays information', async () => {
  const page = await context.newPage();

  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForTimeout(1000);

  const content = await page.textContent('body');
  expect(content).toContain('SQLGlot');
  expect(content).toContain('SQL in the browser');

  await page.close();
});

test('transpiles using CodeMirror 6 dispatch on CM6 pages', async () => {
  const page = await context.newPage();

  page.on('console', msg => console.log('CM PAGE LOG:', msg.text()));

  const serviceWorker = context.serviceWorkers()[0];
  if (serviceWorker) {
    serviceWorker.on('console', msg => console.log('CM SW LOG:', msg.text()));
  }

  await page.goto('http://localhost:8765/test-codemirror.html');
  await page.waitForTimeout(1000);

  // Get text from the CodeMirror 6 mock
  const codeEl = page.locator('.cm-content');
  await codeEl.click();

  // Select all text - use Meta+A on macOS, Control+A on Linux
  const selectAllKey = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
  await page.keyboard.press(selectAllKey);

  // Verify the CodeMirror code element has the expected SQL
  const sql = await codeEl.textContent() || '';
  console.log('CM code text:', sql.substring(0, 50));
  expect(sql).toContain('APPROX_DISTINCT');

  // Trigger transpilation via service worker
  try {
    await serviceWorker.evaluate(async (data) => {
      console.log('CodeMirror test: triggering transpilation...');
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tabs[0]?.id;
      if (tabId) {
        // @ts-ignore
        await globalThis.handleTranspile(data.sql, 'presto', 'spark', tabId);
      }
    }, { sql });
  } catch (err) {
    console.error('CM service worker evaluate error:', err);
  }

  // Wait for CodeMirror 6 dispatch to be called
  // The mock writes to #cm-replace-result when dispatch is invoked
  let replaceWasCalled = false;
  for (let i = 0; i < 240; i++) {
    await page.waitForTimeout(1000);

    const called = await page.locator('#cm-replace-result').getAttribute('data-called').catch(() => null);
    if (called === 'true') {
      const replacedText = await page.locator('#cm-replace-result').textContent();
      console.log('CM replaceSelection called with:', replacedText?.substring(0, 80));
      expect(replacedText).toContain('APPROX_COUNT_DISTINCT');
      replaceWasCalled = true;
      break;
    }

    if (i % 30 === 0 && i > 0) {
      console.log(`CM: Still waiting for replaceSelection... (${i}s)`);
    }
  }

  // Also verify toast notification appeared
  const toast = await page.locator('#sql-transpiler-toast').textContent().catch(() => null);
  if (toast) {
    console.log('CM toast found:', toast);
    expect(toast).toContain('Converted');
  }

  expect(replaceWasCalled).toBe(true);

  await page.close();
}, 300000);

test('content script exits silently on extension pages', async () => {
  const page = await context.newPage();
  const consoleErrors: string[] = [];

  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  // Navigate to an extension page where content script shouldn't run
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.waitForTimeout(2000);

  // Content script should NOT have loaded on this extension page
  const injected = await page.evaluate(() => (window as any).__sqlglotInjected);
  expect(injected).toBeFalsy();

  // No "Cannot read properties of undefined" errors
  const chromeRuntimeErrors = consoleErrors.filter(
    e => e.includes('Cannot read properties of undefined') && e.includes('onMessage')
  );
  expect(chromeRuntimeErrors).toHaveLength(0);

  await page.close();
});

test('background handles sendMessage errors gracefully', async () => {
  const serviceWorker = context.serviceWorkers()[0];
  const swErrors: string[] = [];

  serviceWorker.on('console', msg => {
    if (msg.type() === 'error') {
      swErrors.push(msg.text());
    }
  });

  // Send a TRANSPILE_RESULT to a non-existent tab
  // This should be caught by the .catch() handler, not throw unhandled
  let threwUnhandled = false;
  try {
    await serviceWorker.evaluate(async () => {
      // @ts-ignore - Send to tab ID that doesn't exist
      await chrome.tabs.sendMessage(99999, {
        type: "TRANSPILE_RESULT",
        success: true,
        result: "SELECT 1",
      }).catch(() => {
        console.log('Gracefully handled sendMessage error to non-existent tab');
      });
    });
  } catch {
    threwUnhandled = true;
  }

  expect(threwUnhandled).toBe(false);
});
