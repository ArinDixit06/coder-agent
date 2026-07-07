import { exec } from "child_process";
import { promisify } from "util";
import * as fs from "fs/promises";
import * as path from "path";
import { createRequire } from "module";
import * as readline from "readline";
import { fileURLToPath } from "url";
import { getProviderApiKey } from "./config.js";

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

// ─── Custom Tools Registry ───────────────────────────────────────────────────

export interface CustomTool {
  type: string;
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, any>;
      required: string[];
    };
  };
}

export const CUSTOM_TOOLS: CustomTool[] = [];
export const CUSTOM_TOOL_HANDLERS = new Map<string, (args: any, signal?: AbortSignal) => Promise<string>>();

export function registerCustomTool(
  definition: CustomTool,
  handler: (args: any, signal?: AbortSignal) => Promise<string>
) {
  const name = definition.function.name;
  CUSTOM_TOOL_HANDLERS.set(name, handler);

  const customIdx = CUSTOM_TOOLS.findIndex(t => t.function.name === name);
  if (customIdx !== -1) {
    CUSTOM_TOOLS[customIdx] = definition;
  } else {
    CUSTOM_TOOLS.push(definition);
  }

  const defIdx = TOOL_DEFINITIONS.findIndex(t => t.function?.name === name);
  if (defIdx !== -1) {
    TOOL_DEFINITIONS[defIdx] = definition;
  } else {
    TOOL_DEFINITIONS.push(definition);
  }
}

// ─── Tool Definitions (sent to Gemini) ───────────────────────────────────────

