import { describe, test, expect, beforeEach, mock } from "bun:test";
import {
  ensureOffscreenDocument,
  sendToOffscreen,
  markReady,
  isOffscreenReady,
  getPendingCount,
  resetForTesting,
} from "./offscreen";

describe("offscreen", () => {
  beforeEach(() => {
    resetForTesting();

    globalThis.chrome = {
      runtime: {
        getURL: mock((path: string) => `chrome-extension://fakeid/${path}`),
        getContexts: mock(async () => []),
        sendMessage: mock(async () => ({})),
        ContextType: { OFFSCREEN_DOCUMENT: "OFFSCREEN_DOCUMENT" },
      },
      offscreen: {
        createDocument: mock(async () => {}),
        Reason: { WORKERS: "WORKERS" },
      },
    } as any;
  });

  test("ensureOffscreenDocument creates document when none exists", async () => {
    await ensureOffscreenDocument();

    expect(chrome.offscreen.createDocument).toHaveBeenCalledTimes(1);
    expect(isOffscreenReady()).toBe(false);
  });

  test("ensureOffscreenDocument sets ready when document already exists", async () => {
    (chrome.runtime.getContexts as any) = mock(async () => [{ documentUrl: "chrome-extension://fakeid/offscreen.html" }]);

    await ensureOffscreenDocument();

    expect(chrome.offscreen.createDocument).not.toHaveBeenCalled();
    expect(isOffscreenReady()).toBe(true);
  });

  test("sendToOffscreen queues message when offscreen not ready", async () => {
    const promise = sendToOffscreen({ type: "TRANSPILE_SQL", sql: "SELECT 1" });

    // Yield to let ensureOffscreenDocument() resolve internally
    await new Promise((r) => setTimeout(r, 0));

    expect(getPendingCount()).toBe(1);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();

    // Resolve the pending message by marking ready
    markReady();

    await promise;
    expect(getPendingCount()).toBe(0);
  });

  test("sendToOffscreen sends immediately when offscreen already exists", async () => {
    (chrome.runtime.getContexts as any) = mock(async () => [{ documentUrl: "chrome-extension://fakeid/offscreen.html" }]);

    await sendToOffscreen({ type: "TRANSPILE_SQL", sql: "SELECT 1" });

    expect(getPendingCount()).toBe(0);
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      type: "TRANSPILE_SQL",
      sql: "SELECT 1",
    });
  });

  test("markReady drains all pending messages", async () => {
    const results: Promise<any>[] = [];
    results.push(sendToOffscreen({ type: "MSG_1" }));
    results.push(sendToOffscreen({ type: "MSG_2" }));
    results.push(sendToOffscreen({ type: "MSG_3" }));

    // Yield to let all ensureOffscreenDocument() calls resolve
    await new Promise((r) => setTimeout(r, 0));

    expect(getPendingCount()).toBe(3);

    markReady();

    await Promise.all(results);
    expect(getPendingCount()).toBe(0);
    expect(isOffscreenReady()).toBe(true);
    // 3 pending messages drained via sendMessage
    expect(chrome.runtime.sendMessage).toHaveBeenCalledTimes(3);
  });

  test("markReady is idempotent when no pending messages", () => {
    markReady();
    markReady();

    expect(isOffscreenReady()).toBe(true);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
  });
});
