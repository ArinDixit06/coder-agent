import chalk from "chalk";
import * as path from "path";
import * as fs from "fs/promises";
import { TOOL_DEFINITIONS, dispatchTool } from "./tools.js";
import { Memory, Message, AgentMemoryScope, getAgentMemoryEntrypoint, getWorkspaceContext } from "./memory.js";
import { getProviderApiKey } from "./config.js";

interface ExtractedToolCall {
  id: string;
  name: string;
  args: Record<string, any>;
  rawText: string;
}

interface Diagnostic {
  resource: string;
  message: string;
  startLineNumber: number;
  endLineNumber?: number;
}

// Helper to fetch with a network timeout
async function fetchWithTimeout(url: string, options: any = {}, timeoutMs = 45000): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  let signal = controller.signal;
  if (options.signal) {
    const userSignal = options.signal;
    if (userSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error("Aborted");
    }
    userSignal.addEventListener("abort", () => controller.abort());
  }
  
  try {
    const response = await fetch(url, { ...options, signal });
    clearTimeout(timeoutId);
    return response;
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (error.name === "AbortError" && (!options.signal || !options.signal.aborted)) {
      throw new Error(`API Request timed out after ${timeoutMs}ms`);
    }
    throw error;
  }
}

// ─── Loading Spinner ──────────────────────────────────────────────────────────

let spinnerTimer: NodeJS.Timeout | null = null;
let currentFrame = 0;
const frames = ['·  ', '·· ', '···', ' ··', '  ·'];
const colorBlue = chalk.hex('#0a84ff');

function startSpinner(label: string) {
  stopSpinner();
  currentFrame = 0;
  process.stdout.write(`\r${colorBlue(frames[currentFrame])} ${chalk.dim(label)}`);
  spinnerTimer = setInterval(() => {
    currentFrame = (currentFrame + 1) % frames.length;
    process.stdout.write(`\r${colorBlue(frames[currentFrame])} ${chalk.dim(label)}`);
  }, 120);
}

function updateSpinner(label: string) {
  if (spinnerTimer) {
    process.stdout.write(`\r\x1b[K${colorBlue(frames[currentFrame])} ${chalk.dim(label)}`);
  }
}

function stopSpinner() {
  if (spinnerTimer) {
    clearInterval(spinnerTimer);
    spinnerTimer = null;
    process.stdout.write('\r\x1b[K');
  }
}

// ─── Formatting & Parsing Helpers ───────────────────────────────────────────

function normalizeFilePath(p: string): string {
  let normalized = p;
  if (process.platform === "win32" && /^\/[a-zA-Z]:/.test(normalized)) {
    normalized = normalized.slice(1);
  }
  try {
    return path.resolve(process.cwd(), normalized);
  } catch {
    return path.normalize(normalized);
  }
}

function extractDiagnostics(text: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const startIdx = Math.min(
    text.indexOf('[') === -1 ? Infinity : text.indexOf('['),
    text.indexOf('{') === -1 ? Infinity : text.indexOf('{')
  );
  
  if (startIdx !== -1 && startIdx !== Infinity) {
    const potentialJson = text.slice(startIdx).trim();
    try {
      let cleanedJson = potentialJson;
      if (cleanedJson.endsWith('```')) {
        cleanedJson = cleanedJson.slice(0, -3).trim();
      }
      
      const parsed = JSON.parse(cleanedJson);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      
      for (const item of items) {
        if (item && typeof item === 'object' && item.resource && item.message) {
          diagnostics.push({
            resource: String(item.resource),
            message: String(item.message),
            startLineNumber: Number(item.startLineNumber || item.line || 1),
            endLineNumber: item.endLineNumber ? Number(item.endLineNumber) : undefined
          });
        }
      }
    } catch {
      try {
        const resourceMatch = text.match(/"resource"\s*:\s*"([^"]+)"/);
        const messageMatch = text.match(/"message"\s*:\s*"([^"]+)"/);
        const lineMatch = text.match(/"startLineNumber"\s*:\s*(\d+)/) || text.match(/"line"\s*:\s*(\d+)/);
        
        if (resourceMatch && messageMatch) {
          diagnostics.push({
            resource: resourceMatch[1],
            message: messageMatch[1].replace(/\\n/g, '\n'),
            startLineNumber: lineMatch ? parseInt(lineMatch[1], 10) : 1
          });
        }
      } catch {}
    }
  }
  
  return diagnostics;
}

function extractFilePaths(text: string): string[] {
  const pathRegex = /(?:\.\/|\.\.\\|[a-zA-Z]:\\)?(?:[a-zA-Z0-9_\-\.]+[\\\/])+[a-zA-Z0-9_\-\.]+\.[a-zA-Z0-9]+/g;
  const fileRegex = /\b[a-zA-Z0-9_\-\.]+\.[a-zA-Z0-9]+\b/g;
  
  const matches = new Set<string>();
  let match;
  while ((match = pathRegex.exec(text)) !== null) {
    matches.add(match[0]);
  }
  while ((match = fileRegex.exec(text)) !== null) {
    matches.add(match[0]);
  }
  
  const paths: string[] = [];
  for (const m of matches) {
    const trimmed = m.trim();
    if (!trimmed) continue;
    if (/^\d/.test(trimmed)) continue;
    if (trimmed.includes("://") || trimmed.startsWith("http")) continue;
    paths.push(trimmed);
  }
  return paths;
}

async function enrichShellErrorResult(output: string): Promise<string> {
  if (!output) return output;

  const filesToEnrich: Map<string, Set<number>> = new Map();

  // Helper to add file/line to our map
  const addFileLine = (filePath: string, lineStr: string) => {
    const line = parseInt(lineStr, 10);
    if (isNaN(line) || line <= 0) return;
    
    // Normalize path
    const normalized = normalizeFilePath(filePath);
    
    // Skip if it contains node_modules or is an internal/system module
    if (normalized.includes("node_modules") || normalized.includes("node:internal")) {
      return;
    }
    
    if (!filesToEnrich.has(normalized)) {
      filesToEnrich.set(normalized, new Set());
    }
    filesToEnrich.get(normalized)!.add(line);
  };

  // 1. Generic compiler/traceback matches: path:line:col or path:line
  const genericErrorRegex = /(?:^|\s|file:\/\/\/)([a-zA-Z]:[\\/][^:\s"'\)]+|[^:\s"'\(\)]+\.[a-zA-Z0-9]+):(\d+)(?::(\d+))?/g;
  let match;
  while ((match = genericErrorRegex.exec(output)) !== null) {
    addFileLine(match[1], match[2]);
  }

  // 2. Python traceback matches: File "path", line number
  const pythonErrorRegex = /File\s+"([^"]+)",\s*line\s*(\d+)/gi;
  let pyMatch;
  while ((pyMatch = pythonErrorRegex.exec(output)) !== null) {
    addFileLine(pyMatch[1], pyMatch[2]);
  }

  if (filesToEnrich.size === 0) {
    return output;
  }

  // Generate snippet contexts
  let enrichmentBlock = "\n\n### 🔍 Code Context for Errors/Warnings:\n";
  let snippetCount = 0;

  for (const [filePath, lines] of filesToEnrich.entries()) {
    try {
      // Check if file exists and is a file
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) continue;

      const fileContent = await fs.readFile(filePath, "utf-8");
      const allLines = fileContent.split(/\r?\n/);

      // Sort lines
      const sortedLines = Array.from(lines).sort((a, b) => a - b);
      
      // Merge overlapping line windows to avoid duplicate printing
      const windows: { start: number; end: number; targetLine: number }[] = [];
      for (const line of sortedLines) {
        const start = Math.max(1, line - 5);
        const end = Math.min(allLines.length, line + 5);
        
        // If it overlaps with the last window, merge them
        if (windows.length > 0 && start <= windows[windows.length - 1].end + 2) {
          windows[windows.length - 1].end = Math.max(windows[windows.length - 1].end, end);
        } else {
          windows.push({ start, end, targetLine: line });
        }
      }

      const relativePath = path.relative(process.cwd(), filePath);

      for (const window of windows) {
        if (snippetCount >= 10) break; // Limit to max 10 snippets to avoid context bloating
        
        snippetCount++;
        enrichmentBlock += `\n**File**: \`${relativePath}\` (Around line ${window.targetLine})\n\`\`\`${path.extname(filePath).slice(1) || "txt"}\n`;
        
        for (let l = window.start; l <= window.end; l++) {
          const isTarget = lines.has(l);
          const prefix = isTarget ? " > " : "   ";
          const lineNumStr = String(l).padStart(5, " ");
          enrichmentBlock += `${prefix}${lineNumStr} | ${allLines[l - 1]}\n`;
        }
        enrichmentBlock += `\`\`\`\n`;
      }
    } catch (err) {
      // Silent catch (e.g. file doesn't exist, permission denied, etc.)
    }
    if (snippetCount >= 10) break;
  }

  if (snippetCount > 0) {
    return output + enrichmentBlock;
  }

  return output;
}