export const TOOL_DEFINITIONS: any[] = [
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
  },
  {
    type: "function",
    function: {
      name: "generate_presentation",
      description: "Generate a professional PowerPoint presentation (.pptx) file with custom content, slides, layout, and styling.",
      parameters: {
        type: "object",
        properties: {
          file_path: { type: "string", description: "Path where the generated .pptx file should be saved (e.g. presentation.pptx)" },
          title: { type: "string", description: "Overall title of the presentation" },
          theme: { 
            type: "string", 
            description: "Visual theme/style: 'modern_dark', 'corporate_blue', 'minimal_light', 'vibrant_creative'" 
          },
          slides: {
            type: "array",
            description: "List of slides to generate",
            items: {
              type: "object",
              properties: {
                title: { type: "string", description: "Slide title" },
                layout: { 
                  type: "string", 
                  description: "Layout type: 'title_slide', 'bullets_only', 'two_columns', 'text_and_image', 'big_stat'" 
                },
                bullets: {
                  type: "array",
                  description: "Bullet points for the slide content",
                  items: { type: "string" }
                },
                column_two_bullets: {
                  type: "array",
                  description: "Bullet points for the second column (if using two_columns layout)",
                  items: { type: "string" }
                },
                speaker_notes: { type: "string", description: "Speaker notes / script for this slide" },
                accent_text: { type: "string", description: "Highlight text, quote, or key stat/metric to showcase" }
              },
              required: ["title", "layout"]
            }
          }
        },
        required: ["file_path", "title", "slides"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "ui_ux_ultra_pro_max",
      description: "Generate a standalone, single-file interactive mockup or preview page (HTML/CSS/JS) to showcase design concepts. Do NOT use this tool if you need to redesign or edit an existing multi-file codebase or modify multiple component/source files directly; instead, explore the project files and use patch_file or write_file to edit existing component files.",
      parameters: {
        type: "object",
        properties: {
          description: { type: "string", description: "Detailed description of the UI/UX design (e.g. login screen, dashboard, landing page)" },
          output_path: { type: "string", description: "Path where the generated HTML page should be saved (default: ui-preview.html)" },
          open_browser: { type: "boolean", description: "Whether to automatically open the page in the user's web browser (default: true)" }
        },
        required: ["description"]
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
        return matches.slice(0, 50).join("\n") + `\n\nERROR: search_grep timed out after 10 seconds. Token ${matches.length} matches found.`;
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

function escapeHtml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getFallbackHtmlTemplate(description: string): string {
  const escaped = escapeHtml(description);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>UI/UX Ultra Pro Max Preview</title>
  <script src="https://unpkg.com/lucide@latest"></script>
  <style>
    :root {
      --bg-dark: #09090b;
      --card-bg: rgba(22, 22, 29, 0.7);
      --card-border: rgba(255, 255, 255, 0.08);
      --primary: #ff3b30;
      --primary-glow: rgba(255, 59, 48, 0.15);
      --text: #f4f4f5;
      --text-muted: #a1a1aa;
      --font: 'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      background-color: var(--bg-dark);
      color: var(--text);
      font-family: var(--font);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      overflow-x: hidden;
      background-image: 
        radial-gradient(circle at 10% 20%, rgba(255, 59, 48, 0.05) 0%, transparent 40%),
        radial-gradient(circle at 90% 80%, rgba(10, 132, 255, 0.05) 0%, transparent 40%);
    }

    .container {
      width: 90%;
      max-width: 1000px;
      padding: 40px 20px;
      text-align: center;
    }

    .header {
      margin-bottom: 50px;
      animation: fadeInDown 0.8s cubic-bezier(0.16, 1, 0.3, 1);
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: linear-gradient(135deg, rgba(255, 59, 48, 0.1), rgba(10, 132, 255, 0.1));
      border: 1px solid rgba(255, 255, 255, 0.1);
      padding: 6px 16px;
      border-radius: 100px;
      font-size: 13px;
      font-weight: 600;
      color: #ff9f0a;
      margin-bottom: 20px;
      letter-spacing: 0.5px;
      backdrop-filter: blur(10px);
    }

    h1 {
      font-size: clamp(2rem, 5vw, 3.5rem);
      font-weight: 800;
      line-height: 1.1;
      background: linear-gradient(135deg, #ffffff 30%, #a1a1aa 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      margin-bottom: 16px;
    }

    .subtitle {
      color: var(--text-muted);
      font-size: clamp(1rem, 2vw, 1.25rem);
      max-width: 600px;
      margin: 0 auto;
      line-height: 1.6;
    }

    .card {
      background: var(--card-bg);
      border: 1px solid var(--card-border);
      border-radius: 24px;
      padding: 40px;
      backdrop-filter: blur(20px);
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.1);
      text-align: left;
      margin-bottom: 40px;
      animation: fadeInUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.2s both;
    }

    .card-title {
      font-size: 20px;
      font-weight: 700;
      margin-bottom: 24px;
      display: flex;
      align-items: center;
      gap: 10px;
      color: #ffffff;
    }

    .prompt-box {
      background: rgba(0, 0, 0, 0.3);
      border: 1px solid rgba(255, 255, 255, 0.05);
      border-radius: 12px;
      padding: 18px 24px;
      font-family: monospace;
      color: #30d158;
      font-size: 15px;
      line-height: 1.5;
      margin-bottom: 30px;
      word-break: break-word;
    }

    .theme-selector {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 16px;
      margin-bottom: 30px;
    }

    .theme-btn {
      background: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 16px;
      padding: 16px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: all 0.3s ease;
      color: var(--text-muted);
    }

    .theme-btn:hover {
      background: rgba(255, 255, 255, 0.05);
      border-color: rgba(255, 255, 255, 0.2);
      transform: translateY(-2px);
    }

    .theme-btn.active {
      background: var(--primary-glow);
      border-color: var(--primary);
      color: #ffffff;
    }

    .theme-name {
      font-weight: 600;
      font-size: 15px;
    }

    .color-dots {
      display: flex;
      gap: 6px;
    }

    .dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
    }

    .preview-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
    }

    .btn {
      flex: 1;
      min-width: 150px;
      padding: 16px 28px;
      border-radius: 14px;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: all 0.3s ease;
      text-decoration: none;
    }

    .btn-primary {
      background: var(--primary);
      border: none;
      color: #ffffff;
      box-shadow: 0 4px 15px var(--primary-glow);
    }

    .btn-primary:hover {
      opacity: 0.9;
      transform: scale(1.02);
    }

    .btn-secondary {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: var(--text);
    }

    .btn-secondary:hover {
      background: rgba(255, 255, 255, 0.1);
      border-color: rgba(255, 255, 255, 0.2);
    }

    .live-demo {
      background: rgba(0, 0, 0, 0.2);
      border: 1px solid var(--card-border);
      border-radius: 20px;
      padding: 30px;
      margin-top: 30px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }

    .demo-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      background: rgba(255, 255, 255, 0.02);
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.04);
    }

    .demo-info {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .demo-icon {
      width: 40px;
      height: 40px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--primary);
    }

    .demo-title {
      font-weight: 600;
      font-size: 14px;
    }

    .demo-val {
      font-size: 14px;
      color: var(--text-muted);
    }

    @keyframes fadeInDown {
      from { opacity: 0; transform: translateY(-20px); }
      to { opacity: 1; transform: translateY(0); }
    }

    @keyframes fadeInUp {
      from { opacity: 0; transform: translateY(20px); }
      to { opacity: 1; transform: translateY(0); }
    }

    footer {
      color: var(--text-muted);
      font-size: 13px;
      margin-top: 20px;
      animation: fadeInUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.4s both;
    }
  </style>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
</head>
<body>
  <div class="container">
    <div class="header">
      <div class="badge"><i data-lucide="sparkles"></i> UI/UX Ultra Pro Max</div>
      <h1>Interactive Mockup Sandbox</h1>
      <p class="subtitle">A stunning UI design preview constructed from your prompt. Toggle presets and preview premium aesthetics below.</p>
    </div>

    <div class="card">
      <div class="card-title">
        <i data-lucide="terminal"></i>
        <span>Active Prompt Description</span>
      </div>
      <div class="prompt-box">${escaped}</div>

      <div class="card-title">
        <i data-lucide="palette"></i>
        <span>Dynamic Color Theme Presets</span>
      </div>
      <div class="theme-selector">
        <div class="theme-btn active" onclick="setTheme('red', '#ff3b30', 'rgba(255, 59, 48, 0.15)')">
          <span class="theme-name">Sunset Crimson</span>
          <div class="color-dots">
            <span class="dot" style="background-color: #ff3b30"></span>
            <span class="dot" style="background-color: #ff9f0a"></span>
          </div>
        </div>
        <div class="theme-btn" onclick="setTheme('blue', '#0a84ff', 'rgba(10, 132, 255, 0.15)')">
          <span class="theme-name">Electric Cyan</span>
          <div class="color-dots">
            <span class="dot" style="background-color: #0a84ff"></span>
            <span class="dot" style="background-color: #30d158"></span>
          </div>
        </div>
        <div class="theme-btn" onclick="setTheme('purple', '#bf5af2', 'rgba(191, 90, 242, 0.15)')">
          <span class="theme-name">Cyber Lavender</span>
          <div class="color-dots">
            <span class="dot" style="background-color: #bf5af2"></span>
            <span class="dot" style="background-color: #ff375f"></span>
          </div>
        </div>
      </div>

      <div class="card-title">
        <i data-lucide="activity"></i>
        <span>Interactive Components Simulation</span>
      </div>
      <div class="live-demo">
        <div class="demo-item">
          <div class="demo-info">
            <div class="demo-icon"><i data-lucide="gauge"></i></div>
            <span class="demo-title">Active Render System</span>
          </div>
          <span class="demo-val">Ultra Pro Max Core v2.0</span>
        </div>
        <div class="demo-item">
          <div class="demo-info">
            <div class="demo-icon"><i data-lucide="layers"></i></div>
            <span class="demo-title">Glassmorphism Blur Strength</span>
          </div>
          <span class="demo-val">20px (Gaussian)</span>
        </div>
        <div class="demo-item">
          <div class="demo-info">
            <div class="demo-icon"><i data-lucide="zap"></i></div>
            <span class="demo-title">Response Latency</span>
          </div>
          <span class="demo-val">Blazing Fast (Local)</span>
        </div>
      </div>

      <div style="margin-top: 30px;" class="preview-actions">
        <button class="btn btn-primary" onclick="triggerAnimation()"><i data-lucide="refresh-cw"></i> Animate Interface</button>
        <button class="btn btn-secondary" onclick="alert('Ready to customize further! Edit this file directly to add content.')"><i data-lucide="sliders"></i> Customize Layout</button>
      </div>
    </div>

    <footer>Designed via Coder UI/UX Ultra Pro Max engine • Powered by Gemini</footer>
  </div>

  <script>
    lucide.createIcons();

    function setTheme(name, primaryColor, glowColor) {
      document.documentElement.style.setProperty('--primary', primaryColor);
      document.documentElement.style.setProperty('--primary-glow', glowColor);
      
      // Update active class
      document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.classList.remove('active');
      });
      event.currentTarget.classList.add('active');
    }

    function triggerAnimation() {
      const card = document.querySelector('.card');
      card.style.animation = 'none';
      card.offsetHeight; // trigger reflow
      card.style.animation = 'fadeInUp 0.8s cubic-bezier(0.16, 1, 0.3, 1)';
    }
  </script>
