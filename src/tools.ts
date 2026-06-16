import { exec } from "child_process";
import { promisify } from "util";
import * as fs from "fs/promises";
import * as path from "path";
import { createRequire } from "module";
import * as readline from "readline";
import { fileURLToPath } from "url";

const execAsync = promisify(exec);

// Helper to fetch with a network timeout
async function fetchWithTimeout(url: string, options: any = {}, timeoutMs = 10000): Promise<Response> {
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
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw error;
  }
}

// Helper to fetch with a network timeout
async function fetchWithTimeout(url: string, options: any = {}, timeoutMs = 10000): Promise<Response> {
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
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw error;
  }
}

// Helper to normalize file paths, especially handling leading slashes on Windows drive letters (e.g. /c:/... -> c:/...)
function normalizeFilePath(p: string): string {
  let normalized = p;
  if (process.platform === "win32" && /^\/[a-zA-Z]:/.test(normalized)) {
    normalized = normalized.slice(1);
  }
  return path.normalize(normalized);
}

function isPathSafe(filePath: string): boolean {
  try {
    const resolvedPath = path.resolve(normalizeFilePath(filePath));
    const cwd = path.resolve(process.cwd());
    const relative = path.relative(cwd, resolvedPath);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  } catch {
    return false;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const agentInstallDir = path.resolve(__dirname, "..");

function isProtectedPath(filePath: string): boolean {
  const normalized = path.resolve(normalizeFilePath(filePath));
  
  // Check if target file path resolves to a location inside the running agent's codebase directory
  const isInsideAgentDir = !path.relative(agentInstallDir, normalized).startsWith("..");
  
  // Check if current running directory is different from the agent's codebase directory
  const isRunningElsewhere = path.resolve(process.cwd()) !== agentInstallDir;

  return isInsideAgentDir && isRunningElsewhere;
}

async function askConfirmation(question: string): Promise<boolean> {
  const rlConfirm = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rlConfirm.question(question, (answer) => {
      rlConfirm.close();
      resolve(answer.trim().toLowerCase().startsWith("y"));
    });
  });
}

// ─── Tool Definitions (sent to Gemini) ───────────────────────────────────────

export const TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the contents of a file from disk",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Absolute or relative path to the file" },
        },
        required: ["file_path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description: "Write or overwrite a file on disk",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Path to write to" },
          content: { type: "string", description: "Content to write" },
        },
        required: ["file_path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_directory",
      description: "List files and folders in a directory",
      parameters: {
        type: "object",
        properties: {
          dir_path: { type: "string", description: "Directory path (default: current dir)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_shell",
      description: "Execute a shell command and return stdout/stderr. Use for running code, installing packages, git, etc.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Shell command to run" },
          cwd: { type: "string", description: "Working directory (optional). Must be a valid, existing directory. Do not use placeholders like 'current directory'." },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "Search the web using DuckDuckGo instant answers API. Good for docs, errors, packages.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_files",
      description: "Recursively search for files in the project directory matching a search term or pattern. Excludes standard build/git/dependency directories.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query or pattern to match filenames (e.g. 'index' or 'agent.ts')" },
          dir_path: { type: "string", description: "Directory to start searching from (default: current dir)" }
        },
        required: ["query"]
      }
    },
  },
  {
    type: "function",
    function: {
      name: "read_file_lines",
      description: "Read a specific range of lines from a file on disk. Use this instead of read_file for large files to save token context.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Absolute or relative path to the file" },
          start_line: { type: "number", description: "First line to read (1-indexed, inclusive)" },
          end_line: { type: "number", description: "Last line to read (1-indexed, inclusive)" }
        },
        required: ["file_path", "start_line", "end_line"]
      }
    },
  },
  {
    type: "function",
    function: {
      name: "search_grep",
      description: "Search for a string pattern or regex across all project files recursively. Excludes dependencies and build directories.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query string or regex pattern to search for" },
          is_regex: { type: "boolean", description: "Whether to treat query as a regular expression (default: false)" }
        },
        required: ["query"]
      }
    },
  },
  {
    type: "function",
    function: {
      name: "patch_file",
      description: "Replace a specific contiguous block of text in a file with new code. This is much faster and safer than write_file for editing existing files.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Path to the file to modify" },
          target_code: { type: "string", description: "The exact block of code to find and replace. Must match exactly (including spacing)." },
          replacement_code: { type: "string", description: "The replacement block of code" }
        },
        required: ["file_path", "target_code", "replacement_code"]
      }
    },
  },
  {
    type: "function",
    function: {
      name: "find_symbols",
      description: "Extract an outline of classes, functions, methods, interfaces, types, or imports in a file to understand its structure without reading the whole file.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Absolute or relative path to the file" }
        },
        required: ["file_path"]
      }
    }
  }
] as const;

