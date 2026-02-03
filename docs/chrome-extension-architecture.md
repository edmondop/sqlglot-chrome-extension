# Chrome Extension Architecture

This guide explains how Chrome extensions work using Manifest V3, written for
developers who have never built one. All examples reference this project's
source code so you can follow along.

---

## Table of Contents

1. [The Big Picture](#the-big-picture)
2. [The Manifest](#the-manifest)
3. [Service Worker (background.ts)](#service-worker)
4. [Content Scripts (content.ts)](#content-scripts)
5. [Execution Worlds: ISOLATED vs MAIN](#execution-worlds)
6. [Offscreen Documents (offscreen.ts)](#offscreen-documents)
7. [Popup and Options Pages](#popup-and-options-pages)
8. [Message Passing](#message-passing)
9. [Content Script Injection](#content-script-injection)
10. [Common Errors and What They Mean](#common-errors)
11. [How It All Fits Together in This Extension](#putting-it-all-together)

---

## The Big Picture

A Chrome extension is not one program. It is **several isolated programs**
that run in different contexts and communicate through message passing.

```
+------------------------------------------------------+
|  Chrome Browser                                      |
|                                                      |
|  +------------------+    +------------------------+  |
|  | Service Worker   |    | Offscreen Document     |  |
|  | (background.ts)  |<-->| (offscreen.ts)         |  |
|  |                  |    |                         |  |
|  | - No DOM access  |    | - Has DOM (hidden)     |  |
|  | - Coordinates    |    | - Runs Pyodide/WASM    |  |
|  | - Creates menus  |    | - Transpiles SQL       |  |
|  +--------+---------+    +------------------------+  |
|           |                                          |
|           | chrome.tabs.sendMessage()                |
|           v                                          |
|  +--------------------------------------------------+
|  | Web Page (e.g., pastebin.com)                     |
|  |                                                   |
|  |  +------------------+   +---------------------+   |
|  |  | Page's own JS    |   | Content Script      |   |
|  |  | (MAIN world)     |   | (ISOLATED world)    |   |
|  |  |                  |   |                      |   |
|  |  | - window, DOM    |   | - window, DOM       |   |
|  |  | - No chrome.*    |   | - chrome.runtime.*  |   |
|  |  | - Page's globals |   | - Own globals       |   |
|  |  +------------------+   +---------------------+   |
|  +---------------------------------------------------+
|                                                      |
|  +------------------+    +------------------------+  |
|  | Popup            |    | Options Page           |  |
|  | (popup.html)     |    | (options.html)         |  |
|  | - Shown on click |    | - Extension settings   |  |
|  +------------------+    +------------------------+  |
+------------------------------------------------------+
```

**Key insight:** These components cannot call each other's functions directly.
They communicate by sending JSON messages through Chrome's messaging API.

---

## The Manifest

**File:** `public/manifest.json`

The manifest is the extension's configuration file. Chrome reads it to know
what the extension needs and how to set it up.

```json
{
  "manifest_version": 3,
  "name": "sqlglot",
  "permissions": ["contextMenus", "activeTab", "storage", "offscreen", "scripting"],
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["content.js"]
    }
  ]
}
```

Key fields:

| Field | What it does |
|---|---|
| `permissions` | What Chrome APIs the extension can use |
| `background.service_worker` | The script that runs in the background |
| `content_scripts` | Scripts Chrome auto-injects into web pages |
| `content_scripts[].matches` | URL patterns that control **which pages** get the content script |
| `host_permissions` | Which websites the extension can interact with |

### The `<all_urls>` Pattern

```json
"matches": ["<all_urls>"]
```

This tells Chrome to inject the content script into **every page** the user
visits. This includes:

- Regular websites (`https://example.com`) - intended
- Other extensions' pages (`chrome-extension://...`) - often unintended
- Chrome internal pages (`chrome://settings`) - blocked by Chrome

If your content script assumes Chrome APIs are available (like
`chrome.runtime`), it will crash on pages where they aren't. This is why
we have a guard at the top of `content.ts`:

```typescript
if (!chrome?.runtime?.onMessage || (window as any).__sqlglotInjected) {
  // Silent exit
} else {
  // Normal content script code
}
```

---

## Service Worker

**File:** `src/background.ts`

The service worker is the extension's coordinator. Think of it as the "brain"
that has no eyes (no DOM access) but can talk to every other component.

**What it can do:**
- Listen for context menu clicks
- Listen for keyboard shortcuts
- Send messages to content scripts
- Create and manage the offscreen document
- Access `chrome.storage`, `chrome.tabs`, `chrome.contextMenus`

**What it cannot do:**
- Access any web page's DOM
- Run indefinitely (Chrome terminates idle service workers)
- Use `document`, `window`, or any DOM API

**Lifecycle:**
```
Extension installed/updated → onInstalled fires → setup menus + offscreen doc
Browser started             → onStartup fires  → setup menus + offscreen doc
User clicks context menu    → onClicked fires   → handle transpilation
User presses shortcut       → onCommand fires   → handle transpilation
Idle for ~30 seconds        → Chrome terminates service worker
Next event                  → Chrome restarts service worker
```

Because Chrome can terminate and restart the service worker at any time, you
cannot store state in variables and expect it to persist. Use
`chrome.storage` for persistent data.

---

## Content Scripts

**File:** `src/content.ts`

Content scripts run inside web pages. They are the only part of the extension
that can read and modify what the user sees.

**What they can do:**
- Read the page's DOM (`document.querySelector`, etc.)
- Modify the page's DOM (`document.execCommand`, etc.)
- Listen for messages from the service worker
- Send messages to the service worker

**What they cannot do:**
- Access most `chrome.*` APIs (only `chrome.runtime` and `chrome.storage`)
- Access the page's JavaScript variables (unless in MAIN world - see below)

In this extension, the content script:
1. Listens for `GET_SELECTION` messages and returns the selected text
2. Listens for `TRANSPILE_RESULT` messages and replaces the selected text
3. Shows toast notifications

```typescript
// Receives message from service worker
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    const selection = window.getSelection()?.toString() || "";
    sendResponse({ text: selection });
  }

  if (message.type === "TRANSPILE_RESULT") {
    if (message.success) {
      // Replace selected text in place on the page
      document.execCommand('insertText', false, message.result);
      showToast("Converted!", "success");
    }
  }
});
```

---

## Execution Worlds

This is the concept that causes the most confusion. When Chrome injects a
content script into a web page, it runs in one of two **worlds** (isolated
JavaScript contexts):

### ISOLATED World (default)

```
+---------------------------------------------+
| Web Page                                     |
|                                              |
|  +-------------------+  +-----------------+  |
|  | MAIN World        |  | ISOLATED World  |  |
|  |                   |  |                 |  |
|  | window.myVar = 1  |  | window = {}    |  |
|  | chrome = undefined |  | chrome.runtime |  |
|  |                   |  |                 |  |
|  | Page's JavaScript |  | Your content   |  |
|  | React, jQuery...  |  | script runs    |  |
|  +-------------------+  | here           |  |
|                          +-----------------+  |
|                                              |
|  +----------------------------------------+  |
|  | Shared DOM (both worlds can access)    |  |
|  | document.querySelector(...)            |  |
|  | document.execCommand(...)              |  |
|  +----------------------------------------+  |
+----------------------------------------------+
```

| Property | ISOLATED | MAIN |
|---|---|---|
| `chrome.runtime` | Available | **Not available** |
| `chrome.storage` | Available | **Not available** |
| Page's `window` variables | Not visible | Visible |
| DOM access | Yes | Yes |
| Affected by page's CSP | No | **Yes** |
| Default for content scripts | **Yes** | No |

### Why This Matters

When you inject a content script programmatically, you choose the world:

```typescript
// GOOD: Injects in ISOLATED world (default), chrome.runtime works
await chrome.scripting.executeScript({
  target: { tabId },
  files: ["content.js"],
});

// BAD: Injects in MAIN world, chrome.runtime is undefined
await chrome.scripting.executeScript({
  target: { tabId },
  world: 'MAIN',        // <-- This breaks chrome.runtime access
  files: ["content.js"],
});
```

**This was the cause of the "Could not establish connection" bug in this
project.** The `ensureContentScript` function was injecting `content.js` in
the MAIN world, where `chrome.runtime.onMessage` doesn't exist.

### When to Use MAIN World

Use MAIN world only when you need to access the page's JavaScript variables:

```typescript
// Reading a variable set by the page's own JavaScript
await chrome.scripting.executeScript({
  target: { tabId },
  world: 'MAIN',
  func: () => window.somePageVariable,
});
```

### Variables Don't Cross Worlds

A variable set in one world is invisible to the other:

```
ISOLATED world: window.__sqlglotInjected = true;
MAIN world:     window.__sqlglotInjected → undefined
```

This means if your manifest injects the content script (ISOLATED world) and
sets `window.__sqlglotInjected = true`, a check in the MAIN world will not
see it. They are completely separate JavaScript environments.

---

## Offscreen Documents

**File:** `src/offscreen.ts`

Offscreen documents are hidden HTML pages that the extension can create for
tasks that need a DOM environment. They were introduced in Manifest V3 as a
replacement for background pages that needed DOM access.

**Why we need one:** Pyodide (Python compiled to WebAssembly) requires a DOM
environment to run. The service worker has no DOM. So we create a hidden
offscreen document that:

1. Loads Pyodide
2. Installs sqlglot via micropip
3. Receives SQL transpilation requests
4. Returns results via message passing

```
Service Worker                    Offscreen Document
     |                                   |
     |--- TRANSPILE_SQL { sql, ... } --->|
     |                                   | pyodide.runPython(...)
     |                                   |
     |<-- TRANSPILE_RESULT { result } ---|
     |                                   |
```

**Constraints:**
- Only one offscreen document can exist at a time
- Must declare a `reason` for creating it
- Chrome may close it after inactivity

---

## Popup and Options Pages

**Popup** (`src/popup.ts`, `popup.html`): The small window that appears when
you click the extension icon. It is a standalone HTML page with full Chrome API
access.

**Options** (`src/options.ts`, `options.html`): The configuration page. Users
access it by right-clicking the extension icon and choosing "Options."

Both are regular HTML/JS pages that run in the extension's own context. They
have full access to `chrome.*` APIs and can communicate with the service
worker.

---

## Message Passing

Since components can't call each other's functions, they communicate through
messages. Think of it as sending JSON envelopes back and forth.

### Service Worker to Content Script

```typescript
// Service worker sends to a specific tab
chrome.tabs.sendMessage(tabId, { type: "GET_SELECTION" }, (response) => {
  console.log(response.text);
});

// Content script listens
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_SELECTION") {
    sendResponse({ text: window.getSelection()?.toString() });
  }
});
```

### Content Script to Service Worker

```typescript
// Content script sends
chrome.runtime.sendMessage({ type: "CONTEXT_MENU_CLICK", data: "..." });

// Service worker listens
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // sender.tab tells you which tab sent it
});
```

### Service Worker to Offscreen Document

Both use `chrome.runtime.sendMessage` / `chrome.runtime.onMessage`. They
are in the same extension context, so messages flow through the runtime
channel.

### Important: Message Passing is Asynchronous

Messages return Promises. If the receiving end doesn't exist, the Promise
rejects. Always handle errors:

```typescript
// BAD: Unhandled rejection if content script not loaded
chrome.tabs.sendMessage(tabId, message);

// GOOD: Handle the error
chrome.tabs.sendMessage(tabId, message).catch((err) => {
  console.error("Content script not available:", err);
});
```

---

## Content Script Injection

There are two ways to get a content script into a web page:

### 1. Declarative (manifest.json)

Chrome reads the manifest and automatically injects the script when a page
matching the pattern loads.

```json
"content_scripts": [
  {
    "matches": ["<all_urls>"],
    "js": ["content.js"]
  }
]
```

**Pros:**
- Automatic, no code needed
- Runs early in page lifecycle
- Always uses ISOLATED world (default)

**Cons:**
- Only runs on pages loaded AFTER the extension is installed
- Already-open tabs don't get the script (need page refresh)

### 2. Programmatic (chrome.scripting.executeScript)

The service worker explicitly injects the script into a tab.

```typescript
await chrome.scripting.executeScript({
  target: { tabId },
  files: ["content.js"],
});
```

**Pros:**
- Can inject into already-open tabs
- Can choose which world to inject into
- Can inject on demand (not on every page)

**Cons:**
- Requires `scripting` permission
- You must handle errors (tab might be a restricted page)
- You must manage double-injection yourself

### Double-Injection Problem

When you use both methods, the same script can be injected twice:

1. Manifest injects it on page load (ISOLATED world)
2. `ensureContentScript` injects it again programmatically

This is why content scripts need a guard:

```typescript
if ((window as any).__sqlglotInjected) {
  // Already loaded, skip
} else {
  (window as any).__sqlglotInjected = true;
  // Set up listeners...
}
```

**World caveat:** If the manifest injects in ISOLATED world and the
programmatic injection targets ISOLATED world too, the guard works because
`__sqlglotInjected` is in the same context. If you accidentally inject in
MAIN world, the guard won't see the flag from ISOLATED world (see
[Execution Worlds](#execution-worlds)).

---

## Common Errors

### "Could not establish connection. Receiving end does not exist."

```
background.js:1 Uncaught (in promise) Error: Could not establish connection.
Receiving end does not exist.
```

**What it means:** The service worker called `chrome.tabs.sendMessage(tabId, ...)`
but there is no content script listening on that tab.

**Common causes:**
1. Tab was opened before the extension loaded (content script not injected)
2. Content script was injected in MAIN world (no `chrome.runtime` access)
3. Tab is a restricted page (`chrome://`, `chrome-extension://`, Chrome Web Store)
4. Content script crashed before registering its message listener

**Fix:** Ensure content script is injected in the correct world (ISOLATED).
Add error handling to `sendMessage` calls.

---

### "The message port closed before a response was received."

```
Unchecked runtime.lastError: The message port closed before a response
was received.
```

**What it means:** A message was sent expecting a response, but the listener
didn't respond (or responded too late).

**Common causes:**
1. The `onMessage` listener didn't call `sendResponse`
2. The listener is async but didn't return `true` to keep the channel open
3. The receiving end disconnected before responding

**Fix for async listeners:**
```typescript
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  doSomethingAsync().then((result) => {
    sendResponse(result);
  });
  return true; // <-- Keeps the message channel open for async response
});
```

---

### "Cannot read properties of undefined (reading 'onMessage')"

```
Uncaught TypeError: Cannot read properties of undefined (reading 'onMessage')
```

**What it means:** `chrome.runtime` is `undefined`. The script is trying to
use Chrome extension APIs in a context where they don't exist.

**Common causes:**
1. Content script running in MAIN world instead of ISOLATED world
2. Content script injected into another extension's page
3. Content script running on a page where the extension's context was invalidated

**Fix:** Add a guard at the top of the content script:
```typescript
if (!chrome?.runtime?.onMessage) {
  // Chrome APIs not available - exit silently
} else {
  // Safe to use chrome.runtime
}
```

---

### Content Security Policy Violations

```
Evaluating a string as JavaScript violates the following Content Security
Policy directive because 'unsafe-eval' is not an allowed source of script
```

**What it means:** The web page has a Content Security Policy (CSP) that
restricts script execution. This affects code running in the MAIN world.

**Important:** Content scripts in the ISOLATED world are **not affected** by
the page's CSP. This is another reason to prefer ISOLATED world.

---

## Putting It All Together

Here is the complete message flow when a user converts SQL using the context
menu:

```
User selects SQL on pastebin.com
         |
         v
User right-clicks → SQLGlot → Convert → To SPARK → From PRESTO
         |
         v
+--Service Worker (background.ts)-------------------------------------+
|  1. contextMenus.onClicked fires                                    |
|  2. handleTranspile("SELECT ...", "presto", "spark", tabId)         |
|  3. ensureContentScript(tabId) → injects content.js if needed       |
|  4. sendToOffscreen({ type: "TRANSPILE_SQL", sql, ... })            |
+---------------------------------------------------------------------+
         |
         v
+--Offscreen Document (offscreen.ts)----------------------------------+
|  5. Receives TRANSPILE_SQL message                                  |
|  6. pyodide.runPython("sqlglot.transpile(..., pretty=True)")        |
|  7. Sends back { type: "TRANSPILE_RESULT", result: "..." }         |
+---------------------------------------------------------------------+
         |
         v
+--Service Worker (background.ts)-------------------------------------+
|  8. Receives TRANSPILE_RESULT with tabId                            |
|  9. chrome.tabs.sendMessage(tabId, { type: "TRANSPILE_RESULT" })    |
+---------------------------------------------------------------------+
         |
         v
+--Content Script (content.ts) in ISOLATED world----------------------+
|  10. Receives TRANSPILE_RESULT message                              |
|  11a. Standard textarea: execCommand('insertText', false, result)   |
|       → Replaces selected text directly                             |
|  11b. CodeMirror detected: sends CODEMIRROR_REPLACE to background   |
|       → See "CodeMirror Integration" section below                  |
|  12. showToast("Converted!")                                        |
+---------------------------------------------------------------------+
         |
         v
User sees converted SQL in place + toast notification
```

### Keyboard Shortcut Flow

The keyboard shortcut flow has one extra step because the service worker
doesn't have access to the page selection:

```
User presses Alt+Shift+S
         |
         v
+--Service Worker--------------------------------------------------+
|  1. commands.onCommand fires with "convert-to-spark"             |
|  2. Gets active tab                                              |
|  3. chrome.tabs.sendMessage(tabId, { type: "GET_SELECTION" })    |
+------------------------------------------------------------------+
         |
         v
+--Content Script (ISOLATED)---------------------------------------+
|  4. Receives GET_SELECTION                                       |
|  5. sendResponse({ text: window.getSelection().toString() })     |
+------------------------------------------------------------------+
         |
         v
+--Service Worker--------------------------------------------------+
|  6. Receives selection text                                      |
|  7. handleTranspile(text, "presto", "spark", tabId)              |
|  ... same as context menu flow from step 3 onwards ...           |
+------------------------------------------------------------------+
```

---

## CodeMirror Integration

Some web-based SQL editors (like Querybook, Jupyter, and others) use
**CodeMirror** instead of standard `<textarea>` elements.
`document.execCommand('insertText')` does not work on CodeMirror editors,
so the extension has a separate code path for them.

### Why CodeMirror Is Different

CodeMirror editors intercept all keyboard input and manage their own internal
document model. The browser's built-in editing commands (`execCommand`) don't
reach CodeMirror's internal state. To replace text, you must use CodeMirror's
own API.

### Detection

The content script checks for CodeMirror presence in the DOM:

- **CodeMirror 6**: `document.querySelector('.cm-editor')` (the modern version)
- **CodeMirror 5**: `document.querySelector('.CodeMirror')` (the legacy version)

CM6 is checked first since it's more common in modern editors.

### The CODEMIRROR_REPLACE Flow

When CodeMirror is detected, the content script cannot directly call
CodeMirror's API because it runs in the **ISOLATED world** (no access to
page JavaScript objects). Instead, it sends a message back to the service
worker, which injects a script into the **MAIN world**:

```
Content Script (ISOLATED world)
  → detects .cm-editor or .CodeMirror
  → sends { type: "CODEMIRROR_REPLACE", text } to background

Service Worker (background.ts)
  → receives CODEMIRROR_REPLACE
  → chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',            ← runs in page's JS context
      func: (text) => {
        // CM6: view.dispatch({ changes: { from, to, insert: text } })
        // CM5: cm.replaceSelection(text)
      },
      args: [text]
    })
```

This works because `chrome.scripting.executeScript` is a privileged extension
API that can inject code into the MAIN world, bypassing the page's Content
Security Policy (CSP).

### CodeMirror 6 vs 5 API

| | CodeMirror 5 | CodeMirror 6 |
|---|---|---|
| **DOM class** | `.CodeMirror` | `.cm-editor` |
| **Instance access** | `element.CodeMirror` | `document.querySelector('.cm-content').cmView.view` |
| **Replace text** | `cm.replaceSelection(text)` | `view.dispatch({ changes: { from, to, insert: text } })` |
| **Used by** | Legacy editors | Querybook, modern editors |

---

## Further Reading

- [Chrome Extension Manifest V3 Overview](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
- [Content Scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Execution Worlds](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts#isolated_world)
- [Message Passing](https://developer.chrome.com/docs/extensions/develop/concepts/messaging)
- [Offscreen Documents](https://developer.chrome.com/docs/extensions/reference/api/offscreen)
- [Service Workers](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers)