function getToolBadge(name: string): string {
  const blue = chalk.hex('#0a84ff');
  const amber = chalk.hex('#ff9f0a');
  const green = chalk.hex('#30d158');
  const purple = chalk.hex('#bf5af2');
  
  switch (name) {
    case "read_file":
    case "read_file_lines":
    case "find_symbols":
      return blue("[read]  ");
    case "write_file":
    case "patch_file":
      return amber("[write] ");
    case "run_shell":
      return green("[run]   ");
    case "list_directory":
    case "find_files":
    case "search_grep":
    case "web_search":
      return blue("[search]");
    case "ui_ux_ultra_pro_max":
    case "generate_presentation":
      return purple("[design]");
    default:
      return blue("[tool]  ");
  }
}

function getToolTargetDescription(name: string, args: any): string {
  switch (name) {
    case "read_file":
    case "read_file_lines":
    case "find_symbols":
    case "write_file":
    case "patch_file":
      return args.file_path || "unknown file";
    case "run_shell":
      return args.command || "unknown command";
    case "list_directory":
      return args.dir_path || ".";
    case "find_files":
      return `find: "${args.query}"`;
    case "search_grep":
      return `grep: "${args.query}"`;
    case "web_search":
      return `search: "${args.query}"`;
    case "ui_ux_ultra_pro_max":
      return args.description || "unknown design";
    case "generate_presentation":
      return args.file_path || "unknown file";
    default:
      return JSON.stringify(args);
  }
}

function getToolDetailsDescription(name: string, args: any): string {
  switch (name) {
    case "read_file":
      return "read entire file";
    case "read_file_lines":
      return `lines ${args.start_line}–${args.end_line}`;
    case "find_symbols":
      return "extract structural symbols";
    case "write_file":
      return `write ${args.content?.length || 0} chars`;
    case "patch_file":
      return "apply selective patch";
    case "run_shell":
      return `cwd: ${args.cwd || "project root"}`;
    case "list_directory":
      return "list directory contents";
    case "find_files":
      return `search in ${args.dir_path || "."}`;
    case "search_grep":
      return args.is_regex ? "regex search" : "literal search";
    case "web_search":
      return "DuckDuckGo search";
    case "ui_ux_ultra_pro_max":
      return `output: ${args.output_path || "ui-preview.html"}`;
    case "generate_presentation":
      return `title: ${args.title} (${args.slides?.length || 0} slides)`;
    default:
      return "";
  }
}

function getToolSuccessSummary(name: string, args: any, result: string): string {
  switch (name) {
    case "read_file":
      return `read ${args.file_path} (${result.length} chars)`;
    case "read_file_lines":
      return `read lines ${args.start_line}–${args.end_line} in ${args.file_path}`;
    case "find_symbols":
      const symbolCount = result.split("\n").length - 1;
      return `extracted ${symbolCount} symbols from ${args.file_path}`;
    case "write_file":
      return `written changes to ${args.file_path}`;
    case "patch_file":
      return `patched file ${args.file_path}`;
    case "run_shell":
      return `executed command: ${args.command}`;
    case "list_directory":
      return `listed ${args.dir_path || "."}`;
    case "find_files":
      const fileCount = result.split("\n").length;
      return `found ${fileCount} matching files`;
    case "search_grep":
      const occurrenceCount = result.split("\n").length;
      return `found ${occurrenceCount} occurrences`;
    case "web_search":
      return `retrieved search results for "${args.query}"`;
    case "ui_ux_ultra_pro_max":
      return `created UI design for: ${args.description}`;
    case "generate_presentation":
      return `generated PowerPoint: ${args.file_path}`;
    default:
      return "completed successfully";
  }
}

function formatResponseText(text: string): string {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map(part => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return chalk.white.bold(part.slice(2, -2));
    }
    return chalk.white(part);
  }).join('');
}
function normalizeCode(code: string): string {
  if (!code) return "";
  return code
    .toLowerCase()
    .replace(/\s+/g, "")
    .trim();
}

function getLoopCheckKey(toolCalls: any[]): string {
  if (!toolCalls || toolCalls.length === 0) return "";
  const parts = toolCalls.map(tc => {
    const name = tc.function?.name || "";
    let args: Record<string, any> = {};
    try {
      const rawArgs = tc.function?.arguments;
      args = typeof rawArgs === 'string'
        ? JSON.parse(rawArgs)
        : rawArgs;
      if (args && typeof args === "object") {
        if (args.filepath && !args.file_path) args.file_path = args.filepath;
        if (args.path && !args.file_path) args.file_path = args.path;
        if (args.dirpath && !args.dir_path) args.dir_path = args.dirpath;
      }
    } catch {}

    const filePath = args.file_path || args.dir_path || "";
    const normalizedPath = filePath ? normalizeFilePath(filePath).toLowerCase() : "";

    switch (name) {
      case "read_file":
        return `read_file:${normalizedPath}`;
      case "read_file_lines":
        const start = args.start_line ?? "";
        const end = args.end_line ?? "";
        return `read_file_lines:${normalizedPath}:${start}-${end}`;
      case "write_file":
        return `write_file:${normalizedPath}`;
      case "patch_file":
        const targetCode = normalizeCode(args.target_code || "");
        return `patch_file:${normalizedPath}:${targetCode}`;
      case "list_directory":
        return `list_directory:${normalizedPath}`;
      case "run_shell":
        const cmd = (args.command || "").toLowerCase().trim().replace(/\s+/g, " ");
        return `run_shell:${cmd}`;
      case "web_search":
        const qSearch = (args.query || "").toLowerCase().trim().replace(/\s+/g, " ");
        return `web_search:${qSearch}`;
      case "find_files":
        const qFind = (args.query || "").toLowerCase().trim().replace(/\s+/g, " ");
        return `find_files:${normalizedPath}:${qFind}`;
      case "search_grep":
        const qGrep = (args.query || "").toLowerCase().trim().replace(/\s+/g, " ");
        return `search_grep:${qGrep}`;
      case "ui_ux_ultra_pro_max":
        return `ui_ux_ultra_pro_max:${(args.description || "").toLowerCase().trim()}`;
      case "generate_presentation":
        return `generate_presentation:${normalizedPath}`;
      default:
        return `${name}:${JSON.stringify(args)}`;
    }
  });

  return parts.sort().join(";");
}

function hasRepeatingCycle(history: string[]): boolean {
  const n = history.length;
  for (let len = 1; len <= 4; len++) {
    if (n >= len * 2) {
      const minRepeats = 2; // Flag loop if any sequence of length 1-4 repeats twice consecutively
      if (n >= len * minRepeats) {
        let isLoop = true;
        const lastBlock = history.slice(n - len);
        for (let r = 1; r < minRepeats; r++) {
          const prevBlock = history.slice(n - len * (r + 1), n - len * r);
          if (JSON.stringify(lastBlock) !== JSON.stringify(prevBlock)) {
            isLoop = false;
            break;
          }
        }
        if (isLoop) {
          return true;
        }
      }
    }
  }
  return false;
}

function getJaccardSimilarity(str1: string, str2: string): number {
  const getWords = (str: string) => {
    return new Set(
      str
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .split(/\s+/)
        .filter(w => w.length > 2)
    );
  };
  
  const words1 = getWords(str1);
  const words2 = getWords(str2);
  
  if (words1.size === 0 && words2.size === 0) return 1.0;
  if (words1.size === 0 || words2.size === 0) return 0.0;
  
  let intersectionCount = 0;
  for (const w of words1) {
    if (words2.has(w)) {
      intersectionCount++;
    }
  }
  
  const unionSize = words1.size + words2.size - intersectionCount;
  return intersectionCount / unionSize;
}

