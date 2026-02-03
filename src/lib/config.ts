export interface Config {
  domains: string[];
  dialects: string[];
}

export function getDefaultConfig(): Config {
  return {
    domains: ["https://pastebin.com/*"],
    dialects: ["presto", "spark"],
  };
}

export async function getConfig(): Promise<Config> {
  const result = await chrome.storage.sync.get(["config"]);
  const savedConfig = result.config as Partial<Config> | undefined;

  const defaultConfig = getDefaultConfig();

  return {
    domains: savedConfig?.domains ?? defaultConfig.domains,
    dialects: savedConfig?.dialects ?? defaultConfig.dialects,
  };
}

export async function saveConfig(config: Config): Promise<void> {
  await chrome.storage.sync.set({ config });
}
