#!/usr/bin/env node
import { createRequire } from "module";
import * as readline from "readline";
import chalk from "chalk";
import figlet from "figlet";
import { Agent } from "./agent.js";
import { getStoredApiKey, saveApiKey, getStoredModel, saveModel, getLastUsedInfo, saveLastUsedInfo } from "./config.js";
import { AgentMemoryScope } from "./memory.js";

const require = createRequire(import.meta.url);
const packageJson = require("../package.json");
const CURRENT_VERSION = packageJson.version;

const VALID_MODELS = [
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-pro-exp",
  "gemma-4-31b-it",
  "gemma-4-26b-a4b-it"
];

function printBanner(modelName: string) {
  console.clear();
  console.log('');

  // render logo
  const logo = figlet.textSync('CODER', {
    font: 'Slant',
    horizontalLayout: 'default',
  });

  // split and color each line with a blue→white fade
  const lines = logo.split('\n');
  const colors = [
    chalk.hex('#0a84ff'),
    chalk.hex('#2a94ff'),
    chalk.hex('#4aa4ff'),
    chalk.hex('#8ac4ff'),
    chalk.white,
  ];

  lines.forEach((line, i) => {
    const color = colors[Math.min(i, colors.length - 1)];
    console.log('  ' + color(line));
  });

  console.log('');
  console.log(
    '  ' + chalk.white.bold('coder-agent') +
    chalk.dim('  v' + CURRENT_VERSION)
  );
  console.log('');
  console.log(chalk.dim('  ─────────────────────────────────────'));
  console.log('');
  console.log('  ' + chalk.dim('model   ') + chalk.gray(modelName));
  console.log('  ' + chalk.dim('context ') + chalk.gray('1m+ tokens'));
  console.log(
    '  ' + chalk.dim('tools   ') +
    chalk.hex('#0a84ff')('read') + chalk.dim(' · ') +
    chalk.hex('#ff9f0a')('write') + chalk.dim(' · ') +
    chalk.hex('#30d158')('run') + chalk.dim(' · ') +
    chalk.gray('search')
  );
  console.log('');
  console.log(chalk.dim('  ─────────────────────────────────────'));
  console.log('');
  console.log('  ' + chalk.dim('type your task and press enter. ctrl+c to exit.'));
  console.log('');
}

function printHelp() {
  console.log(chalk.white.bold(`\n  Coder CLI v${CURRENT_VERSION}\n`));
  console.log(chalk.gray("  Usage:"));
  console.log(chalk.white("    coder-agent                     — Start the interactive REPL"));
  console.log(chalk.white("    coder-agent [options]           — Run with config options"));
  console.log(chalk.white("    coder-agent \"your query here\"   — Run in single-shot mode"));
  console.log("");
  console.log(chalk.gray("  Options:"));
  console.log(chalk.white("    -h, --help                     — Show this help screen"));
  console.log(chalk.white("    -v, --version                  — Show version information"));
  console.log(chalk.white("    --model <model_name>           — Set default model globally"));
  console.log(chalk.white("    --memory <scope>               — Set memory scope: 'user', 'project', or 'local'"));
  console.log(chalk.white("    --set-key <api_key>            — Save your Gemini API Key globally"));
  console.log(chalk.white("    --set-gemini-key <api_key>     — Save your Gemini API Key globally (alias)"));
  console.log("");
  console.log(chalk.gray("  Popular Gemini & Gemma Models:"));
  console.log(chalk.white("    gemini-3.5-flash               — Newest, highly capable & fast"));
  console.log(chalk.white("    gemini-2.5-flash               — Default, highly capable & fast"));
  console.log(chalk.white("    gemini-2.5-pro                 — Reasoning model, excellent coding"));
  console.log(chalk.white("    gemini-3.1-flash-lite          — Light-weight, high volume"));
  console.log(chalk.white("    gemma-4-31b-it                 — Gemma 4 31B instruction-tuned"));
  console.log(chalk.white("    gemma-4-26b-a4b-it             — Gemma 4 26B Mixture-of-Experts"));
  console.log(chalk.white("    gemini-2.0-flash               — (Deprecated) Ultra-fast, lightweight"));
  console.log(chalk.white("    gemini-2.0-pro-exp             — (Deprecated) Experimental reasoning"));
  console.log("");
}

