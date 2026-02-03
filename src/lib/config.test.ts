import { describe, test, expect, beforeEach } from "bun:test";
import { getConfig, saveConfig, getDefaultConfig, type Config } from "./config";

describe("config", () => {
  beforeEach(() => {
    globalThis.chrome = {
      storage: {
        sync: {
          get: async (keys: string[]) => ({}),
          set: async (items: Record<string, any>) => {},
        },
      },
    } as any;
  });

  test("getDefaultConfig returns default configuration", () => {
    const config = getDefaultConfig();

    expect(config.domains).toEqual(["https://pastebin.com/*"]);
    expect(config.dialects).toEqual(["presto", "spark"]);
  });

  test("getConfig returns default when storage is empty", async () => {
    const config = await getConfig();

    expect(config.domains).toEqual(["https://pastebin.com/*"]);
    expect(config.dialects).toEqual(["presto", "spark"]);
  });

  test("getConfig returns saved configuration", async () => {
    const savedConfig: Config = {
      domains: ["https://custom.example.com/*"],
      dialects: ["mysql", "postgres"],
    };

    globalThis.chrome.storage.sync.get = async () => ({
      config: savedConfig,
    });

    const config = await getConfig();

    expect(config.domains).toEqual(["https://custom.example.com/*"]);
    expect(config.dialects).toEqual(["mysql", "postgres"]);
  });

  test("saveConfig stores configuration in chrome storage", async () => {
    let savedData: Record<string, any> = {};

    globalThis.chrome.storage.sync.set = async (items: Record<string, any>) => {
      savedData = items;
    };

    const newConfig: Config = {
      domains: ["https://test.com/*"],
      dialects: ["trino", "hive"],
    };

    await saveConfig(newConfig);

    expect(savedData.config).toEqual(newConfig);
  });

  test("getConfig merges partial saved config with defaults", async () => {
    globalThis.chrome.storage.sync.get = async () => ({
      config: { domains: ["https://custom.com/*"] },
    });

    const config = await getConfig();

    expect(config.domains).toEqual(["https://custom.com/*"]);
    expect(config.dialects).toEqual(["presto", "spark"]);
  });
});
