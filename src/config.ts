import * as fs from "fs/promises";
import * as path from "path";
import * as os from "os";

const CONFIG_FILE = path.join(os.homedir(), ".coder-config.json");
const OLD_GEMINI_CONFIG_FILE = path.join(os.homedir(), ".gemini-agent-config.json");
const OLD_GROQ_CONFIG_FILE = path.join(os.homedir(), ".groq-agent-config.json");

interface Config {
  geminiApiKey?: string;
  defaultModel?: string;
  lastUsedVersion?: string;
  lastUsedTime?: number;
}

async function readConfig(): Promise<Config> {
  // Try reading the primary Coder config file
  try {
    const data = await fs.readFile(CONFIG_FILE, "utf-8");
    return JSON.parse(data);
  } catch (err: any) {
    if (err.code === "ENOENT") {
      // Try migrating from the gemini config file
      try {
        const data = await fs.readFile(OLD_GEMINI_CONFIG_FILE, "utf-8");
        const oldConfig = JSON.parse(data);
        const migrated = {
          geminiApiKey: oldConfig.geminiApiKey,
          defaultModel: oldConfig.defaultModel,
        };
        // Save the migrated config immediately
        await writeConfig(migrated);
        return migrated;
      } catch {
        // Try migrating from the older groq config file
        try {
          const data = await fs.readFile(OLD_GROQ_CONFIG_FILE, "utf-8");
          const oldConfig = JSON.parse(data);
          const migrated = {
            geminiApiKey: oldConfig.geminiApiKey || oldConfig.apiKey,
            defaultModel: oldConfig.defaultModel,
          };
          // Save the migrated config immediately
          await writeConfig(migrated);
          return migrated;
        } catch {
          return {};
        }
      }
    }
    return {};
  }
}

async function writeConfig(config: Config): Promise<void> {
  try {
    await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
  } catch (err: any) {
    console.error(`\n  ⚠️  Failed to save config to ${CONFIG_FILE}: ${err.message}`);
  }
}

export async function getStoredApiKey(): Promise<string | undefined> {
  const config = await readConfig();
  return config.geminiApiKey;
}

export async function saveApiKey(apiKey: string): Promise<void> {
  const config = await readConfig();
  config.geminiApiKey = apiKey.trim();
  await writeConfig(config);
}

export async function getStoredModel(): Promise<string | undefined> {
  const config = await readConfig();
  return config.defaultModel;
}

export async function saveModel(model: string): Promise<void> {
  const config = await readConfig();
  config.defaultModel = model;
  await writeConfig(config);
}

export async function getStoredGeminiApiKey(): Promise<string | undefined> {
  const config = await readConfig();
  return config.geminiApiKey;
}

export async function saveGeminiApiKey(geminiApiKey: string): Promise<void> {
  const config = await readConfig();
  config.geminiApiKey = geminiApiKey.trim();
  await writeConfig(config);
}

export async function getLastUsedInfo(): Promise<{ lastUsedVersion?: string; lastUsedTime?: number }> {
  const config = await readConfig();
  return {
    lastUsedVersion: config.lastUsedVersion,
    lastUsedTime: config.lastUsedTime,
  };
}

export async function saveLastUsedInfo(version: string, time: number): Promise<void> {
  const config = await readConfig();
  config.lastUsedVersion = version;
  config.lastUsedTime = time;
  await writeConfig(config);
}
