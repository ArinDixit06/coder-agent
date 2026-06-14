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
  groqApiKey?: string;
  mistralApiKey?: string;
  openrouterApiKey?: string;
  nvidiaApiKey?: string;
  githubApiKey?: string;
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

export async function getStoredApiKey(provider?: string): Promise<string | undefined> {
  const config = await readConfig();
  const p = provider?.toLowerCase();
  if (!p || p === "gemini") return config.geminiApiKey;
  if (p === "groq") return config.groqApiKey;
  if (p === "mistral") return config.mistralApiKey;
  if (p === "openrouter") return config.openrouterApiKey;
  if (p === "nvidia") return config.nvidiaApiKey;
  if (p === "github") return config.githubApiKey;
  return undefined;
}

export async function saveApiKey(apiKey: string, provider?: string): Promise<void> {
  const config = await readConfig();
  const trimmed = apiKey.trim();
  const p = provider?.toLowerCase();
  if (!p || p === "gemini") config.geminiApiKey = trimmed;
  else if (p === "groq") config.groqApiKey = trimmed;
  else if (p === "mistral") config.mistralApiKey = trimmed;
  else if (p === "openrouter") config.openrouterApiKey = trimmed;
  else if (p === "nvidia") config.nvidiaApiKey = trimmed;
  else if (p === "github") config.githubApiKey = trimmed;
  await writeConfig(config);
}

export async function getProviderApiKey(provider: string): Promise<string | undefined> {
  const p = provider.toLowerCase();
  if (p === "gemini") return process.env.GEMINI_API_KEY || await getStoredApiKey("gemini");
  if (p === "groq") return process.env.GROQ_API_KEY || await getStoredApiKey("groq");
  if (p === "mistral") return process.env.MISTRAL_API_KEY || await getStoredApiKey("mistral");
  if (p === "openrouter") return process.env.OPENROUTER_API_KEY || await getStoredApiKey("openrouter");
  if (p === "nvidia") return process.env.NVIDIA_API_KEY || await getStoredApiKey("nvidia");
  if (p === "github") return process.env.GITHUB_API_KEY || process.env.GITHUB_TOKEN || await getStoredApiKey("github");
  return undefined;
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
  return getStoredApiKey("gemini");
}

export async function saveGeminiApiKey(geminiApiKey: string): Promise<void> {
  await saveApiKey(geminiApiKey, "gemini");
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
