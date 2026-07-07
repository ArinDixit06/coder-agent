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
exports.runAgentSession = runAgentSession;
exports.stopAgentSession = stopAgentSession;
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const sessions_db_1 = require("../db/sessions.db");
const files_db_1 = require("../db/files.db");
const context_1 = require("./context");
const ppt_tool_1 = require("./tools/ppt.tool");
const doc_tool_1 = require("./tools/doc.tool");
const sheet_tool_1 = require("./tools/sheet.tool");
const shell_tool_1 = require("./tools/shell.tool");
// Global map to hold abort controllers for running sessions
const activeSessions = new Map();
let AgentClass = null;
let registerCustomToolFn = null;
// Dynamic imports to bridge Node CommonJS electron code with ESM coder-agent package
async function loadAgentCore() {
    if (!AgentClass || !registerCustomToolFn) {
        // Escape TypeScript CommonJS transpilation of dynamic import
        const importESM = new Function("modulePath", "return import(modulePath)");
        const agentMod = await importESM('coder-agent/dist/agent.js');
        const toolsMod = await importESM('coder-agent/dist/tools.js');
        AgentClass = agentMod.Agent;
        registerCustomToolFn = toolsMod.registerCustomTool;
    }
}
async function runAgentSession(sessionId, prompt, apiKey, outputRootDir, win, modelName = 'gemini-2.5-flash') {
    const originalCwd = process.cwd();
    let sessionDir = '';
    let signal;
    let stepCount = 0;
    try {
        // 1. Ensure Agent Core is Loaded
        await loadAgentCore();
        // 2. Set Up Session Output Workspace Directory
        sessionDir = path.join(outputRootDir, `session_${sessionId}`);
        if (!fs.existsSync(sessionDir)) {
            fs.mkdirSync(sessionDir, { recursive: true });
        }
        // 3. Set Up Abort Controller for Cancellation
        const controller = new AbortController();
        activeSessions.set(sessionId, controller);
        signal = controller.signal;
        // Change working directory to session folder to isolate file system writes
        process.chdir(sessionDir);
        // 4. Register Custom Tools
        registerCustomToolFn(ppt_tool_1.PPT_TOOL_DEFINITION, async (args) => {
            const filePath = await (0, ppt_tool_1.handleGeneratePpt)(args, sessionDir);
            const fileId = Math.random().toString(36).substring(2, 11);
            const stat = fs.statSync(filePath);
            (0, files_db_1.createGeneratedFile)({
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'pptx',
                size_bytes: stat.size
            });
            // Notify renderer that a new file was generated
            win.webContents.send('files:new', {
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'pptx',
                size_bytes: stat.size,
                created_at: Date.now()
            });
            return filePath;
        });
        registerCustomToolFn(doc_tool_1.DOC_TOOL_DEFINITION, async (args) => {
            const filePath = await (0, doc_tool_1.handleGenerateDoc)(args, sessionDir);
            const fileId = Math.random().toString(36).substring(2, 11);
            const stat = fs.statSync(filePath);
            (0, files_db_1.createGeneratedFile)({
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'docx',
                size_bytes: stat.size
            });
            // Notify renderer
            win.webContents.send('files:new', {
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'docx',
                size_bytes: stat.size,
                created_at: Date.now()
            });
            return filePath;
        });
        registerCustomToolFn(sheet_tool_1.SHEET_TOOL_DEFINITION, async (args) => {
            const filePath = await (0, sheet_tool_1.handleGenerateSheet)(args, sessionDir);
            const fileId = Math.random().toString(36).substring(2, 11);
            const stat = fs.statSync(filePath);
            (0, files_db_1.createGeneratedFile)({
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'xlsx',
                size_bytes: stat.size
            });
            // Notify renderer
            win.webContents.send('files:new', {
                id: fileId,
                session_id: sessionId,
                file_name: path.basename(filePath),
                file_path: filePath,
                file_type: 'xlsx',
                size_bytes: stat.size,
                created_at: Date.now()
            });
            return filePath;
        });
        registerCustomToolFn(shell_tool_1.SHELL_TOOL_DEFINITION, async (args) => {
            return await (0, shell_tool_1.handleRunCommand)(args, sessionDir);
        });
        // 5. Build System Prompt & Custom Agent Callbacks
        const systemPrompt = (0, context_1.buildSystemPrompt)(sessionDir, sessionId);
        const callbacks = {
            onThought: (text) => {
                stepCount++;
                const step = { type: 'thought', content: text, timestamp: Date.now() };
                (0, sessions_db_1.addAgentStep)({
                    session_id: sessionId,
                    step_type: 'thought',
                    content: text,
                    timestamp: step.timestamp
                });
                win.webContents.send('agent:step', step);
            },
            onToolCall: (name, args) => {
                stepCount++;
                const content = JSON.stringify(args, null, 2);
                const step = { type: 'tool_call', toolName: name, content, timestamp: Date.now() };
                (0, sessions_db_1.addAgentStep)({
                    session_id: sessionId,
                    step_type: 'tool_call',
                    content,
                    tool_name: name,
                    timestamp: step.timestamp
                });
                win.webContents.send('agent:step', step);
            },
            onToolResult: (name, result, filePath, durationMs) => {
                stepCount++;
                const step = {
                    type: 'tool_result',
                    toolName: name,
                    content: result,
                    filePath,
                    durationMs,
                    timestamp: Date.now()
                };
                (0, sessions_db_1.addAgentStep)({
                    session_id: sessionId,
                    step_type: 'tool_result',
                    content: result,
                    tool_name: name,
                    duration_ms: durationMs,
                    timestamp: step.timestamp
                });
                win.webContents.send('agent:step', step);
            }
        };
        // 6. Initialize Agent
        const agent = new AgentClass(apiKey, modelName, 'local', // local memory scope isolated to the session CWD
        undefined, 'agent', callbacks);
        // Fetch existing steps from DB to see if this is a follow-up
        const stepsRecords = (0, sessions_db_1.getAgentSteps)(sessionId);
        const hasHistory = stepsRecords.length > 0;
        await agent.memory.init('local', 'coder', true);
        if (hasHistory) {
            console.log(`[runner] Seeding ${stepsRecords.length} historical messages into agent memory...`);
            const toolCallMap = new Map();
            for (const step of stepsRecords) {
                if (step.step_type === 'user_prompt') {
                    const isFirstUser = agent.memory.getAll().filter((m) => m.role === 'user').length === 0;
                    if (isFirstUser) {
                        agent.memory.add({
                            role: 'user',
                            content: `${systemPrompt}\n\nUser Task:\n"${step.content}"`
                        });
                    }
                    else {
                        agent.memory.add({
                            role: 'user',
                            content: step.content
                        });
                    }
                }
                else if (step.step_type === 'thought') {
                    agent.memory.add({
                        role: 'assistant',
                        content: step.content
                    });
                }
                else if (step.step_type === 'tool_call') {
                    const callId = 'call_' + Math.random().toString(36).substring(2, 9);
                    toolCallMap.set(step.tool_name || '', callId);
                    agent.memory.add({
                        role: 'assistant',
                        content: '',
                        tool_calls: [{
                                id: callId,
                                type: 'function',
                                function: {
                                    name: step.tool_name || '',
                                    arguments: step.content
                                }
                            }]
                    });
                }
                else if (step.step_type === 'tool_result') {
                    const callId = toolCallMap.get(step.tool_name || '') || 'call_fallback';
                    agent.memory.add({
                        role: 'tool',
                        content: step.content,
                        tool_call_id: callId,
                        name: step.tool_name || ''
                    });
                }
            }
            // Replay all historical steps back to renderer UI so they are displayed
            for (const step of stepsRecords) {
                if (step.step_type !== 'user_prompt') {
                    win.webContents.send('agent:step', {
                        type: step.step_type,
                        content: step.content,
                        toolName: step.tool_name || undefined,
                        durationMs: step.duration_ms || undefined,
                        timestamp: step.timestamp
                    });
                }
            }
            // Log the new follow-up user prompt
            (0, sessions_db_1.addAgentStep)({
                session_id: sessionId,
                step_type: 'user_prompt',
                content: prompt,
                timestamp: Date.now()
            });
        }
        else {
            // First run: log the initial prompt
            (0, sessions_db_1.addAgentStep)({
                session_id: sessionId,
                step_type: 'user_prompt',
                content: prompt,
                timestamp: Date.now()
            });
            // Initial thought step
            const initStep = { type: 'thought', content: `Starting workspace agent in: ${sessionDir}\nRunning models under API Key.`, timestamp: Date.now() };
            (0, sessions_db_1.addAgentStep)({
                session_id: sessionId,
                step_type: 'thought',
                content: initStep.content,
                timestamp: initStep.timestamp
            });
            win.webContents.send('agent:step', initStep);
        }
        const activeInstruction = hasHistory
            ? prompt
            : `${systemPrompt}\n\nUser Task:\n"${prompt}"`;
        // 7. Run Chat Loop
        await agent.chat(activeInstruction, signal);
        // 8. Successful Completion
        (0, sessions_db_1.completeSession)(sessionId, 'done', stepCount);
        const doneStep = { type: 'done', content: 'Agent successfully generated all requested artifacts.', timestamp: Date.now() };
        (0, sessions_db_1.addAgentStep)({
            session_id: sessionId,
            step_type: 'done',
            content: doneStep.content,
            timestamp: doneStep.timestamp
        });
        win.webContents.send('agent:step', doneStep);
    }
    catch (error) {
        // 9. Error or Abortion Handling
        if ((signal && signal.aborted) || error.name === 'AbortError') {
            (0, sessions_db_1.completeSession)(sessionId, 'cancelled', stepCount, 'User stopped the session.');
            const cancelStep = { type: 'error', content: 'Session stopped by user.', timestamp: Date.now() };
            (0, sessions_db_1.addAgentStep)({
                session_id: sessionId,
                step_type: 'error',
                content: cancelStep.content,
                timestamp: cancelStep.timestamp
            });
            win.webContents.send('agent:step', cancelStep);
        }
        else {
            (0, sessions_db_1.completeSession)(sessionId, 'error', stepCount, error.message);
            const errorStep = { type: 'error', content: `Error: ${error.message}`, timestamp: Date.now() };
            (0, sessions_db_1.addAgentStep)({
                session_id: sessionId,
                step_type: 'error',
                content: errorStep.content,
                timestamp: errorStep.timestamp
            });
            win.webContents.send('agent:step', errorStep);
        }
    }
    finally {
        // Clean up
        activeSessions.delete(sessionId);
        // Restore original cwd
        process.chdir(originalCwd);
    }
}
function stopAgentSession(sessionId) {
    const controller = activeSessions.get(sessionId);
    if (controller) {
        controller.abort();
        activeSessions.delete(sessionId);
        (0, sessions_db_1.updateSessionStatus)(sessionId, 'cancelled', 'User stopped execution.');
        return true;
    }
    return false;
}
