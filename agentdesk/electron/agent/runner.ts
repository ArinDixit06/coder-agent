import { BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { addAgentStep, completeSession, updateSessionStatus, getAgentSteps } from '../db/sessions.db';
import { createGeneratedFile } from '../db/files.db';
import { buildSystemPrompt } from './context';
import { handleGeneratePpt, PPT_TOOL_DEFINITION } from './tools/ppt.tool';
import { handleGenerateDoc, DOC_TOOL_DEFINITION } from './tools/doc.tool';
import { handleGenerateSheet, SHEET_TOOL_DEFINITION } from './tools/sheet.tool';
import { handleRunCommand, SHELL_TOOL_DEFINITION } from './tools/shell.tool';

// Global map to hold abort controllers for running sessions
const activeSessions = new Map<string, AbortController>();

let AgentClass: any = null;
let registerCustomToolFn: any = null;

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

export async function runAgentSession(
  sessionId: string,
  prompt: string,
  apiKey: string,
  outputRootDir: string,
  win: BrowserWindow,
  modelName: string = 'gemini-2.5-flash'
) {
  const originalCwd = process.cwd();
  let sessionDir = '';
  let signal: AbortSignal | undefined;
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
    registerCustomToolFn(PPT_TOOL_DEFINITION, async (args: any) => {
      const filePath = await handleGeneratePpt(args, sessionDir);
      const fileId = Math.random().toString(36).substring(2, 11);
      
      const stat = fs.statSync(filePath);
      createGeneratedFile({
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

    registerCustomToolFn(DOC_TOOL_DEFINITION, async (args: any) => {
      const filePath = await handleGenerateDoc(args, sessionDir);
      const fileId = Math.random().toString(36).substring(2, 11);
      
      const stat = fs.statSync(filePath);
      createGeneratedFile({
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

    registerCustomToolFn(SHEET_TOOL_DEFINITION, async (args: any) => {
      const filePath = await handleGenerateSheet(args, sessionDir);
      const fileId = Math.random().toString(36).substring(2, 11);
      
      const stat = fs.statSync(filePath);
      createGeneratedFile({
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

    registerCustomToolFn(SHELL_TOOL_DEFINITION, async (args: any) => {
      return await handleRunCommand(args, sessionDir);
    });

    // 5. Build System Prompt & Custom Agent Callbacks
    const systemPrompt = buildSystemPrompt(sessionDir, sessionId);

    const callbacks = {
      onThought: (text: string) => {
        stepCount++;
        const step = { type: 'thought' as const, content: text, timestamp: Date.now() };
        addAgentStep({
          session_id: sessionId,
          step_type: 'thought',
          content: text,
          timestamp: step.timestamp
        });
        win.webContents.send('agent:step', step);
      },
      onToolCall: (name: string, args: any) => {
        stepCount++;
        const content = JSON.stringify(args, null, 2);
        const step = { type: 'tool_call' as const, toolName: name, content, timestamp: Date.now() };
        addAgentStep({
          session_id: sessionId,
          step_type: 'tool_call',
          content,
          tool_name: name,
          timestamp: step.timestamp
        });
        win.webContents.send('agent:step', step);
      },
      onToolResult: (name: string, result: string, filePath?: string, durationMs?: number) => {
        stepCount++;
        const step = {
          type: 'tool_result' as const,
          toolName: name,
          content: result,
          filePath,
          durationMs,
          timestamp: Date.now()
        };
        addAgentStep({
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
    const agent = new AgentClass(
      apiKey,
      modelName,
      'local', // local memory scope isolated to the session CWD
      undefined,
      'agent',
      callbacks
    );

    // Fetch existing steps from DB to see if this is a follow-up
    const stepsRecords = getAgentSteps(sessionId);
    const hasHistory = stepsRecords.length > 0;

    await agent.memory.init('local', 'coder', true);

    if (hasHistory) {
      console.log(`[runner] Seeding ${stepsRecords.length} historical messages into agent memory...`);
      const toolCallMap = new Map<string, string>();

      for (const step of stepsRecords) {
        if (step.step_type === 'user_prompt') {
          const isFirstUser = agent.memory.getAll().filter((m: any) => m.role === 'user').length === 0;
          if (isFirstUser) {
            agent.memory.add({
              role: 'user',
              content: `${systemPrompt}\n\nUser Task:\n"${step.content}"`
            });
          } else {
            agent.memory.add({
              role: 'user',
              content: step.content
            });
          }
        } else if (step.step_type === 'thought') {
          agent.memory.add({
            role: 'assistant',
            content: step.content
          });
        } else if (step.step_type === 'tool_call') {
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
        } else if (step.step_type === 'tool_result') {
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
      addAgentStep({
        session_id: sessionId,
        step_type: 'user_prompt',
        content: prompt,
        timestamp: Date.now()
      });
    } else {
      // First run: log the initial prompt
      addAgentStep({
        session_id: sessionId,
        step_type: 'user_prompt',
        content: prompt,
        timestamp: Date.now()
      });

      // Initial thought step
      const initStep = { type: 'thought' as const, content: `Starting workspace agent in: ${sessionDir}\nRunning models under API Key.`, timestamp: Date.now() };
      addAgentStep({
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
    completeSession(sessionId, 'done', stepCount);
    const doneStep = { type: 'done' as const, content: 'Agent successfully generated all requested artifacts.', timestamp: Date.now() };
    addAgentStep({
      session_id: sessionId,
      step_type: 'done',
      content: doneStep.content,
      timestamp: doneStep.timestamp
    });
    win.webContents.send('agent:step', doneStep);

  } catch (error: any) {
    // 9. Error or Abortion Handling
    if ((signal && signal.aborted) || error.name === 'AbortError') {
      completeSession(sessionId, 'cancelled', stepCount, 'User stopped the session.');
      const cancelStep = { type: 'error' as const, content: 'Session stopped by user.', timestamp: Date.now() };
      addAgentStep({
        session_id: sessionId,
        step_type: 'error',
        content: cancelStep.content,
        timestamp: cancelStep.timestamp
      });
      win.webContents.send('agent:step', cancelStep);
    } else {
      completeSession(sessionId, 'error', stepCount, error.message);
      const errorStep = { type: 'error' as const, content: `Error: ${error.message}`, timestamp: Date.now() };
      addAgentStep({
        session_id: sessionId,
        step_type: 'error',
        content: errorStep.content,
        timestamp: errorStep.timestamp
      });
      win.webContents.send('agent:step', errorStep);
    }
  } finally {
    // Clean up
    activeSessions.delete(sessionId);
    // Restore original cwd
    process.chdir(originalCwd);
  }
}

export function stopAgentSession(sessionId: string) {
  const controller = activeSessions.get(sessionId);
  if (controller) {
    controller.abort();
    activeSessions.delete(sessionId);
    updateSessionStatus(sessionId, 'cancelled', 'User stopped execution.');
    return true;
  }
  return false;
}