// ─── API Key Bootstrap ────────────────────────────────────────────────────────

async function promptApiKey(): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    console.log(chalk.dim("\n  🔑 Gemini API Key is required."));
    console.log(chalk.dim("     Get a free key at https://aistudio.google.com"));
    
    rl.question(chalk.gray("\n  Enter Gemini API Key: "), async (key) => {
      const trimmedKey = key.trim();
      if (!trimmedKey) {
        console.log(chalk.hex('#ff453a')('✕ error'));
        console.log(chalk.dim("  API Key cannot be empty."));
        rl.close();
        process.exit(1);
      }

      rl.question(chalk.gray("  Save this key globally? (y/N): "), async (answer) => {
        const save = answer.toLowerCase().startsWith("y");
        if (save) {
          await saveApiKey(trimmedKey);
          console.log(chalk.dim(`  ✓ Key saved to ~/.coder-config.json`));
        } else {
          console.log(chalk.dim(`  ⚠ Using key for this session only (not saved).`));
        }
        rl.close();
        resolve(trimmedKey);
      });
    });
  });
}

// ─── Main Execution ───────────────────────────────────────────────────────────

async function main() {
  let rl: any;
  const args = process.argv.slice(2);
  let tempModel: string | undefined;
  let tempMemoryScope: AgentMemoryScope | undefined;
  const queryArgs: string[] = [];

  // Parse arguments manually
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--model") {
      tempModel = args[i + 1];
      i++; // skip next arg
    } else if (args[i] === "--memory") {
      const scope = args[i + 1] as any;
      if (scope !== "user" && scope !== "project" && scope !== "local") {
        console.log(chalk.hex('#ff453a')('✕ error'));
        console.log(chalk.dim("  Invalid memory scope. Choose 'user', 'project', or 'local'."));
        process.exit(1);
      }
      tempMemoryScope = scope;
      i++; // skip next arg
    } else if (args[i] === "--set-key" || args[i] === "--set-gemini-key") {
      const key = args[i + 1];
      if (!key) {
        console.log(chalk.hex('#ff453a')('✕ error'));
        console.log(chalk.dim("  Please specify an API key."));
        process.exit(1);
      }
      await saveApiKey(key);
      console.log(chalk.dim("✓ Gemini API Key saved successfully to global config."));
      process.exit(0);
    } else if (args[i] === "-h" || args[i] === "--help") {
      printHelp();
      process.exit(0);
    } else if (args[i] === "-v" || args[i] === "--version") {
      console.log(`coder-agent v${CURRENT_VERSION}`);
      process.exit(0);
    } else {
      queryArgs.push(args[i]);
    }
  }

  // Load stored settings
  const storedKey = await getStoredApiKey();
  const envKey = process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY;
  let apiKey = (envKey || storedKey || "").trim();
  if ((apiKey.startsWith('"') && apiKey.endsWith('"')) || (apiKey.startsWith("'") && apiKey.endsWith("'"))) {
    apiKey = apiKey.slice(1, -1).trim();
  }

  const storedModel = await getStoredModel();
  let defaultModel = "gemini-2.5-flash";
  if (storedModel && VALID_MODELS.includes(storedModel)) {
    defaultModel = storedModel;
  }
  
  if (tempModel && !VALID_MODELS.includes(tempModel)) {
    console.log(chalk.hex('#ff453a')('✕ error'));
    console.log(chalk.dim(`  Invalid model: ${tempModel}. Choose one of: ${VALID_MODELS.join(", ")}`));
    process.exit(1);
  }
  
  const modelToUse = tempModel || defaultModel;

  // Save model if specified without query
  if (tempModel && queryArgs.length === 0) {
    await saveModel(tempModel);
    console.log(chalk.dim(`✓ Default model set to: ${tempModel}`));
    process.exit(0);
  }

  // Load API Key
  apiKey = apiKey || "";

  // Single-Shot Mode key check
  if (queryArgs.length > 0 && !apiKey) {
    console.log(chalk.hex('#ff453a')('✕ error'));
    console.log(chalk.dim("  Gemini API Key is required but missing."));
    console.log(chalk.dim("  Please set it using the GEMINI_API_KEY environment variable or run:"));
    console.log(`  ${chalk.cyan("coder-agent --set-key <key>")}`);
    process.exit(1);
  }

  let currentAbortController: AbortController | null = null;
  let originalListeners: Function[] = [];
  let isHijacked = false;
  let tempSigintHandler: any = null;

  const startHijack = () => {
    if (isHijacked) return;
    originalListeners = process.stdin.listeners("data") as any;
    for (const listener of originalListeners) {
      process.stdin.removeListener("data", listener as any);
    }
    tempSigintHandler = (data: Buffer) => {
      if (data.includes(3)) { // Ctrl+C byte
        if (currentAbortController) {
          currentAbortController.abort();
        }
      }
    };
    process.stdin.on("data", tempSigintHandler);
    process.stdin.resume();
    isHijacked = true;
  };

  const stopHijack = () => {
    if (!isHijacked) return;
    process.stdin.removeListener("data", tempSigintHandler);
    for (const listener of originalListeners) {
      process.stdin.on("data", listener as any);
    }
    originalListeners = [];
    tempSigintHandler = null;
    isHijacked = false;
  };

  const confirmHandler = async (question: string): Promise<boolean> => {
    if (rl) {
      const wasHijacked = isHijacked;
      if (wasHijacked) {
        stopHijack();
        rl.resume();
      }
      return new Promise<boolean>((resolve) => {
        rl.question(question, (answer: string) => {
          if (wasHijacked) {
            rl.pause();
            startHijack();
          }
          resolve(answer.trim().toLowerCase().startsWith("y"));
        });
      });
    } else {
      const rlConfirm = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      return new Promise<boolean>((resolve) => {
        rlConfirm.question(question, (answer: string) => {
          rlConfirm.close();
          resolve(answer.trim().toLowerCase().startsWith("y"));
        });
      });
    }
  };

  const agent = new Agent(apiKey, modelToUse, tempMemoryScope, confirmHandler);

  // Single-Shot Mode
  if (queryArgs.length > 0) {
    const singleShotPrompt = queryArgs.join(" ").trim();
    try {
      await agent.chat(singleShotPrompt);
    } catch (err: any) {
      console.log(chalk.hex('#ff453a')('✕ error'));
      if (err?.status === 401) {
        console.log(chalk.dim("  Invalid API key. Check your configuration."));
      } else if (err?.status === 429) {
        console.log(chalk.dim("  Rate limit exceeded on Gemini API."));
      } else {
        console.log(chalk.dim(`  ${err.message}`));
      }
      process.exit(1);
    }
    process.exit(0);
  }

  // Interactive REPL Mode
  const lastUsedInfo = await getLastUsedInfo();
  const INACTIVE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  const isNewUser = !lastUsedInfo.lastUsedTime;
  const isInactive = lastUsedInfo.lastUsedTime ? (Date.now() - lastUsedInfo.lastUsedTime > INACTIVE_THRESHOLD_MS) : false;
  const isNewVersion = lastUsedInfo.lastUsedVersion !== CURRENT_VERSION;

  const showWelcomeCommands = isNewUser || isInactive || isNewVersion;

  // Save/update last used info immediately
  await saveLastUsedInfo(CURRENT_VERSION, Date.now());

  printBanner(modelToUse);

  if (!agent.getApiKey()) {
    console.log(chalk.hex('#ff9f0a')('  🔑 Gemini API Key is missing!'));
    console.log(`     Please type ${chalk.cyan('/key <your_api_key>')} to set and save it globally.`);
    console.log(chalk.dim("     Get a free key at https://aistudio.google.com\n"));
  } else if (showWelcomeCommands) {
    console.log(chalk.white.bold("  💡 Get started with interactive slash commands:"));
    console.log(`    ${chalk.hex('#0a84ff')('/model')} ${chalk.gray('[name]')} — View active model or switch to [name]`);
    console.log(`    ${chalk.hex('#0a84ff')('/clear')}        — Wipe conversation memory`);
    console.log(`    ${chalk.hex('#0a84ff')('/status')}       — Show active model and memory usage`);
    console.log(`    ${chalk.hex('#0a84ff')('/help')}         — Show help screen with configuration details`);
    console.log(`    ${chalk.hex('#0a84ff')('/exit')}         — Exit Coder`);
    console.log();
  }

  let isRlClosed = false;
  rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  rl.on("close", () => {
    isRlClosed = true;
  });

  process.stdin.on("keypress", (char, key) => {
    if (isHijacked || !rl) return;
    setImmediate(() => {
      if (rl && rl.line === "/") {
        console.log();
        console.log(chalk.dim("  Available Commands:"));
        console.log(`  ${chalk.hex('#0a84ff')('/model')} ${chalk.gray('[name]')} ${chalk.dim('— View active model or switch to [name]')}`);
        console.log(`  ${chalk.hex('#0a84ff')('/key')}   ${chalk.gray('[api_key]')} ${chalk.dim('— Set/save your Gemini API Key globally')}`);
        console.log(`  ${chalk.hex('#0a84ff')('/clear')}        ${chalk.dim('— Wipe conversation memory')}`);
        console.log(`  ${chalk.hex('#0a84ff')('/status')}       ${chalk.dim('— Show active model and memory usage')}`);
        console.log(`  ${chalk.hex('#0a84ff')('/help')}         ${chalk.dim('— Show help screen')}`);
        console.log(`  ${chalk.hex('#0a84ff')('/exit')}         ${chalk.dim('— Exit Coder')}`);
        console.log();
        rl._refreshLine();
      }
    });
  });

  let inputBuffer = "";
  let pasteTimeout: NodeJS.Timeout | null = null;
  let lineCountInBurst = 0;


  async function executeAgentChat(trimmed: string) {
    if (isRlClosed) return;

    // Pause standard input processing during agent thinking & updates
    try { rl.pause(); } catch {}

    // Built-in slash commands
    if (trimmed === "/exit" || trimmed === "/quit") {
      try { rl.close(); } catch {}
      process.exit(0);
    }

    if (trimmed === "/clear") {
      agent.clearMemory();
      console.log(chalk.hex('#30d158')('✓') + ' ' + chalk.gray('Memory cleared'));
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    if (trimmed === "/status") {
      console.log(chalk.dim(`session · ${agent.memoryStatus()}`));
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    if (trimmed.startsWith("/model")) {
      const parts = trimmed.split(/\s+/);
      if (parts.length === 1) {
        console.log(chalk.dim(`model   `) + chalk.gray(agent.getModel()));
        console.log(chalk.gray(`options `) + chalk.gray(VALID_MODELS.join(" · ")));
      } else {
        const newModel = parts[1];
        if (VALID_MODELS.includes(newModel)) {
          agent.setModel(newModel);
          console.log(chalk.hex('#30d158')('✓') + ' ' + chalk.gray(`Switched model to: ${newModel}`));
        } else {
          console.log(chalk.hex('#ff453a')('✕ error'));
          console.log(chalk.dim(`  Model must be one of: ${VALID_MODELS.join(" · ")}`));
        }
      }
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    if (trimmed.startsWith("/key")) {
      const parts = trimmed.split(/\s+/);
      if (parts.length === 1) {
        const keyToCheck = agent.getApiKey();
        if (keyToCheck) {
          const masked = keyToCheck.slice(0, 7) + "..." + keyToCheck.slice(-4);
          console.log(chalk.dim(`  Gemini API Key is set: `) + chalk.gray(masked));
        } else {
          console.log(chalk.hex('#ff453a')('✕ error') + chalk.dim(' — Gemini API Key is missing. Set it using: /key <your_api_key>'));
        }
      } else {
        const newKey = parts[1].trim();
        if (!newKey) {
          console.log(chalk.hex('#ff453a')('✕ error') + chalk.dim(' — API Key cannot be empty.'));
        } else {
          await saveApiKey(newKey);
          agent.setApiKey(newKey);
          console.log(chalk.hex('#30d158')('✓') + ' ' + chalk.gray('Gemini API Key saved and set successfully.'));
        }
      }
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    if (trimmed === "/help") {
      console.log(chalk.white.bold("\n  Interactive Commands:"));
      console.log(chalk.gray(`    /model [name] — View active model or switch to [name]
    /key [api_key]— Set/save your Gemini API Key globally (hides the key from the LLM)
    /clear        — Wipe conversation memory
    /status       — Show active model and memory usage
    /exit         — Exit Coder`));
      console.log(chalk.white.bold("\n  API Keys & Configuration:"));
      console.log(chalk.gray(`    • Stored at: ~/.coder-config.json
    • To change key: Type '/key <api_key>' or run 'coder-agent --set-key <key>'
    • Env variable option: GEMINI_API_KEY`));
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    // Block logic execution if API Key is missing
    if (!agent.getApiKey()) {
      console.log(chalk.hex('#ff453a')('✕ error') + chalk.dim(' — Gemini API Key is missing. Please set it using: /key <your_api_key>'));
      if (!isRlClosed) { try { rl.resume(); rl.prompt(); } catch {} }
      return;
    }

    currentAbortController = new AbortController();
    startHijack();

    try {
      await agent.chat(trimmed, currentAbortController.signal);
    } catch (err: any) {
      if (err?.name === "AbortError" || currentAbortController.signal.aborted) {
        console.log(chalk.hex('#ff453a')('\n✕ cancelled'));
      } else {
        console.log(chalk.hex('#ff453a')('✕ error'));
        if (err?.status === 401) {
          console.log(chalk.dim("  Invalid API key. Check your configuration."));
        } else if (err?.status === 429) {
          console.log(chalk.dim("  Rate limit exceeded on Gemini API."));
        } else {
          console.log(chalk.dim(`  ${err.message}`));
        }
      }
    } finally {
      stopHijack();
      currentAbortController = null;
    }

    if (!isRlClosed) {
      try {
        rl.resume();
        console.log(chalk.dim('────────────────────────────────────────────────'));
        rl.prompt();
      } catch {}
    }
  }

  console.log(chalk.dim('────────────────────────────────────────────────'));
  rl.setPrompt(chalk.hex('#0a84ff')('›') + ' ');
  rl.prompt();

  rl.on("line", (line: string) => {
    inputBuffer += (inputBuffer ? "\n" : "") + line;
    lineCountInBurst++;

    if (pasteTimeout) {
      clearTimeout(pasteTimeout);
    }

    pasteTimeout = setTimeout(async () => {
      pasteTimeout = null;
      const burstCount = lineCountInBurst;
      lineCountInBurst = 0;

      // Check if there is an unfinished line in the readline buffer (e.g. pasted text without trailing newline)
      const unfinishedLine = rl.line;

      // If we got multiple lines in this burst, or there is an unfinished line,
      // we consider it a multi-line paste. We don't submit yet; we let the user
      // edit the unfinished line or type more.
      if (burstCount > 1 || unfinishedLine.trim() !== "") {
        return;
      }

      const accumulatedInput = inputBuffer;
      inputBuffer = "";

      const trimmed = accumulatedInput.trim();
      if (!trimmed) {
        rl.prompt();
        return;
      }

      console.log(chalk.dim('────────────────────────────────────────────────'));
      await executeAgentChat(trimmed);
    }, 50);
  });

  // Handle Ctrl+C gracefully
  const sigintHandler = () => {
    if (currentAbortController) {
      currentAbortController.abort();
    } else if (inputBuffer !== "" || rl.line !== "") {
      inputBuffer = "";
      lineCountInBurst = 0;
      
      // Clear the current input buffer in readline
      rl.write(null, { ctrl: true, name: 'u' });
      console.log();
      console.log(chalk.dim('────────────────────────────────────────────────'));
      rl.setPrompt(chalk.hex('#0a84ff')('›') + ' ');
      rl.prompt();
    } else {
      rl.close();
      process.exit(0);
    }
  };

  process.on("SIGINT", sigintHandler);
  rl.on("SIGINT", sigintHandler);
}

main().catch((err) => {
  console.error(chalk.hex('#ff453a')('✕ error'));
  console.error(chalk.dim(`  ${err.message}`));
  process.exit(1);
});