function hasRepeatingThoughtCycle(thoughts: string[]): boolean {
  const n = thoughts.length;
  const nonEmptyThoughts = thoughts.filter(t => t.trim().length > 10);
  const m = nonEmptyThoughts.length;
  
  for (let len = 1; len <= 4; len++) {
    if (m >= len * 2) {
      const minRepeats = len === 1 ? 2 : (len === 2 ? 3 : 2);
      if (m >= len * minRepeats) {
        let isLoop = true;
        const lastBlock = nonEmptyThoughts.slice(m - len);
        
        for (let r = 1; r < minRepeats; r++) {
          const prevBlock = nonEmptyThoughts.slice(m - len * (r + 1), m - len * r);
          for (let i = 0; i < len; i++) {
            const sim = getJaccardSimilarity(lastBlock[i], prevBlock[i]);
            if (sim < 0.60) {
              isLoop = false;
              break;
            }
          }
          if (!isLoop) break;
        }
        
        if (isLoop) {
          return true;
        }
      }
    }
  }
  return false;
}

function generateLoopSummary(messages: Message[]): string {
  const readFiles = new Set<string>();
  const modifiedFiles = new Set<string>();
  const commandsRun: { cmd: string; ok: boolean; error?: string }[] = [];
  let lastError = "";

  for (const msg of messages) {
    if (msg.role === "assistant" && msg.tool_calls) {
      for (const tc of msg.tool_calls) {
        const name = tc.function?.name;
        let args: any = {};
        try {
          args = JSON.parse(tc.function.arguments);
        } catch {}

        if (name === "read_file" || name === "read_file_lines" || name === "find_symbols") {
          if (args.file_path) readFiles.add(args.file_path);
        } else if (name === "write_file" || name === "patch_file") {
          if (args.file_path) modifiedFiles.add(args.file_path);
        } else if (name === "run_shell") {
          if (args.command) {
            commandsRun.push({ cmd: args.command, ok: true });
          }
        }
      }
    } else if (msg.role === "tool") {
      const content = msg.content || "";
      if (content.startsWith("ERROR:")) {
        lastError = content;
      }
      
      // Update the status of the last run command if applicable
      if (msg.name === "run_shell" && commandsRun.length > 0) {
        const lastCmd = commandsRun[commandsRun.length - 1];
        if (content.startsWith("EXIT") || content.startsWith("ERROR:")) {
          lastCmd.ok = false;
          lastCmd.error = content.split("\n")[0];
        }
      }
    }
  }

  let summary = "### Summary of Attempts Prior to Context Reset:\n";
  if (readFiles.size > 0) {
    summary += `* **Files Investigated**:\n` + Array.from(readFiles).map(f => `  - \`${f}\``).join("\n") + "\n";
  }
  if (modifiedFiles.size > 0) {
    summary += `* **Files Modified**:\n` + Array.from(modifiedFiles).map(f => `  - \`${f}\``).join("\n") + "\n";
  }
  if (commandsRun.length > 0) {
    summary += `* **Shell Commands Attempted**:\n` + commandsRun.map(c => `  - \`${c.cmd}\` (${c.ok ? "succeeded" : `FAILED: ${c.error || "error"}`})`).join("\n") + "\n";
  }
  if (lastError) {
    summary += `* **Last Tool Error Encountered**: \`${lastError.split("\n")[0]}\`\n`;
  }

  if (readFiles.size === 0 && modifiedFiles.size === 0 && commandsRun.length === 0) {
    return "";
  }

  return summary;
}

// ─── Extract Text Tool Calls ──────────────────────────────────────────────────

function extractTextToolCalls(content: string): ExtractedToolCall[] {
  const calls: ExtractedToolCall[] = [];
  const pattern1 = /<function\((\w+)\)>([\s\S]*?)(?:<\/function>)?/g;
  let match;
  while ((match = pattern1.exec(content)) !== null) {
    try {
      const name = match[1];
      const argsText = match[2].trim();
      const args = JSON.parse(argsText);
      calls.push({
        id: `text_call_${Math.random().toString(36).substring(2, 9)}`,
        name,
        args,
        rawText: match[0]
      });
    } catch {}
  }
  
  const pattern1b = /<function\((\w+)\)({[\s\S]*?})>(?:<\/function>)?/g;
  pattern1b.lastIndex = 0;
  while ((match = pattern1b.exec(content)) !== null) {
    try {
      const name = match[1];
      const argsText = match[2].trim();
      if (calls.some(c => c.rawText === match![0])) continue;
      const args = JSON.parse(argsText);
      calls.push({
        id: `text_call_${Math.random().toString(36).substring(2, 9)}`,
        name,
        args,
        rawText: match[0]
      });
    } catch {}
  }

  const pattern2 = /<function=(\w+)>({[\s\S]*?})<\/function>/g;
  pattern2.lastIndex = 0;
  while ((match = pattern2.exec(content)) !== null) {
    try {
      const name = match[1];
      const args = JSON.parse(match[2]);
      if (calls.some(c => c.rawText === match![0])) continue;
      calls.push({
        id: `text_call_${Math.random().toString(36).substring(2, 9)}`,
        name,
        args,
        rawText: match[0]
      });
    } catch {}
  }

  return calls;
}

// ─── Gemini API client with Auto-Rotation Fallback ────────────────────────────

const lastRequestTimestamps: Record<string, number> = {};

function getProviderAndModel(modelName: string): { provider: string; model: string } {
  const lowercase = modelName.toLowerCase();
  if (lowercase.startsWith("groq/")) {
    return { provider: "groq", model: modelName.slice(5) };
  }
  if (lowercase.startsWith("mistral/")) {
    return { provider: "mistral", model: modelName.slice(8) };
  }
  if (lowercase.startsWith("openrouter/")) {
    return { provider: "openrouter", model: modelName.slice(11) };
  }
  if (lowercase.startsWith("nvidia/")) {
    return { provider: "nvidia", model: modelName.slice(7) };
  }
  if (lowercase.startsWith("github/")) {
    return { provider: "github", model: modelName.slice(7) };
  }
  return { provider: "gemini", model: modelName };
}

function getProviderEndpoint(provider: string): string {
  switch (provider) {
    case "gemini":
      return "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    case "groq":
      return "https://api.groq.com/openai/v1/chat/completions";
    case "mistral":
      return "https://api.mistral.ai/v1/chat/completions";
    case "openrouter":
      return "https://openrouter.ai/api/v1/chat/completions";
    case "nvidia":
      return "https://integrate.api.nvidia.com/v1/chat/completions";
    case "github":
      return "https://models.inference.ai.azure.com/chat/completions";
  }
  return "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
}

function getRequiredDelayMs(provider: string, model: string): number {
  const lowercaseModel = model.toLowerCase();
  switch (provider) {
    case "gemini":
      if (lowercaseModel.includes("pro")) {
        return 6000; // 6s for Pro (allows faster tool loop)
      }
      if (lowercaseModel.includes("gemma")) {
        return 1000; // 1000ms for Gemma models
      }
      return 1000; // 1s for Flash
    case "groq":
      return 800; // 800ms
    case "mistral":
      return 800; // 800ms
    case "openrouter":
      return 1500; // 1.5s
    case "nvidia":
      return 1000; // 1s
    case "github":
      if (lowercaseModel.includes("sonnet") || lowercaseModel.includes("gpt-4o")) {
        return 6000; // 6s for flagship
      }
      return 2000; // 2s for open-weights
  }
  return 1000; // default fallback
}

const DEFAULT_ROTATION_MAP: Record<string, string[]> = {
  gemini: [
    "gemini-2.5-flash",
    "gemini-3.1-flash-lite",
    "gemma-4-31b-it",
    "gemma-4-26b-a4b-it"
  ],
  groq: [
    "groq/llama-3.3-70b-specdec",
    "groq/gemma-2-9b-it"
  ],
  mistral: [
    "mistral/codestral",
    "mistral/mistral-large-latest"
  ],
  openrouter: [
    "openrouter/qwen/qwen-2.5-coder-32b-instruct:free",
    "openrouter/deepseek/deepseek-r1:free",
    "openrouter/meta-llama/llama-3.3-70b-instruct:free"
  ],
  nvidia: [
    "nvidia/qwen-2.5-coder-32b-instruct",
    "nvidia/deepseek-r1",
    "nvidia/meta/llama-3.3-70b-instruct"
  ],
  github: [
    "github/claude-3.5-sonnet",
    "github/gpt-4o",
    "github/meta-llama-3.3-70b-instruct"
  ]
};