</body>
</html>`;
}

export async function generate_presentation(args: {
  file_path: string;
  title: string;
  theme?: "modern_dark" | "corporate_blue" | "minimal_light" | "vibrant_creative";
  slides: Array<{
    title: string;
    layout: "title_slide" | "bullets_only" | "two_columns" | "text_and_image" | "big_stat";
    bullets?: string[];
    column_two_bullets?: string[];
    speaker_notes?: string;
    accent_text?: string;
  }>;
}): Promise<string> {
  try {
    const { file_path, title: presTitle, theme = "modern_dark", slides } = args;
    if (!isPathSafe(file_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    if (isProtectedPath(file_path)) {
      return `ERROR: Modification of agent system files is strictly forbidden for security reasons.`;
    }
    const targetPath = normalizeFilePath(file_path);

    const require = createRequire(import.meta.url);
    const pptxgen = require("pptxgenjs");
    const pres = new (pptxgen as any)();
    pres.defineLayout({ name: "CUSTOM", width: 10, height: 5.625 });
    pres.layout = "CUSTOM";

    pres.title = presTitle;
    pres.author = "Coder Agent";
    pres.company = "Antigravity";

    let colors = {
      bg: "121214",
      title: "FFFFFF",
      text: "A1A1AA",
      accent: "0A84FF",
      accentBg: "1A1A24",
      fontFace: "Helvetica"
    };

    if (theme === "corporate_blue") {
      colors = {
        bg: "F4F5F6",
        title: "0A2540",
        text: "425466",
        accent: "635BFF",
        accentBg: "EAE9FE",
        fontFace: "Segoe UI"
      };
    } else if (theme === "minimal_light") {
      colors = {
        bg: "FFFFFF",
        title: "1C1C1E",
        text: "2C2C2E",
        accent: "FF453A",
        accentBg: "F2F2F7",
        fontFace: "Calibri"
      };
    } else if (theme === "vibrant_creative") {
      colors = {
        bg: "2D0066",
        title: "FFFFFF",
        text: "F5EFFF",
        accent: "00F5FF",
        accentBg: "460B8A",
        fontFace: "Arial"
      };
    }

    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      const slide = pres.addSlide();
      slide.background = { color: colors.bg };

      if (s.speaker_notes) {
        slide.addNotes(s.speaker_notes);
      }

      slide.addText(`${i + 1} / ${slides.length}`, {
        x: 9.0,
        y: 5.1,
        w: 0.8,
        h: 0.3,
        fontSize: 10,
        color: colors.text,
        align: "right",
        fontFace: colors.fontFace
      });

      slide.addText(presTitle, {
        x: 0.8,
        y: 5.1,
        w: 6.0,
        h: 0.3,
        fontSize: 10,
        color: colors.text,
        align: "left",
        fontFace: colors.fontFace
      });

      if (s.layout === "title_slide") {
        slide.addShape(pres.ShapeType.rect, {
          x: 0,
          y: 0,
          w: 0.3,
          h: 5.625,
          fill: { color: colors.accent }
        });

        slide.addText(s.title, {
          x: 1.0,
          y: 1.8,
          w: 8.0,
          h: 1.2,
          fontSize: 40,
          bold: true,
          color: colors.title,
          fontFace: colors.fontFace,
          align: "left"
        });

        if (s.accent_text) {
          slide.addText(s.accent_text, {
            x: 1.0,
            y: 3.1,
            w: 8.0,
            h: 0.8,
            fontSize: 20,
            color: colors.accent,
            fontFace: colors.fontFace,
            align: "left"
          });
        }

        if (s.bullets && s.bullets.length > 0) {
          const bulletList = s.bullets.map(b => ({
            text: b,
            options: { fontSize: 14, color: colors.text, fontFace: colors.fontFace }
          }));
          slide.addText(bulletList, {
            x: 1.0,
            y: 3.9,
            w: 8.0,
            h: 1.0,
            lineSpacing: 20
          });
        }
      } 
      else if (s.layout === "bullets_only") {
        slide.addText(s.title, {
          x: 0.8,
          y: 0.5,
          w: 8.4,
          h: 0.8,
          fontSize: 28,
          bold: true,
          color: colors.title,
          fontFace: colors.fontFace
        });

        slide.addShape(pres.ShapeType.rect, {
          x: 0.8,
          y: 1.25,
          w: 1.5,
          h: 0.04,
          fill: { color: colors.accent }
        });

        if (s.bullets && s.bullets.length > 0) {
          const bulletItems = s.bullets.map(b => ({
            text: b,
            options: { bullet: true, color: colors.text, fontSize: 16, fontFace: colors.fontFace }
          }));
          slide.addText(bulletItems, {
            x: 0.8,
            y: 1.6,
            w: 8.4,
            h: 3.2,
            lineSpacing: 26
          });
        }
      }
      else if (s.layout === "two_columns") {
        slide.addText(s.title, {
          x: 0.8,
          y: 0.5,
          w: 8.4,
          h: 0.8,
          fontSize: 28,
          bold: true,
          color: colors.title,
          fontFace: colors.fontFace
        });

        if (s.bullets && s.bullets.length > 0) {
          const bulletItems1 = s.bullets.map(b => ({
            text: b,
            options: { bullet: true, color: colors.text, fontSize: 15, fontFace: colors.fontFace }
          }));
          slide.addText(bulletItems1, {
            x: 0.8,
            y: 1.5,
            w: 4.0,
            h: 3.3,
            lineSpacing: 24
          });
        }

        const col2Bullets = s.column_two_bullets || [];
        if (col2Bullets.length > 0) {
          const bulletItems2 = col2Bullets.map(b => ({
            text: b,
            options: { bullet: true, color: colors.text, fontSize: 15, fontFace: colors.fontFace }
          }));
          slide.addText(bulletItems2, {
            x: 5.2,
            y: 1.5,
            w: 4.0,
            h: 3.3,
            lineSpacing: 24
          });
        } else if (s.accent_text) {
          slide.addShape(pres.ShapeType.roundRect, {
            x: 5.2,
            y: 1.5,
            w: 4.0,
            h: 3.0,
            fill: { color: colors.accentBg },
            line: { size: 1, color: colors.accent }
          });

          slide.addText(s.accent_text, {
            x: 5.4,
            y: 1.7,
            w: 3.6,
            h: 2.6,
            fontSize: 16,
            color: colors.title,
            bold: true,
            fontFace: colors.fontFace,
            align: "center",
            valign: "middle"
          });
        }
      }
      else if (s.layout === "text_and_image") {
        slide.addText(s.title, {
          x: 0.8,
          y: 0.5,
          w: 8.4,
          h: 0.8,
          fontSize: 28,
          bold: true,
          color: colors.title,
          fontFace: colors.fontFace
        });

        if (s.bullets && s.bullets.length > 0) {
          const bulletItems = s.bullets.map(b => ({
            text: b,
            options: { bullet: true, color: colors.text, fontSize: 16, fontFace: colors.fontFace }
          }));
          slide.addText(bulletItems, {
            x: 0.8,
            y: 1.5,
            w: 4.8,
            h: 3.3,
            lineSpacing: 24
          });
        }

        slide.addShape(pres.ShapeType.roundRect, {
          x: 6.0,
          y: 1.5,
          w: 3.2,
          h: 3.0,
          fill: { color: colors.accentBg },
          line: { size: 1, color: colors.accent }
        });

        slide.addText(s.accent_text || "KEY TAKEAWAY", {
          x: 6.1,
          y: 1.6,
          w: 3.0,
          h: 2.8,
          fontSize: 18,
          color: colors.title,
          bold: true,
          fontFace: colors.fontFace,
          align: "center",
          valign: "middle"
        });
      }
      else if (s.layout === "big_stat") {
        slide.addText(s.title, {
          x: 0.8,
          y: 0.5,
          w: 8.4,
          h: 0.6,
          fontSize: 22,
          color: colors.text,
          fontFace: colors.fontFace
        });

        slide.addText(s.accent_text || "100%", {
          x: 0.8,
          y: 1.2,
          w: 8.4,
          h: 2.0,
          fontSize: 72,
          bold: true,
          color: colors.accent,
          fontFace: colors.fontFace,
          align: "center"
        });

        if (s.bullets && s.bullets.length > 0) {
          const bulletItems = s.bullets.map(b => ({
            text: b,
            options: { color: colors.title, fontSize: 18, fontFace: colors.fontFace, align: "center" }
          }));
          slide.addText(bulletItems, {
            x: 0.8,
            y: 3.4,
            w: 8.4,
            h: 1.4,
            lineSpacing: 20
          });
        }
      }
    }

    await pres.writeFile({ fileName: targetPath });
    return `✓ PowerPoint presentation successfully generated and saved to ${targetPath}`;
  } catch (e: any) {
    return `ERROR: ${e.message}`;
  }
}

export async function ui_ux_ultra_pro_max({
  description,
  output_path = "ui-preview.html",
  open_browser = true
}: {
  description: string;
  output_path?: string;
  open_browser?: boolean;
}): Promise<string> {
  try {
    if (!isPathSafe(output_path)) {
      return `ERROR: Access to files outside the project workspace is denied for security reasons.`;
    }
    if (isProtectedPath(output_path)) {
      return `ERROR: Modification of agent system files is strictly forbidden for security reasons.`;
    }
    const targetPath = normalizeFilePath(output_path);

    // Load/Download UI/UX Pro Max skill rules from the web repository
    const skillPath = path.join(process.cwd(), ".coder", "skills", "ui-ux-pro-max", "SKILL.md");
    let uiUxProMaxRules = "";
    let downloadSuccess = false;

    try {
      try {
        uiUxProMaxRules = await fs.readFile(skillPath, "utf-8");
      } catch {
        const skillUrl = "https://raw.githubusercontent.com/nextlevelbuilder/ui-ux-pro-max-skill/main/.claude/skills/ui-ux-pro-max/SKILL.md";
        const response = await fetchWithTimeout(skillUrl, {}, 10000);
        if (response.ok) {
          uiUxProMaxRules = await response.text();
          await fs.mkdir(path.dirname(skillPath), { recursive: true });
          await fs.writeFile(skillPath, uiUxProMaxRules, "utf-8");
          downloadSuccess = true;
        }
      }
    } catch (err: any) {
      console.warn(`[ui_ux_ultra_pro_max] Failed to load/download UI/UX Pro Max skill rules: ${err.message}`);
    }

    // Read existing file if it exists to allow redesign/iteration
    let existingHtml = "";
    let isRedesign = false;
    try {
      existingHtml = await fs.readFile(targetPath, "utf-8");
      if (existingHtml.trim().length > 0) {
        isRedesign = true;
      }
    } catch {
      // File doesn't exist, which is fine
    }

    // Resolve all available API keys
    const availableProviders: { provider: string; key: string; endpoint: string; model: string }[] = [];
    
    const geminiKey = await getProviderApiKey("gemini");
    if (geminiKey) {
      availableProviders.push({
        provider: "gemini",
        key: geminiKey,
        endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        model: "gemini-2.5-flash"
      });
    }

    const groqKey = await getProviderApiKey("groq");
    if (groqKey) {
      availableProviders.push({
        provider: "groq",
        key: groqKey,
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        model: "llama-3.3-70b-specdec"
      });
    }

    const openrouterKey = await getProviderApiKey("openrouter");
    if (openrouterKey) {
      availableProviders.push({
        provider: "openrouter",
        key: openrouterKey,
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        model: "qwen/qwen-2.5-coder-32b-instruct"
      });
    }

    const githubKey = await getProviderApiKey("github");
    if (githubKey) {
      availableProviders.push({
        provider: "github",
        key: githubKey,
        endpoint: "https://models.inference.ai.azure.com/chat/completions",
        model: "gpt-4o"
      });
    }

    const nvidiaKey = await getProviderApiKey("nvidia");
    if (nvidiaKey) {
      availableProviders.push({
        provider: "nvidia",
        key: nvidiaKey,
        endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
        model: "qwen-2.5-coder-32b-instruct"
      });
    }

    const mistralKey = await getProviderApiKey("mistral");
    if (mistralKey) {
      availableProviders.push({
        provider: "mistral",
        key: mistralKey,
        endpoint: "https://api.mistral.ai/v1/chat/completions",
        model: "codestral"
      });
    }

    let htmlContent = "";

    if (availableProviders.length > 0) {
      const designRulesPrompt = uiUxProMaxRules 
        ? `Follow these UI/UX Pro Max guidelines:\n${uiUxProMaxRules}`
        : `Design Guidelines to follow:
1. Visual Polish: Use rich, modern aesthetics (such as glassmorphism, dark/light modes, premium color palettes like HSL tailored variables, vibrant accents, subtle shadows, and soft gradients).
2. Typography: Import and use premium Google Fonts (e.g., Inter, Outfit, Plus Jakarta Sans, Syne, or Cabinet Grotesk). Avoid browser defaults.
3. Micro-interactions: Include rich hover effects, smooth CSS transitions, interactive components (such as working tabs, accordions, modals, cards, sliders, or a dark/light mode toggle).
4. Content completeness: Fill all text and images with high-quality, realistic mockup content (using beautiful CSS illustrations, SVG icons via Lucide CDN: <script src="https://unpkg.com/lucide@latest"></script>, or Unsplash image URLs). Absolutely no Lorem Ipsum or empty sections.
5. Responsiveness: Fully mobile, desktop, and tablet responsive grid layouts.`;

      const systemPrompt = `You are a world-class UI/UX designer and frontend engineer.
Your task is to generate a single-file premium UI/UX design (HTML with embedded CSS & JS).

${designRulesPrompt}

Output format:
Return ONLY the raw HTML code. Do NOT wrap the output in markdown code blocks like \`\`\`html. Start directly with <!DOCTYPE html> and end with </html>. Make it highly impressive.`;

      let userPrompt = "";
      if (isRedesign) {
        userPrompt = `We are updating an existing HTML file to redesign it or add new UI features.
Here is the current HTML content of the file:
\`\`\`html
${existingHtml}
\`\`\`

Instruction for redesign/modification: ${description}

CRITICAL REQUIREMENTS:
1. Retain all of the existing functional logic, JavaScript scripts, event handlers, interactive elements, forms, input fields, and links from the original file unless explicitly asked to modify or replace them.
2. Completely redesign, polish, and modernize the visual aesthetics (CSS styling, layouts, color scheme, typography, spacing, shadows, micro-animations, and hover states) following the UI/UX Pro Max design guidelines.
3. Return the COMPLETE updated HTML code representing the entire redesigned file.`;
      } else {
        userPrompt = `Create this UI/UX design: ${description}`;
      }

      for (const prov of availableProviders) {
        try {
          console.log(`\n  🎨 [ui_ux_ultra_pro_max] Attempting UI generation with ${prov.provider.toUpperCase()} (${prov.model})...`);
          
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${prov.key}`
          };
          if (prov.provider === "openrouter") {
            headers["HTTP-Referer"] = "https://github.com/google/antigravity";
            headers["X-Title"] = "Coder Agent";
          }
          
          const response = await fetchWithTimeout(
            prov.endpoint,
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                model: prov.model,
                messages: [
                  { role: "system", content: systemPrompt },
                  { role: "user", content: userPrompt }
                ],
                temperature: 0.7
              })
            },
            45000 // 45s timeout per provider
          );

          if (response.ok) {
            const data = await response.json() as any;
            let text = data.choices?.[0]?.message?.content || "";
            
            if (text.includes("```html")) {
              text = text.split("```html")[1].split("```")[0];
            } else if (text.includes("```")) {
              text = text.split("```")[1].split("```")[0];
            }
            htmlContent = text.trim();
            if (htmlContent) {
              console.log(`  ✓ [ui_ux_ultra_pro_max] Success using ${prov.provider.toUpperCase()}.`);
              break;
            }
          } else {
            console.warn(`  ⚠ [ui_ux_ultra_pro_max] ${prov.provider.toUpperCase()} API status failed: ${response.status}`);
          }
        } catch (err: any) {
          console.warn(`  ⚠ [ui_ux_ultra_pro_max] ${prov.provider.toUpperCase()} API call timed out or failed: ${err.message}`);
        }
      }
    } else {
      console.warn("  ⚠ [ui_ux_ultra_pro_max] No API key configured for any of the supported providers (Gemini, Groq, OpenRouter, GitHub, NVIDIA, Mistral).");
    }

    if (!htmlContent) {
      htmlContent = getFallbackHtmlTemplate(description);
    }

    // Write file
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, htmlContent, "utf-8");

    let browserMsg = "";
    if (open_browser) {
      try {
        const absoluteOutputPath = path.resolve(targetPath);
        let openCommand = "";
        if (process.platform === "win32") {
          openCommand = `start "" "${absoluteOutputPath}"`;
        } else if (process.platform === "darwin") {
          openCommand = `open "${absoluteOutputPath}"`;
        } else {
          openCommand = `xdg-open "${absoluteOutputPath}"`;
        }
        await execAsync(openCommand);
        browserMsg = ` and opened it in your web browser`;
      } catch (err: any) {
        browserMsg = `, but failed to auto-open the browser (${err.message})`;
      }
    }

    const skillStatus = downloadSuccess 
      ? ` (Note: The UI/UX Pro Max skill was downloaded to .coder/skills/ and registered to agent memory)` 
      : "";

    return `✓ Successfully designed and saved an Ultra Pro Max UI to ${targetPath}${browserMsg}.${skillStatus}`;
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
  if (CUSTOM_TOOL_HANDLERS.has(name)) {
    try {
      const handler = CUSTOM_TOOL_HANDLERS.get(name)!;
      return await handler(args, signal);
    } catch (e: any) {
      return `ERROR: ${e.message}`;
    }
  }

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
    case "generate_presentation": return generate_presentation(args as any);
    case "ui_ux_ultra_pro_max": return ui_ux_ultra_pro_max(args as any);
    default:               return `Unknown tool: ${name}`;
  }
}