// ─── Tool Implementations ────────────────────────────────────────────────────

async function getRelativeImportHints(filePath: string, content: string): Promise<string> {
  const dir = path.dirname(filePath);
  const imports = new Set<string>();
  
  // Regexes for relative paths starting with . or ..
  const jsTsRegex = /(?:import|from|require)\s*\(\s*['"](\.\.?[/\\].*?)['"]\s*\)/g;
  const jsTsStaticRegex = /(?:import|export)\s+[\s\S]*?\s+from\s+['"](\.\.?[/\\].*?)['"]/g;
  
  let match;
  while ((match = jsTsRegex.exec(content)) !== null) {
    imports.add(match[1]);
  }
  jsTsStaticRegex.lastIndex = 0;
  while ((match = jsTsStaticRegex.exec(content)) !== null) {
    imports.add(match[1]);
  }

  const resolvedPaths: string[] = [];
  // Try to resolve these import paths to actual workspace files
  for (const imp of imports) {
    const exts = ["", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.js"];
    for (const ext of exts) {
      const targetPath = path.join(dir, imp + ext);
      if (!isPathSafe(targetPath)) continue;
      try {
        const stats = await fs.stat(targetPath);
        if (stats.isFile()) {
          const relPath = path.relative(process.cwd(), targetPath).replace(/\\/g, "/");
          resolvedPaths.push(relPath);
          break;
        }
      } catch {}
    }
  }

  if (resolvedPaths.length === 0) return "";
  return `\n[Context Hint: This file references relative files: ${resolvedPaths.map(p => `\`${p}\``).join(", ")}. You can read them if you need more context.]\n`;
}

export async function read_file({ file_path }: { file_path: string }): Promise<string> {
  try {
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);
    const content = await fs.readFile(targetPath, "utf-8");
    
    // Generate relative import hints
    const hints = await getRelativeImportHints(targetPath, content);
    
    return hints + content;
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function write_file({ file_path, content }: { file_path: string; content: string }): Promise<string> {
  try {
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    if (isProtectedPath(file_path)) {
      return `ERROR: Modification of agent system files is strictly forbidden for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, content, "utf-8");
    return `✓ Written ${content.length} chars to ${targetPath}`;
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function list_directory({ dir_path = "." }: { dir_path?: string }): Promise<string> {
  try {
    if (!isPathSafe(dir_path)) {
      return `ERROR: Access to directory outside the project workspace is denied for security reasons.`;
    }
    const targetPath = normalizeFilePath(dir_path);
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    const lines = entries.map((e) => `${e.isDirectory() ? "📁" : "📄"} ${e.name}`);
    return lines.join("\n") || "(empty)";
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function run_shell(
  { command, cwd }: { command: string; cwd?: string },
  confirmHandler?: (question: string) => Promise<boolean>,
  signal?: AbortSignal
): Promise<string> {
  try {
    let targetCwd = process.cwd();
    if (cwd) {
      if (!isPathSafe(cwd)) {
        return `ERROR: Access to directory outside the project workspace is denied for security reasons.`;
      }
      const targetCwdPath = normalizeFilePath(cwd);
      try {
        const stats = await fs.stat(targetCwdPath);
        if (!stats.isDirectory()) {
          return `ERROR: The specified working directory (cwd) "${cwd}" is a file, not a directory.`;
        }
        targetCwd = path.resolve(targetCwdPath);
      } catch (err: any) {
        return `ERROR: The specified working directory (cwd) "${cwd}" does not exist. Please specify a valid, existing directory path or omit 'cwd'.`;
      }
    }

    const chalk = (await import("chalk")).default;
    console.log(`\n${chalk.hex('#ff9f0a')('⚠ WARNING:')} The agent wants to run the following command:`);
    console.log(`  ${chalk.cyan(command)}`);
    if (cwd) {
      console.log(`  in directory: ${chalk.gray(cwd)}`);
    }

    let allowed = false;
    if (confirmHandler) {
      allowed = await confirmHandler(`  Allow execution? (y/N): `);
    } else {
      const rlConfirm = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      allowed = await new Promise<boolean>((resolve) => {
        rlConfirm.question(`  Allow execution? (y/N): `, (answer) => {
          rlConfirm.close();
          resolve(answer.trim().toLowerCase().startsWith("y"));
        });
      });
    }

    if (!allowed) {
      return "ERROR: Command execution denied by user.";
    }

    const { stdout, stderr } = await execAsync(command, {
      cwd: targetCwd,
      timeout: 30_000,
      signal,
    });
    const out = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n--- stderr ---\n");
    return out || "(no output)";
  } catch (e: any) {
    if (e.name === "AbortError" || signal?.aborted) {
      throw e;
    }
    const output = [e.stdout?.trim(), e.stderr?.trim()].filter(Boolean).join("\n--- stderr ---\n") || e.message;
    
    // Scan output for common error patterns (e.g. file path + line number + message)
    const errorHighlights: string[] = [];
    const tsMatch = output.match(/([a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+)\((\d+),(\d+)\):/g);
    const pyMatch = output.match(/File "([a-zA-Z0-9_./-]+)", line (\d+)/g);
    const jsMatch = output.match(/at\s+.*?\s+\(?([a-zA-Z0-9_./-]+):(\d+):(\d+)\)?/g);

    if (tsMatch) {
      errorHighlights.push(...tsMatch.slice(0, 5).map((m: string) => `* TypeScript Error found at: ${m}`));
    }
    if (pyMatch) {
      errorHighlights.push(...pyMatch.slice(0, 5).map((m: string) => `* Python Traceback Line found at: ${m}`));
    }
    if (jsMatch) {
      errorHighlights.push(...jsMatch.slice(0, 5).map((m: string) => `* Stack Trace Line found at: ${m}`));
    }

    let highlightPrefix = "";
    if (errorHighlights.length > 0) {
      highlightPrefix = `\n[Diagnostic Summary: The run failed. Coder detected error locations in the logs:\n${errorHighlights.join("\n")}\nPrioritize inspecting and fixing these lines.]\n\n`;
    }

    return highlightPrefix + `EXIT ${e.code ?? "?"}: ${output}`;
  }
}

export async function web_search({ query }: { query: string }, signal?: AbortSignal): Promise<string> {
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetchWithTimeout(url, { signal }, 10000);
    const data = (await res.json()) as any;

    const parts: string[] = [];
    if (data.AbstractText) parts.push(`📖 ${data.AbstractText}`);
    if (data.Answer) parts.push(`⚡ ${data.Answer}`);
    if (data.RelatedTopics?.length) {
      const topics = (data.RelatedTopics as any[])
        .slice(0, 4)
        .filter((t: any) => t.Text)
        .map((t: any) => `• ${t.Text}`);
      if (topics.length) parts.push("Related:\n" + topics.join("\n"));
    }
    return parts.length ? parts.join("\n\n") : `No instant answer found for: "${query}". Try rephrasing.`;
  } catch (e: any) {
    if (e.name === "AbortError" || signal?.aborted) {
      throw e;
    }
    return `Search error: ${e.message}`;
  }
}

async function walkDir(dir: string, fileList: string[] = [], startTime = Date.now()): Promise<string[]> {
  try {
    if (Date.now() - startTime > 3000) {
      throw new Error("Directory traversal timed out (limit: 3 seconds)");
    }
    if (fileList.length > 2000) {
      throw new Error("Directory traversal limit exceeded (max: 2000 files)");
    }
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (["node_modules", ".git", "dist", "build", "__pycache__", ".next", "out", ".coder", ".gemini-agent", ".groq-agent"].includes(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        await walkDir(fullPath, fileList, startTime);
      } else {
        fileList.push(fullPath);
      }
    }
  } catch (e: any) {
    if (e.message.includes("timed out") || e.message.includes("limit exceeded")) {
      throw e;
    }
  }
  return fileList;
}

export async function find_files({ query, dir_path = "." }: { query: string; dir_path?: string }): Promise<string> {
  try {
    const targetPath = normalizeFilePath(dir_path);
    if (!isPathSafe(targetPath)) {
      return `ERROR: Access to directory outside the project workspace is denied for security reasons.`;
    }
    const allFiles = await walkDir(targetPath);
    const lowercaseQuery = query.toLowerCase();
    const matches = allFiles
      .map(f => path.relative(targetPath, f))
      .filter(f => f.toLowerCase().includes(lowercaseQuery));

    if (matches.length === 0) {
      return `No files found matching: "${query}"`;
    }
    return matches.slice(0, 50).join("\n") + (matches.length > 50 ? `\n… (and ${matches.length - 50} more files)` : "");
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function read_file_lines({ file_path, start_line, end_line }: { file_path: string; start_line: number; end_line: number }): Promise<string> {
  try {
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);
    const content = await fs.readFile(targetPath, "utf-8");
    const lines = content.split(/\r?\n/);
    const totalLines = lines.length;
    const start = Math.max(1, start_line);
    const end = Math.min(totalLines, end_line);

    if (start > totalLines || start > end) {
      return `ERROR: Invalid line range ${start_line}-${end_line}. Total lines in file: ${totalLines}.`;
    }

    const slice = lines.slice(start - 1, end);
    const numberedLines = slice.map((line, idx) => `${start + idx}: ${line}`);
    
    // Generate relative import hints
    const hints = await getRelativeImportHints(targetPath, content);
    
    return hints + `[Showing lines ${start}-${end} of ${totalLines} in ${file_path}]\n` + numberedLines.join("\n");
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function search_grep({ query, is_regex = false }: { query: string; is_regex?: boolean }): Promise<string> {
  try {
    const allFiles = await walkDir(".");
    const matches: string[] = [];
    const startTime = Date.now();

    let regex: RegExp;
    if (is_regex) {
      regex = new RegExp(query, "i");
    } else {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      regex = new RegExp(escaped, "i");
    }

    for (const filePath of allFiles) {
      if (Date.now() - startTime > 10000) {
        return matches.slice(0, 50).join("\n") + `\n\nERROR: search_grep timed out after 10 seconds. ${matches.length} matches found.`;
      }
      try {
        const stats = await fs.stat(filePath);
        if (stats.size > 1024 * 1024) continue; // skip files > 1MB
        const content = await fs.readFile(filePath, "utf-8");
        const lines = content.split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          if (regex.test(lines[i])) {
            const relPath = path.relative(".", filePath);
            matches.push(`${relPath}:${i + 1}: ${lines[i].trim()}`);
          }
        }
      } catch {}
    }

    if (matches.length === 0) {
      return `No matches found for query: "${query}"`;
    }

    return matches.slice(0, 50).join("\n") + (matches.length > 50 ? `\n… (and ${matches.length - 50} more occurrences)` : "");
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function patch_file({ file_path, target_code, replacement_code }: { file_path: string; target_code: string; replacement_code: string }): Promise<string> {
  try {
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    if (isProtectedPath(file_path)) {
      return `ERROR: Modification of agent system files is strictly forbidden for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);
    const content = await fs.readFile(targetPath, "utf-8");

    // Normalize all line endings to LF (\n) for comparison and patching
    const normalizedContent = content.replace(/\r\n/g, "\n");
    const normalizedTarget = target_code.replace(/\r\n/g, "\n");
    const normalizedReplacement = replacement_code.replace(/\r\n/g, "\n");

    if (!normalizedContent.includes(normalizedTarget)) {
      return `ERROR: Target code not found in file ${file_path}. Please verify target content.`;
    }

    const occurrences = normalizedContent.split(normalizedTarget).length - 1;
    if (occurrences > 1) {
      return `ERROR: Target code matches ${occurrences} times in file ${file_path}. Please provide more unique context to target the exact edit.`;
    }

    const newNormalizedContent = normalizedContent.replace(normalizedTarget, normalizedReplacement);
    
    // Restore original CRLF line endings if the original file had them
    const hasCrlf = content.includes("\r\n");
    const finalContent = hasCrlf ? newNormalizedContent.replace(/\n/g, "\r\n") : newNormalizedContent;

    await fs.writeFile(targetPath, finalContent, "utf-8");
    return `✓ Patched file ${file_path} successfully.`;
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function find_symbols({ file_path }: { file_path: string }): Promise<string> {
  try {
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);
    const content = await fs.readFile(targetPath, "utf-8");
    const lines = content.split(/\r?\n/);
    
    const ext = path.extname(targetPath).toLowerCase();
    const symbols: string[] = [];

    // Simple robust regex parsers for different file types
    if ([".js", ".jsx", ".ts", ".tsx"].includes(ext)) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        // Skip comment lines
        if (line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) continue;
        
        // Classes
        if (/\bclass\s+([a-zA-Z0-9_$]+)/.test(line)) {
          const match = line.match(/\bclass\s+([a-zA-Z0-9_$]+)/);
          symbols.push(`Line ${i + 1}: class ${match?.[1]}`);
        }
        // Interfaces / Types
        else if (/\b(interface|type)\s+([a-zA-Z0-9_$]+)/.test(line)) {
          const match = line.match(/\b(interface|type)\s+([a-zA-Z0-9_$]+)/);
          symbols.push(`Line ${i + 1}: ${match?.[1]} ${match?.[2]}`);
        }
        // Functions
        else if (/\b(async\s+)?function\s+([a-zA-Z0-9_$]+)/.test(line)) {
          const match = line.match(/\b(async\s+)?function\s+([a-zA-Z0-9_$]+)/);
          symbols.push(`Line ${i + 1}: function ${match?.[2]}`);
        }
        // Arrow functions / assigned functions
        else if (/\b(const|let|var)\s+([a-zA-Z0-9_$]+)\s*=\s*(async\s*)?\([^)]*\)\s*=>/.test(line)) {
          const match = line.match(/\b(const|let|var)\s+([a-zA-Z0-9_$]+)/);
          symbols.push(`Line ${i + 1}: arrow function ${match?.[2]}`);
        }
        // Class methods / object properties that look like methods
        else if (/^\s*(public|private|protected|async|static|\*)*\s*([a-zA-Z0-9_$]+)\s*\([^)]*\)\s*(\{)?\s*$/.test(lines[i])) {
          const match = lines[i].match(/^\s*(public|private|protected|async|static|\*)*\s*([a-zA-Z0-9_$]+)\s*\(/);
          if (match && !["if", "for", "while", "switch", "catch"].includes(match[2])) {
            symbols.push(`Line ${i + 1}: method ${match[2]}`);
          }
        }
      }
    } else if (ext === ".py") {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().startsWith("#")) continue;
        
        // def function/method
        if (/^\s*def\s+([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/^\s*def\s+([a-zA-Z0-9_]+)/);
          const indent = line.match(/^\s*/)?.[0].length || 0;
          const typeStr = indent > 0 ? "method" : "function";
          symbols.push(`Line ${i + 1}: ${typeStr} ${match?.[1]}`);
        }
        // class
        else if (/^\s*class\s+([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/^\s*class\s+([a-zA-Z0-9_]+)/);
          symbols.push(`Line ${i + 1}: class ${match?.[1]}`);
        }
      }
    } else if (ext === ".go") {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith("//") || line.startsWith("/*")) continue;
        
        // func definition
        if (/^func\s+(?:\([^)]+\)\s+)?([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/^func\s+(?:\([^)]+\)\s+)?([a-zA-Z0-9_]+)/);
          symbols.push(`Line ${i + 1}: func ${match?.[1]}`);
        }
        // type struct/interface definition
        else if (/^type\s+([a-zA-Z0-9_]+)\s+(struct|interface)/.test(line)) {
          const match = line.match(/^type\s+([a-zA-Z0-9_]+)\s+(struct|interface)/);
          symbols.push(`Line ${i + 1}: type ${match?.[1]} (${match?.[2]})`);
        }
      }
    } else if (ext === ".rs") {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith("//") || line.startsWith("/*")) continue;
        
        // fn
        if (/^(pub\s+)?(async\s+)?fn\s+([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/fn\s+([a-zA-Z0-9_]+)/);
          symbols.push(`Line ${i + 1}: fn ${match?.[1]}`);
        }
        // struct/enum/trait/mod
        else if (/^(pub\s+)?(struct|enum|trait|mod)\s+([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/(struct|enum|trait|mod)\s+([a-zA-Z0-9_]+)/);
          symbols.push(`Line ${i + 1}: ${match?.[1]} ${match?.[2]}`);
        }
        // impl
        else if (/^impl\b/.test(line)) {
          symbols.push(`Line ${i + 1}: ${line.replace(/\s*\{.*$/, "")}`);
        }
      }
    } else if ([".java", ".cs"].includes(ext)) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) continue;
        
        // class/interface/enum
        if (/\b(class|interface|enum)\s+([a-zA-Z0-9_]+)/.test(line)) {
          const match = line.match(/\b(class|interface|enum)\s+([a-zA-Z0-9_]+)/);
          symbols.push(`Line ${i + 1}: ${match?.[1]} ${match?.[2]}`);
        }
        // methods (heuristic: contains public/private/protected/static/internal and parentheses)
        else if (/\b(public|private|protected|internal|static|\s)+\s+([a-zA-Z0-9_<>]+\s+)?([a-zA-Z0-9_]+)\s*\([^)]*\)/.test(line)) {
          const match = line.match(/([a-zA-Z0-9_]+)\s*\(/);
          if (match && !["if", "for", "while", "switch", "catch"].includes(match[1])) {
            symbols.push(`Line ${i + 1}: method ${match[1]}`);
          }
        }
      }
    } else if (ext === ".css") {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith("/*")) continue;
        // Rulesets/Selectors
        if (/^([.#a-zA-Z0-9_:-][^{,]+)(?:,\s*.*?)*\s*\{/.test(line)) {
          const match = line.match(/^([^{]+)/);
          symbols.push(`Line ${i + 1}: css ruleset ${match?.[1].trim()}`);
        }
      }
    }

    if (symbols.length === 0) {
      return `No key symbols found in ${file_path}. Try reading the file contents directly.`;
    }
    return `[Outline of ${file_path} - Found ${symbols.length} symbols]\n` + symbols.join("\n");
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

// ─── Dispatcher ──────────────────────────────────────────────────────────────

export async function dispatchTool(
  name: string,
  args: Record<string, any>,
  confirmHandler?: (question: string) => Promise<boolean>,
  signal?: AbortSignal
): Promise<string> {
  switch (name) {
    case "read_file":      return read_file(args as any);
    case "write_file":     return write_file(args as any);
    case "list_directory": return list_directory(args as any);
    case "run_shell":      return run_shell(args as any, confirmHandler, signal);
    case "web_search":     return web_search(args as any, signal);
    case "find_files":     return find_files(args as any);
    case "read_file_lines": return read_file_lines(args as any);
    case "search_grep":    return search_grep(args as any);
    case "patch_file":     return patch_file(args as any);
    case "find_symbols":    return find_symbols(args as any);
    default:               return `Unknown tool: ${name}`;
  }
}