function mergeDefinedObject(target: any, source: any): any {
  if (source === null || source === undefined) return target;
  if (typeof source !== "object" || Array.isArray(source)) return source;
  const result = (target && typeof target === "object" && !Array.isArray(target)) ? { ...target } : {};
  for (const key of Object.keys(source)) {
    const val = source[key];
    if (val === null || val === undefined) continue;
    if (typeof val === "object" && !Array.isArray(val)) {
      result[key] = mergeDefinedObject(result[key], val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

function getToolCallThoughtSignature(tc: any): string | undefined {
  if (!tc) return undefined;
  return (
    tc.extra_content?.google?.thought_signature ||
    tc.extra_content?.google?.thoughtSignature ||
    tc.thought_signature ||
    tc.thoughtSignature ||
    tc.function?.thought_signature ||
    tc.function?.thoughtSignature
  );
}

function getMessageThoughtSignature(msg: any): string | undefined {
  if (!msg) return undefined;
  let sig =
    msg.extra_content?.google?.thought_signature ||
    msg.extra_content?.google?.thoughtSignature ||
    msg.thought_signature ||
    msg.thoughtSignature;

  if (!sig && Array.isArray(msg.reasoning_details)) {
    for (const detail of msg.reasoning_details) {
      if (detail) {
        sig = detail.signature || detail.thought_signature || detail.thoughtSignature;
        if (sig) break;
      }
    }
  }
  return sig;
}

function attachGoogleThoughtSignature(tc: any, sig: string): any {
  const nextGoogle = { ...(tc.extra_content?.google || {}) };
  delete nextGoogle.thoughtSignature;
  nextGoogle.thought_signature = sig;
  return {
    ...(tc.extra_content || {}),
    google: nextGoogle,
  };
}

function ensureThoughtSignature(responseMessage: any) {
  if (!responseMessage) return;

  const msgSig = getMessageThoughtSignature(responseMessage);
  if (msgSig) {
    responseMessage.extra_content = attachGoogleThoughtSignature(responseMessage, msgSig);
  }

  const toolCalls = responseMessage.tool_calls;
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return;

  let firstRealSig = msgSig;
  if (!firstRealSig) {
    for (const tc of toolCalls) {
      const tcSig = getToolCallThoughtSignature(tc);
      if (tcSig) {
        firstRealSig = tcSig;
        break;
      }
    }
  }

  const firstToolCallHasRealSig = Boolean(getToolCallThoughtSignature(toolCalls[0]));

  for (let i = 0; i < toolCalls.length; i++) {
    const tc = toolCalls[i];
    if (!tc) continue;

    const tcSig = getToolCallThoughtSignature(tc);
    if (tcSig) {
      tc.extra_content = attachGoogleThoughtSignature(tc, tcSig);
    } else if (i === 0 || !firstToolCallHasRealSig) {
      // Preserve Google's parallel-call rule: if the first call already carries
      // a real signature, subsequent calls in the same turn don't need one;
      // otherwise ensure every missing call has a valid fallback signature.
      const fallbackSig = firstRealSig || "skip_thought_signature_validator";
      tc.extra_content = attachGoogleThoughtSignature(tc, fallbackSig);
    }
  }
}

function sanitizeMessagesForAPI(messages: any[], provider?: string): any[] {
  if (!messages || !Array.isArray(messages)) return messages;
  const isGemini = provider === "gemini";

  return messages.map(msg => {
    if (!msg) return msg;
    const sanitized: any = {
      role: msg.role,
      content: msg.content
    };
    if (msg.name !== undefined) sanitized.name = msg.name;
    if (msg.tool_call_id !== undefined) sanitized.tool_call_id = msg.tool_call_id;
    if (isGemini && msg.extra_content !== undefined) {
      sanitized.extra_content = msg.extra_content;
    }

    if (msg.tool_calls && Array.isArray(msg.tool_calls)) {
      const msgSig = getMessageThoughtSignature(msg);
      const firstTcHasSig = Boolean(getToolCallThoughtSignature(msg.tool_calls[0]));

      sanitized.tool_calls = msg.tool_calls.map((tc: any, idx: number) => {
        if (!tc) return tc;
        const sanitizedTc: any = {
          id: tc.id,
          type: tc.type || "function",
        };
        if (tc.function) {
          sanitizedTc.function = {
            name: tc.function.name,
            arguments: tc.function.arguments
          };
        }

        if (isGemini) {
          const tcSig = getToolCallThoughtSignature(tc);
          if (tcSig) {
            sanitizedTc.extra_content = attachGoogleThoughtSignature(tc, tcSig);
          } else if (idx === 0 || !firstTcHasSig) {
            sanitizedTc.extra_content = attachGoogleThoughtSignature(
              tc,
              msgSig || "skip_thought_signature_validator"
            );
          } else if (tc.extra_content) {
            sanitizedTc.extra_content = tc.extra_content;
          }
        }
        return sanitizedTc;
      });
    }
    return sanitized;
  });
}

function extractRetryDelayMs(err: any, errText: string): number | null {
  try {
    if (errText) {
      const parsed = JSON.parse(errText);
      let obj = parsed;
      if (Array.isArray(obj) && obj.length > 0) {
        obj = obj[0];
      }
      
      if (obj && typeof obj === "object") {
        const details = obj.details || (obj.error && obj.error.details);
        if (Array.isArray(details)) {
          for (const d of details) {
            if (d && d["@type"] === "type.googleapis.com/google.rpc.RetryInfo" && d.retryDelay) {
              const sec = parseFloat(d.retryDelay);
              if (!isNaN(sec) && sec > 0) {
                return Math.ceil(sec * 1000);
              }
            }
          }
        }
      }
    }
  } catch {}

  const match = /Please retry in ([\d\.]+)s/i.exec(errText || err?.message || "");
  if (match) {
    const sec = parseFloat(match[1]);
    if (!isNaN(sec) && sec > 0) {
      return Math.ceil(sec * 1000);
    }
  }

  return null;
}

async function callAPIWithRotationAndThrottling(
  defaultApiKey: string,
  params: any,
  maxRetries = 3,
  initialDelayMs = 1500,
  signal?: AbortSignal,
  silent = false,
  onChunk?: (chunk: string) => void
): Promise<{ data: any; modelUsed: string }> {
  const { provider: initialProvider } = getProviderAndModel(params.model);
  let rotationList = DEFAULT_ROTATION_MAP[initialProvider] || DEFAULT_ROTATION_MAP.gemini;
  
  let currentModel = params.model;
  let modelIndex = rotationList.indexOf(currentModel);
  if (modelIndex === -1) {
    rotationList = [currentModel, ...rotationList];
    modelIndex = 0;
  }
  
  let totalRotations = 0;
  const maxTotalRotations = rotationList.length * 3; // Try all models in rotation list up to 3 times
  
  while (totalRotations < maxTotalRotations) {
    if (signal?.aborted) {
      const abortErr = new Error("The user aborted a request.");
      abortErr.name = "AbortError";
      throw abortErr;
    }

    const { provider, model: actualModelName } = getProviderAndModel(currentModel);
    const providerKey = await getProviderApiKey(provider) || defaultApiKey;
    if (!providerKey) {
      throw new Error(`API key for provider '${provider}' is missing. Please set it using: /key ${provider} <api_key>`);
    }

    // Apply rate-limiting throttle cooldown
    const requiredDelay = getRequiredDelayMs(provider, actualModelName);
    const lastRequestTime = lastRequestTimestamps[provider] || 0;
    const elapsed = Date.now() - lastRequestTime;
    
    if (elapsed < requiredDelay) {
      const waitMs = requiredDelay - elapsed;
      if (!silent) {
        updateSpinner(`thinking (cooling down ${Math.round(waitMs / 1000)}s for rate-limit)...`);
      }
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, waitMs);
        if (signal) {
          const onAbort = () => {
            clearTimeout(timer);
            const abortErr = new Error("The user aborted a request.");
            abortErr.name = "AbortError";
            reject(abortErr);
          };
          signal.addEventListener("abort", onAbort);
        }
      });
    }

    lastRequestTimestamps[provider] = Date.now();

    try {
      if (!silent) {
        updateSpinner(`thinking (contacting API / ${actualModelName})...`);
      }
      const endpoint = getProviderEndpoint(provider);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${providerKey}`
      };
      if (provider === "openrouter") {
        headers["HTTP-Referer"] = "https://github.com/google/antigravity";
        headers["X-Title"] = "Coder Agent";
      }

      const sanitizedMessages = params.messages ? sanitizeMessagesForAPI(params.messages, provider) : undefined;
      const requestBody = { ...params, model: actualModelName };
      if (sanitizedMessages) {
        requestBody.messages = sanitizedMessages;
      }

      const res = await fetchWithTimeout(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        signal
      }, 45000);
      
      if (!res.ok) {
        const errText = await res.text();
        let errMsg = `${provider.toUpperCase()} API error (${res.status}): ${errText}`;
        try {
          let parsed = JSON.parse(errText);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed = parsed[0];
          }
          if (parsed && typeof parsed === "object") {
            if (parsed.error && typeof parsed.error === "object") {
              if (typeof parsed.error.message === "string") {
                errMsg = `${provider.toUpperCase()} API error (${res.status}): ${parsed.error.message.trim()}`;
              } else if (typeof parsed.error === "string") {
                errMsg = `${provider.toUpperCase()} API error (${res.status}): ${parsed.error.trim()}`;
              }
            } else if (parsed.message && typeof parsed.message === "string") {
              errMsg = `${provider.toUpperCase()} API error (${res.status}): ${parsed.message.trim()}`;
            }
          }
        } catch {}
        
        // Clean and compact error message to a single line
        const cleanMsg = errMsg.replace(/\r?\n/g, " ");
        const err = new Error(cleanMsg);
        (err as any).status = res.status;
        (err as any).errText = errText;
        throw err;
      }
      
      if (params.stream) {
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulatedContent = "";
        let accumulatedToolCalls: any[] = [];
        let extraMessageFields: any = {};

        const processChunk = (chunk: Uint8Array) => {
          buffer += decoder.decode(chunk, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            if (trimmed === "data: [DONE]") break;

            if (trimmed.startsWith("data: ")) {
              try {
                const parsed = JSON.parse(trimmed.slice(6));
                const choice = parsed.choices?.[0];
                if (!choice) continue;

                const delta = choice.delta;
                if (delta) {
                  for (const key of Object.keys(delta)) {
                    if (key !== "role" && key !== "content" && key !== "tool_calls") {
                      if (key === "reasoning_content" || key === "reasoning" || key === "thought") {
                        extraMessageFields[key] = (extraMessageFields[key] || "") + (delta[key] || "");
                      } else if (key === "reasoning_details") {
                        if (!extraMessageFields.reasoning_details) {
                          extraMessageFields.reasoning_details = [];
                        }
                        const chunkDetails = delta.reasoning_details;
                        if (Array.isArray(chunkDetails)) {
                          for (const detail of chunkDetails) {
                            const idx = detail.index ?? 0;
                            if (!extraMessageFields.reasoning_details[idx]) {
                              extraMessageFields.reasoning_details[idx] = { ...detail };
                            } else {
                              const existing = extraMessageFields.reasoning_details[idx];
                              for (const dKey of Object.keys(detail)) {
                                if (dKey === "text" || dKey === "summary" || dKey === "data") {
                                  existing[dKey] = (existing[dKey] || "") + (detail[dKey] || "");
                                } else if (dKey !== "index") {
                                  existing[dKey] = detail[dKey];
                                }
                              }
                            }
                          }
                        }
                      } else {
                        extraMessageFields[key] = mergeDefinedObject(extraMessageFields[key], delta[key]);
                      }
                    }
                  }
                }
                const content = choice.delta?.content;
                if (content) {
                  accumulatedContent += content;
                  if (onChunk) {
                    onChunk(content);
                  }
                  if (!silent) {
                    const maxLen = (process.stdout.columns || 80) - 20;
                    let display = accumulatedContent.replace(/\r?\n/g, " ");
                    if (display.length > maxLen) {
                      display = "..." + display.slice(-maxLen + 3);
                    }
                    updateSpinner(chalk.dim("thinking: ") + chalk.gray(display));
                  }
                }

                const toolCalls = choice.delta?.tool_calls;
                if (toolCalls) {
                  for (const tc of toolCalls) {
                    const idx = tc.index ?? 0;
                    if (!accumulatedToolCalls[idx]) {
                      accumulatedToolCalls[idx] = {
                        id: tc.id || "",
                        type: "function",
                        function: { name: "", arguments: "" }
                      };
                    }
                    if (tc.id) accumulatedToolCalls[idx].id = tc.id;
                    if (tc.function?.name) {
                      accumulatedToolCalls[idx].function.name += tc.function.name;
                    }
                    if (tc.function?.arguments) {
                      accumulatedToolCalls[idx].function.arguments += tc.function.arguments;
                    }
                    if (tc.function) {
                      for (const key of Object.keys(tc.function)) {
                        if (key !== "name" && key !== "arguments") {
                          accumulatedToolCalls[idx].function[key] = mergeDefinedObject(
                            accumulatedToolCalls[idx].function[key],
                            tc.function[key]
                          );
                        }
                      }
                    }
                    for (const key of Object.keys(tc)) {
                      if (key !== "index" && key !== "id" && key !== "type" && key !== "function") {
                        accumulatedToolCalls[idx][key] = mergeDefinedObject(
                          accumulatedToolCalls[idx][key],
                          tc[key]
                        );
                      }
                    }
                  }
                }
              } catch (e) {
                // Ignore partial JSON parse errors
              }
            }
          }
        };

        const bodyStream = res.body as any;
        if (bodyStream && typeof bodyStream[Symbol.asyncIterator] === "function") {
          for await (const chunk of bodyStream) {
            if (signal?.aborted) {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              throw abortErr;
            }
            processChunk(chunk);
          }
        } else if (bodyStream && typeof bodyStream.getReader === "function") {
          const reader = bodyStream.getReader();
          while (true) {
            if (signal?.aborted) {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              throw abortErr;
            }
            const { done, value } = await reader.read();
            if (done) break;
            if (value) processChunk(value);
          }
        }

        // Flush remaining buffer in case the final chunk didn't end with a newline
        if (buffer.trim()) {
          buffer += "\n";
          processChunk(new Uint8Array());
        }

        if (!silent) {
          stopSpinner();
          if (accumulatedToolCalls.length === 0 && accumulatedContent.trim() !== "") {
            console.log(formatResponseText(accumulatedContent));
          }
        }

        const finalResponse = {
          choices: [
            {
              message: {
                role: "assistant",
                content: accumulatedContent,
                tool_calls: accumulatedToolCalls.length > 0 ? accumulatedToolCalls.filter(Boolean) : undefined,
                ...extraMessageFields
              }
            }
          ]
        };

        ensureThoughtSignature(finalResponse.choices[0].message);

        return { data: finalResponse, modelUsed: currentModel };
      }

      const data = await res.json();
      ensureThoughtSignature(data.choices?.[0]?.message);
      return { data, modelUsed: currentModel };
    } catch (err: any) {
      if (signal?.aborted || err?.name === "AbortError") {
        throw err;
      }
      if (err.message && (err.message.includes("API key for provider") || err.message.includes("missing"))) {
        throw err;
      }
      totalRotations++;
      const status = err?.status;
      const isRetryableError = status === 429 || status === 503 || (status >= 500 && status < 600) || !status;
      const isModelError = status === 404 || status === 400;
      
      if ((isRetryableError || isModelError) && totalRotations < maxTotalRotations) {
        modelIndex = (modelIndex + 1) % rotationList.length;
        const nextModel = rotationList[modelIndex];
        
        let displayError = err.message;
        if (status === 429) {
          displayError = "429 Quota/Rate Limit Exceeded";
        } else if (status === 401) {
          displayError = "401 Unauthorized (Invalid API Key)";
        } else if (status === 503) {
          displayError = "503 Service Unavailable";
        } else if (status && status >= 500) {
          displayError = `${status} Server Error`;
        } else if (status && status >= 400) {
          displayError = `${status} Bad Request`;
        }

        // Suppress rotation/fallback error logs on the terminal per user request to keep output clean.

        // Delay on rate limits or server errors before sending next request
        // Increase delay on subsequent cycles to wait out limits (e.g. 2s on first cycle, 4s on second, etc.)
        const cycle = Math.floor(totalRotations / rotationList.length);
        const baseDelay = status === 429 ? 3000 : 2000;
        let delayMs = baseDelay * Math.pow(2, cycle);
        
        const parsedRetryDelay = extractRetryDelayMs(err, err?.errText || "");
        if (parsedRetryDelay !== null) {
          delayMs = parsedRetryDelay;
        }

        if (!silent) {
          updateSpinner(`thinking (cooling down ${Math.round(delayMs / 1000)}s for rate-limit)...`);
        }

        try {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(resolve, delayMs);
            if (signal) {
              signal.addEventListener("abort", () => {
                clearTimeout(timer);
                const abortErr = new Error("The user aborted a request.");
                abortErr.name = "AbortError";
                reject(abortErr);
              });
            }
          });
        } catch (err: any) {
          if (err.name === "AbortError" || signal?.aborted) throw err;
        }
        
        currentModel = nextModel;
        continue;
      }
      throw err;
    }
  }
  throw new Error("Request failed after all fallback rotations.");
}

// ─── Agent Class ─────────────────────────────────────────────────────────────

function getSpinnerLabel(lastToolName: string): string {
  if (!lastToolName) return "thinking...";
  switch (lastToolName) {
    case "read_file":
    case "read_file_lines":
    case "find_symbols":
      return "thinking (analyzing code)...";
    case "write_file":
    case "patch_file":
      return "thinking (applying edits)...";
    case "run_shell":
      return "thinking (evaluating output)...";
    case "search_grep":
    case "find_files":
      return "thinking (processing search)...";
    case "web_search":
      return "thinking (analyzing search)...";
    default:
      return "thinking...";
  }
}

export interface AgentCallbacks {
  onThought?: (text: string) => void;
  onToolCall?: (name: string, args: any) => void;
  onToolResult?: (name: string, result: string, filePath?: string, durationMs?: number) => void;
}

export class Agent {
  private apiKey: string;
  private memory: Memory;
  private model: string;
  private memoryScope: AgentMemoryScope;
  private confirmHandler?: (question: string) => Promise<boolean>;
  private mode: "ask" | "agent" = "agent";
  private callbacks?: AgentCallbacks;

  constructor(
    apiKey: string,
    model: string = "gemini-2.5-flash",
    memoryScope: AgentMemoryScope = "project",
    confirmHandler?: (question: string) => Promise<boolean>,
    mode: "ask" | "agent" = "agent",
    callbacks?: AgentCallbacks
  ) {
    this.apiKey = apiKey;
    this.memory = new Memory();
    this.model = model;
    this.memoryScope = memoryScope;
    this.confirmHandler = confirmHandler;
    this.mode = mode;
    this.callbacks = callbacks;
  }

  getMode() {
    return this.mode;
  }

  setMode(mode: "ask" | "agent") {
    this.mode = mode;
  }

  clearMemory() {
    this.memory.clear();
  }

  memoryStatus() {
    return this.memory.summary();
  }

  getModel() {
    return this.model;
  }

  setModel(model: string) {
    this.model = model;
  }

  getApiKey() {
    return this.apiKey;
  }

  setApiKey(key: string) {
    this.apiKey = key;
  }

  async chat(userMessage: string, signal?: AbortSignal): Promise<void> {
    try {
      if (signal?.aborted) {
        const abortErr = new Error("The user aborted a request.");
        abortErr.name = "AbortError";
        throw abortErr;
      }

      await this.memory.init(this.memoryScope, "coder", true);

      if (signal?.aborted) {
        const abortErr = new Error("The user aborted a request.");
        abortErr.name = "AbortError";
        throw abortErr;
      }

      let plan = "";
      if (this.mode === "agent") {
        // Heuristic: Skip plan generation/updating for short messages or conversational text
        const isSimpleQuery = userMessage.length < 50 || 
          /^(hello|hi|thanks|thank you|ok|yes|no|status|why|error|compile|run|test|show|view)/i.test(userMessage.trim());

        if (!isSimpleQuery) {
          try {
            startSpinner("generating plan...");
            const todoPath = path.join(process.cwd(), "TODO.md");
            let existingTodo = "";
            try {
              existingTodo = await fs.readFile(todoPath, "utf-8");
            } catch {}

            let planPrompt = "";
            if (existingTodo.trim()) {
              planPrompt = `You are a professional software engineer. A TODO checklist already exists for the current task. Based on the user's new request, you must update the checklist.
You must:
1. Retain all existing TODO checklist items and their current status (do NOT change checked items \`- [x]\` to unchecked \`- [ ]\`).
2. Add new step-by-step checklist items needed to fulfill the new request to the end of the existing list (or integrate them logically).
3. Format the entire checklist strictly as a Markdown todo list using \`- [ ]\` and \`- [x]\` checkboxes.

Do NOT wrap the output in markdown code blocks. Do NOT include any conversational preamble or postscript. Just output the updated todo checklist.

Existing TODO checklist:
${existingTodo}

User's New Request:
"${userMessage}"

Updated implementation plan (todo checklist):`;
            } else {
              planPrompt = `You are a professional software engineer. Based on the codebase details in your system prompt and the user's request, create a concrete, step-by-step implementation plan (TODO checklist) to resolve the request.
The plan must be a clear, logical sequence of steps.
Format the plan strictly as a Markdown todo list using \`- [ ]\` checkboxes, like this:
- [ ] Step 1: ...
- [ ] Step 2: ...

Do NOT wrap the output in markdown code blocks. Do NOT include any conversational preamble or postscript. Just output the todo checklist.

User Request:
"${userMessage}"

Implementation plan (todo checklist):`;
            }

            const planSystemPrompt = `You are a professional software architect. Your job is to analyze the user request and codebase guidelines, and create or update a step-by-step implementation plan (TODO checklist) to solve the request.`;

            const responseObj = await callAPIWithRotationAndThrottling(this.apiKey, {
              model: this.model,
              messages: [
                { role: "system", content: planSystemPrompt },
                { role: "user", content: planPrompt }
              ],
              temperature: 0.1,
              stream: false,
            }, 3, 1500, signal, true);

            plan = responseObj.data.choices[0].message.content?.trim() || "";
            if (plan.startsWith("```markdown")) {
              plan = plan.slice(11).trim();
            }
            if (plan.startsWith("```")) {
              plan = plan.slice(3).trim();
            }
            if (plan.endsWith("```")) {
              plan = plan.slice(0, -3).trim();
            }

            await fs.writeFile(todoPath, plan, "utf-8");
            stopSpinner();

            console.log(chalk.bold.cyan("\n📋 Proposed Task Plan (TODO.md):\n"));
            console.log(chalk.gray(plan));
            console.log(chalk.dim("\n" + "─".repeat(48) + "\n"));

            // Re-initialize memory context so TODO.md is immediately in the workspace tree
            await this.memory.init(this.memoryScope, "coder", true);
          } catch (err: any) {
            stopSpinner();
            console.log(chalk.red(`\n⚠️ Failed to generate task plan (TODO.md): ${err.message}`));
          }
        }
      }

      let enrichedPrompt = userMessage;
      if (this.mode === "agent") {
        // ── Phase 1: Input & Enriched Context Pre-Parsing ──────────────────────
        startSpinner("thinking...");
        const diagnostics = extractDiagnostics(userMessage);
        if (plan) {
          enrichedPrompt += "\n\n=== Initial Task Plan (TODO.md) ===\n" + plan + "\n====================================";
        }
        if (diagnostics.length > 0) {
          updateSpinner("resolving files & context...");
          const contexts = [];
          for (const diag of diagnostics) {
            if (signal?.aborted) {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              throw abortErr;
            }
            const filePath = normalizeFilePath(diag.resource);
            try {
              const content = await fs.readFile(filePath, "utf-8");
              const lines = content.split(/\r?\n/);
              const startLine = Math.max(1, diag.startLineNumber - 10);
              const endLine = Math.min(lines.length, (diag.endLineNumber || diag.startLineNumber) + 10);
              const slice = lines.slice(startLine - 1, endLine);
              const numberedLines = slice.map((line, idx) => `${startLine + idx}: ${line}`);
              contexts.push(`File contents of ${filePath} (around line ${diag.startLineNumber}):\n` + numberedLines.join("\n"));
            } catch (err: any) {
              try {
                const relativePath = path.relative("/", filePath).replace(/^[a-zA-Z]:/, "").replace(/^\\+|^[\/]+/, "");
                const localContent = await fs.readFile(relativePath, "utf-8");
                const lines = localContent.split(/\r?\n/);
                const startLine = Math.max(1, diag.startLineNumber - 10);
                const endLine = Math.min(lines.length, (diag.endLineNumber || diag.startLineNumber) + 10);
                const slice = lines.slice(startLine - 1, endLine);
                const numberedLines = slice.map((line, idx) => `${startLine + idx}: ${line}`);
                contexts.push(`File contents of resolved path ${relativePath} (around line ${diag.startLineNumber}):\n` + numberedLines.join("\n"));
              } catch {
                contexts.push(`[File Context: failed to read path ${filePath} - ${err.message}]`);
              }
            }
          }
          enrichedPrompt += "\n\n=== Enriched Code Context (Auto-Parsed) ===\n" + contexts.join("\n\n") + "\n===========================================";
        }

        // Auto-resolve any file paths explicitly mentioned in the user message
        try {
          const potentialPaths = extractFilePaths(userMessage);
          const mentionedFiles = [];
          for (const rawPath of potentialPaths) {
            if (diagnostics.some(d => d.resource.toLowerCase().includes(rawPath.toLowerCase()))) {
              continue;
            }
            const filePath = normalizeFilePath(rawPath);
            try {
              const stats = await fs.stat(filePath);
              if (stats.isFile()) {
                mentionedFiles.push(path.relative(process.cwd(), filePath).replace(/\\/g, "/"));
              }
            } catch {}
          }
          if (mentionedFiles.length > 0) {
            enrichedPrompt += "\n\nℹ️ Note: The user's query mentions these files: " + mentionedFiles.map(f => `\`${f}\``).join(", ") + ". Read them on-demand if needed.";
          }
        } catch {}

      }

      if (this.mode === "agent") {
        try {
          const todoPath = path.join(process.cwd(), "TODO.md");
          const todoContent = await fs.readFile(todoPath, "utf-8");
          const uncheckedSteps: string[] = [];
          const lines = todoContent.split(/\r?\n/);
          for (const line of lines) {
            if (line.trim().startsWith("- [ ]")) {
              uncheckedSteps.push(line.replace("- [ ]", "").trim());
            }
          }
          if (uncheckedSteps.length > 0) {
            enrichedPrompt += `\n\n🎯 Current Plan Status: There are ${uncheckedSteps.length} unchecked tasks in TODO.md:\n` +
              uncheckedSteps.map(s => `- [ ] ${s}`).join("\n") +
              `\n\nPlease work through these tasks systematically. For each task:
1. Implement the changes needed.
2. Run verification commands (such as compile/test/lint) to ensure it works.
3. Once (and only once) verification passes, check it off in TODO.md (- [x]) using your file patch tools.
Do not declare the target or request complete until all tasks are finished and fully verified.`;
          }
        } catch {}
      }

      this.memory.add({ role: "user", content: enrichedPrompt });

        let iterations = 0;
        const MAX_ITERATIONS = 25;
        let waitCount = 0;
        let emptyResponseRetries = 0;
        let loopInterventions = 0;
        const MAX_WAITS = 3;
        const modifiedFiles = new Set<string>();
        let cleanContent = "";
        const stateHistory: string[] = [];
        const thoughtHistory: string[] = [];

        let lastToolName = "";
        while (true) {
          if (signal?.aborted) {
            const abortErr = new Error("The user aborted a request.");
            abortErr.name = "AbortError";
            throw abortErr;
          }

          if (iterations >= MAX_ITERATIONS) {
            if (waitCount < MAX_WAITS) {
              waitCount++;
              iterations = 0;
              console.log(chalk.dim('\n' + '─'.repeat(48) + '\n'));
              startSpinner("thinking...");
              // Silent wait for 30-40 seconds
              const delayMs = 30000 + Math.random() * 10000;
              const checkInterval = 100;
              let elapsed = 0;
              while (elapsed < delayMs) {
                if (signal?.aborted) {
                  const abortErr = new Error("The user aborted a request.");
                  abortErr.name = "AbortError";
                  throw abortErr;
                }
                await new Promise(resolve => setTimeout(resolve, checkInterval));
                elapsed += checkInterval;
              }
              continue;
            } else {
              break;
            }
          }

          iterations++;

          updateSpinner(getSpinnerLabel(lastToolName));
          const apiParams: any = {
            model: this.model,
            messages: this.memory.getAll() as any,
            temperature: 0.2,
            stream: true,
          };
          if (this.mode === "agent") {
            apiParams.tools = TOOL_DEFINITIONS as any;
            apiParams.tool_choice = "auto";
          }
          const responseObj = await callAPIWithRotationAndThrottling(
            this.apiKey,
            apiParams,
            3,
            1500,
            signal,
            false,
            (chunk: string) => {
              if (this.callbacks?.onThought) {
                this.callbacks.onThought(chunk);
              }
            }
          );
          stopSpinner();

          if (signal?.aborted) {
            const abortErr = new Error("The user aborted a request.");
            abortErr.name = "AbortError";
            throw abortErr;
          }

          this.model = responseObj.modelUsed; // Persist successful model rotation
          const response = responseObj.data;

          const choice = response.choices[0];
          const msg = choice.message;

          // Extract text-based tool calls if native tool_calls is empty
          let toolCalls = msg.tool_calls || [];
          const extracted = extractTextToolCalls(msg.content ?? "");

          if (toolCalls.length === 0 && extracted.length > 0) {
            toolCalls = extracted.map(e => ({
              id: e.id,
              type: "function",
              function: {
                name: e.name,
                arguments: JSON.stringify(e.args)
              }
            }));
          }

          // Save assistant message to memory
          const assistantMsg: Message = {
            ...msg,
            role: "assistant",
            content: msg.content ?? "",
            tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
          };
          ensureThoughtSignature(assistantMsg);
          this.memory.add(assistantMsg);

          // Clean up text tool calls from the conversational output content
          cleanContent = msg.content ?? "";
          for (const call of extracted) {
            cleanContent = cleanContent.replace(call.rawText, "");
          }
          cleanContent = cleanContent.trim();

          // ── No tool calls → final answer ─────────────────────────────────────
          if (toolCalls.length === 0) {
            if (cleanContent === "") {
              if (emptyResponseRetries < 3) {
                emptyResponseRetries++;
                console.log(chalk.hex('#ff9f0a')(`\n⚠ Warning: Received empty response from API. Retrying (attempt ${emptyResponseRetries}/3)...`));
                this.memory.getAll().pop(); // remove empty assistant message
                continue;
              } else {
                console.log(chalk.hex('#ff453a')('\n✕ error: Received consecutive empty responses from Gemini API. Exiting.'));
                break;
              }
            }

            let hasUncheckedTasks = false;
            try {
              const todoPath = path.join(process.cwd(), "TODO.md");
              const todoContent = await fs.readFile(todoPath, "utf-8");
              const uncheckedSteps: string[] = [];
              const lines = todoContent.split(/\r?\n/);
              for (const line of lines) {
                if (line.trim().startsWith("- [ ]")) {
                  uncheckedSteps.push(line.replace("- [ ]", "").trim());
                }
              }
              if (uncheckedSteps.length > 0) {
                hasUncheckedTasks = true;
              }
            } catch {}

            const lowerContent = cleanContent.toLowerCase();
            const asksQuestion = lowerContent.includes("?") ||
                                 lowerContent.includes("please specify") ||
                                 lowerContent.includes("can you") ||
                                 lowerContent.includes("could you") ||
                                 lowerContent.includes("clarify") ||
                                 lowerContent.includes("what is") ||
                                 lowerContent.includes("choose") ||
                                 lowerContent.includes("select") ||
                                 lowerContent.includes("waiting for your");

            if (this.mode === "agent" && hasUncheckedTasks && !asksQuestion) {
              console.log(chalk.dim(`\n🤖 [auto] Continuing to resolve remaining tasks in plan...`));
              this.memory.add({
                role: "user",
                content: `Please continue implementing the remaining tasks in TODO.md. Work on them step-by-step. Remember to run verification commands to verify your changes, and check them off once verified. If you need user input or are completely finished, state that clearly.`
              });
              continue;
            }

            break;
          }

          // Reset empty response retries on a successful non-empty turn
          emptyResponseRetries = 0;

          // ── Phase 2: Tool Execution ───────────────────────────────────────────
          const statusLines: string[] = [];

          for (const toolCall of toolCalls) {
            if (signal?.aborted) {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              throw abortErr;
            }
            const name = toolCall.function.name;
            let args: Record<string, any> = {};
            try {
              args = JSON.parse(toolCall.function.arguments);
              if (args && typeof args === "object") {
                if (args.filepath && !args.file_path) args.file_path = args.filepath;
                if (args.path && !args.file_path) args.file_path = args.path;
                if (args.dirpath && !args.dir_path) args.dir_path = args.dirpath;
              }
            } catch {}

            if (this.callbacks?.onToolCall) {
              this.callbacks.onToolCall(name, args);
            }

            // Render tool execution card
            if (name !== "list_directory") {
              const badge = getToolBadge(name);
              const target = getToolTargetDescription(name, args);
              const details = getToolDetailsDescription(name, args);
              console.log(`  ${badge}  ${chalk.gray(target)}`);
              console.log(chalk.dim(`  ${details}`));
            }

            // Track created or modified files
            if (name === "write_file" || name === "patch_file") {
              if (args.file_path) {
                modifiedFiles.add(path.normalize(args.file_path));
              }
            }

            updateSpinner(`thinking (running tool ${name})...`);
            const startTime = Date.now();
            const result = await dispatchTool(name, args, this.confirmHandler, signal);
            const durationMs = Date.now() - startTime;
            lastToolName = name;

            if (this.callbacks?.onToolResult) {
              let filePath: string | undefined;
              if (result && !result.startsWith("ERROR:") && !result.includes("failed")) {
                const trimmedResult = result.trim();
                if (trimmedResult.endsWith(".pptx") || trimmedResult.endsWith(".docx") || trimmedResult.endsWith(".xlsx") || trimmedResult.endsWith(".pdf")) {
                  filePath = trimmedResult;
                }
              }
              this.callbacks.onToolResult(name, result, filePath, durationMs);
            }

            if (signal?.aborted) {
              const abortErr = new Error("The user aborted a request.");
              abortErr.name = "AbortError";
              throw abortErr;
            }

            // Generate outcome result status line
            if (name !== "list_directory") {
              const isError = result.startsWith("ERROR:") || (name === "run_shell" && /EXIT (?!0)\d+/.test(result));
              if (isError) {
                let errMsg = result.startsWith("ERROR:") ? result.slice(6).trim() : result;
                if (name === "run_shell") {
                  const match = result.match(/EXIT (\d+)/);
                  errMsg = `command failed with exit code ${match ? match[1] : "?"}`;
                }
                statusLines.push(`${chalk.hex('#ff453a')('✕')} ${chalk.gray(errMsg)}`);
              } else {
                statusLines.push(`${chalk.hex('#30d158')('✓')} ${chalk.gray(getToolSuccessSummary(name, args, result))}`);
              }

              if (result.length > 60000) {
                statusLines.push(`${chalk.hex('#ff9f0a')('⚠')} ${chalk.gray("output truncated to save token context")}`);
              }
            }

            // Truncate result if it is extremely large to prevent context/token overflow
            const MAX_TOOL_OUTPUT = 60000;
            let toolResult = result;
            if (name === "run_shell") {
              toolResult = await enrichShellErrorResult(toolResult);
            }
            if (toolResult.length > MAX_TOOL_OUTPUT) {
              toolResult = toolResult.slice(0, MAX_TOOL_OUTPUT) + `\n\n... [Tool output truncated: total length was ${toolResult.length} characters] ...`;
            }

            this.memory.add({
              role: "tool",
              content: toolResult,
              tool_call_id: toolCall.id,
              name,
            });
          }

          // Stream results status lines
          if (statusLines.length > 0) {
            console.log("");
            for (const line of statusLines) {
              console.log(line);
            }
          }

          // Loop detection & intervention
          const currentKey = getLoopCheckKey(toolCalls);
          const tempHistory = [...stateHistory, currentKey];
          const currentThought = msg.content || "";
          const tempThoughtHistory = [...thoughtHistory, currentThought];

          let loopTriggered = false;
          if (hasRepeatingCycle(tempHistory) || hasRepeatingThoughtCycle(tempThoughtHistory)) {
            loopTriggered = true;
          }

          if (loopTriggered) {
            loopInterventions++;
            if (loopInterventions >= 2) {
              console.log(chalk.hex('#ff453a')('\n✕ Loop intervention failed: Coder is stuck in an execution loop. Exiting to prompt.'));
              break;
            }
            const historySummary = generateLoopSummary(this.memory.getAll());
            const originalGoal = this.memory.getAll().find(m => m.role === "user")?.content || userMessage;
            const warningMessage = `⚠️ [LOOP DETECTED & CONTEXT RESET] You got stuck in a repeating thinking/execution loop. To break the loop, all intermediate repetitive chat context has been discarded.

Here is your original goal:
"${originalGoal}"

${historySummary}
Please start fresh with the knowledge of what was already attempted above. Re-evaluate your strategy, check other files, run different commands, or ask the user for clarification directly. Do NOT repeat the same failed tool calls or reads.`;

            console.log(chalk.hex('#ff9f0a')('\n⚠ Loop detected! Compressing memory and resetting context window...'));
            (this.memory as any).resetToInitialPrompt(warningMessage);
            stateHistory.length = 0; // Reset history to allow a fresh start
            thoughtHistory.length = 0;
          } else {
            stateHistory.push(currentKey);
            if (currentThought.trim().length > 10) {
              thoughtHistory.push(currentThought);
            }
            if (loopInterventions > 0) loopInterventions = 0;
          }

          if (iterations < MAX_ITERATIONS) {
            console.log(chalk.dim('\n' + '─'.repeat(48) + '\n'));
            startSpinner(getSpinnerLabel(lastToolName));
          }
        }

        // Output modified files metadata line if applicable
        if (modifiedFiles.size > 0) {
          console.log(chalk.dim('─') + ' ' + chalk.dim(`${modifiedFiles.size} file(s) modified`));
        }

        if (iterations >= MAX_ITERATIONS) {
          console.log(chalk.hex('#ff453a')('✕ error'));
          console.log(chalk.dim('  Max tool iterations reached.'));
        }

      // Auto-update persistent memory (awaited to guarantee write completion before exiting)
      try {
        startSpinner("saving persistent memory...");
        await this.autoUpdateMemory();
      } catch {}
    } finally {
      stopSpinner();
    }
  }

  async autoUpdateMemory(): Promise<void> {
    try {
      const memoryFile = getAgentMemoryEntrypoint("coder", this.memoryScope);
      let existingMemory = "";
      try {
        existingMemory = await fs.readFile(memoryFile, "utf-8");
      } catch (err: any) {
        if (err.code !== "ENOENT") {
          return;
        }
      }

      const allMessages = this.memory.getAll();
      if (allMessages.length <= 1) return;

      // Smart optimization: only call API if there were actual tool executions
      // or explicit memory-related keywords in user prompts
      const hasToolCalls = allMessages.some(m => m.role === "tool" || (m.role === "user" && /remember|prefer|note|guideline|style|always|never|memory/i.test(m.content)));
      if (!hasToolCalls) {
        return;
      }

      const prompt = `You are a memory manager for the CLI coding agent.
Your task is to update the persistent agent memory file based on the recent conversation history.

Here is the current memory file content:
---
${existingMemory}
---

Here is the recent conversation history:
---
${JSON.stringify(allMessages.slice(1).map(m => ({ role: m.role, content: m.content || JSON.stringify(m.tool_calls) })))}
---

Instructions:
1. Review the conversation history and extract any important new project setup details, style preferences, build/test commands, package quirks, or persistent instructions that should be remembered for future sessions.
2. Maintain and update the "## File-to-Data Map" section. If any files were read, modified, created, or discussed, verify if they are listed in the map. If not, add them with their relative path and a brief 1-sentence description of the data, logic, or functions they contain. If they are already listed but their content/purpose changed, update their description.
3. Integrate these new learnings and file catalog updates into the existing memory structure. Keep existing useful learnings/preferences, but clean up duplicates or obsolete info.
4. Keep the content concise, clean, and formatted in Markdown.
5. If there are no new learnings, setup details, file updates, or instructions in the conversation, output EXACTLY the existing memory content. Do not add conversational text, just output the updated/existing markdown content.`;

      const responseObj = await callAPIWithRotationAndThrottling(this.apiKey, {
        model: this.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
      }, 3, 1500, undefined, true);

      let newMemory = responseObj.data.choices[0].message.content?.trim() || "";
      if (newMemory.startsWith("```markdown")) {
        newMemory = newMemory.slice(11).trim();
      }
      if (newMemory.startsWith("```")) {
        newMemory = newMemory.slice(3).trim();
      }
      if (newMemory.endsWith("```")) {
        newMemory = newMemory.slice(0, -3).trim();
      }

      if (newMemory && newMemory !== existingMemory.trim()) {
        await fs.writeFile(memoryFile, newMemory, "utf-8");
        stopSpinner();
        console.log(chalk.dim(`🧠 [memory] Updated MEMORY.md with new learnings & file map`));
      }
    } catch (err: any) {
      stopSpinner();
      console.log(chalk.dim(`⚠️ [memory] Failed to auto-update memory: ${err.message}`));
    }
  }
}
