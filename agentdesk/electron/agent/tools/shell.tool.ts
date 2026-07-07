import { exec } from 'child_process';
import { promisify } from 'util';
import * as path from 'path';

const execAsync = promisify(exec);

export interface RunCommandArgs {
  command: string;
  cwd?: string;
  timeoutMs?: number;
}

export const SHELL_TOOL_DEFINITION = {
  type: 'function',
  function: {
    name: 'run_command',
    description: 'Run a shell command inside the session output workspace directory',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The command line string to run' },
        cwd: { type: 'string', description: 'Target working directory (optional, relative to workspace)' },
        timeoutMs: { type: 'number', description: 'Timeout in milliseconds (optional, default 30000, max 120000)' }
      },
      required: ['command']
    }
  }
};

const ALLOWED_COMMAND_BASES = [
  'echo', 'cat', 'type', 'dir', 'ls', 'mkdir', 'pwd', 
  'node', 'python', 'py', 'git status', 'git diff'
];

function isCommandSafe(cmd: string): boolean {
  const trimmed = cmd.trim().toLowerCase();
  
  // Block network commands or dangerous deletion patterns
  const blockedPatterns = [
    'curl', 'wget', 'fetch', 'ping', 'ssh', 'ftp', 'telnet',
    'rm ', 'rmdir', 'del ', 'erase', 'format', 'mkfs', 'shred',
    '>', '&&', '||', '|', ';' // Block command injection/piping to keep it strictly sandboxed
  ];

  for (const block of blockedPatterns) {
    if (trimmed.includes(block)) {
      return false;
    }
  }

  // Ensure first token is in allowed base commands
  const firstWord = trimmed.split(/\s+/)[0];
  return ALLOWED_COMMAND_BASES.includes(firstWord);
}

export async function handleRunCommand(args: RunCommandArgs, sessionDir: string): Promise<string> {
  const resolvedCwd = args.cwd 
    ? path.resolve(sessionDir, args.cwd) 
    : sessionDir;

  // Sanity check: Ensure resolvedCwd is inside sessionDir
  const relative = path.relative(sessionDir, resolvedCwd);
  const isInside = !relative.startsWith('..') && !path.isAbsolute(relative);
  if (!isInside && resolvedCwd !== sessionDir) {
    return 'ERROR: Directory traversal detected. Commands can only run inside the session workspace.';
  }

  if (!isCommandSafe(args.command)) {
    return `ERROR: Command blocked. The 'run_command' tool is sandboxed and only supports safe commands (e.g., node, python, echo, dir) without piping, deletion, or network access.`;
  }

  const timeout = Math.min(args.timeoutMs || 30000, 120000);
  console.log(`[shell.tool] [EXEC] Command: "${args.command}" inside CWD: ${resolvedCwd}`);

  try {
    const { stdout, stderr } = await execAsync(args.command, {
      cwd: resolvedCwd,
      timeout,
      env: {
        ...process.env,
      }
    });

    let output = stdout;
    if (stderr) {
      output += '\n--- Standard Error ---\n' + stderr;
    }
    console.log(`[shell.tool] [SUCCESS] Command: "${args.command}" completed successfully (${output.length} chars output).`);
    return output || 'Command completed with no output.';
  } catch (error: any) {
    console.error(`[shell.tool] [ERROR] Command: "${args.command}" failed:`, error.message);
    return `ERROR (exit code ${error.code || '?'}): ${error.message}\n${error.stdout || ''}\n${error.stderr || ''}`;
  }
}
