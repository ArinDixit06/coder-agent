"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SHELL_TOOL_DEFINITION = void 0;
exports.handleRunCommand = handleRunCommand;
const child_process_1 = require("child_process");
const util_1 = require("util");
const path = __importStar(require("path"));
const execAsync = (0, util_1.promisify)(child_process_1.exec);
exports.SHELL_TOOL_DEFINITION = {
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
function isCommandSafe(cmd) {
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
async function handleRunCommand(args, sessionDir) {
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
    }
    catch (error) {
        console.error(`[shell.tool] [ERROR] Command: "${args.command}" failed:`, error.message);
        return `ERROR (exit code ${error.code || '?'}): ${error.message}\n${error.stdout || ''}\n${error.stderr || ''}`;
    }
}
