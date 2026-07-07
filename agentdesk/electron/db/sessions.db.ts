import Database from 'better-sqlite3';
import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import {
  CREATE_SESSIONS_TABLE,
  CREATE_GENERATED_FILES_TABLE,
  CREATE_AGENT_STEPS_TABLE,
  CREATE_SETTINGS_TABLE
} from './schema';

let db: Database.Database;

export function getDbPath(): string {
  // If app is not initialized yet (e.g. during script runs), fallback to cwd
  const appDataPath = app ? app.getPath('userData') : process.cwd();
  const dbDir = path.join(appDataPath, 'db');
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  return path.join(dbDir, 'agentdesk.db');
}

export function initDb() {
  if (db) return db;

  const dbPath = getDbPath();
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  // Create tables
  db.exec(CREATE_SESSIONS_TABLE);
  db.exec(CREATE_GENERATED_FILES_TABLE);
  db.exec(CREATE_AGENT_STEPS_TABLE);
  db.exec(CREATE_SETTINGS_TABLE);

  return db;
}

// Session CRUD
export interface Session {
  id: string;
  prompt: string;
  status: 'running' | 'done' | 'error' | 'cancelled';
  created_at: number;
  completed_at?: number;
  step_count: number;
  error_message?: string;
}

export function createSession(id: string, prompt: string): Session {
  const database = initDb();
  const now = Date.now();
  const stmt = database.prepare(`
    INSERT INTO sessions (id, prompt, status, created_at, step_count)
    VALUES (?, ?, 'running', ?, 0)
  `);
  stmt.run(id, prompt, now);

  return {
    id,
    prompt,
    status: 'running',
    created_at: now,
    step_count: 0
  };
}

export function updateSessionStatus(id: string, status: Session['status'], errorMessage?: string) {
  const database = initDb();
  const stmt = database.prepare(`
    UPDATE sessions
    SET status = ?, error_message = ?
    WHERE id = ?
  `);
  stmt.run(status, errorMessage || null, id);
}

export function completeSession(id: string, status: Session['status'], stepCount: number, errorMessage?: string) {
  const database = initDb();
  const now = Date.now();
  const stmt = database.prepare(`
    UPDATE sessions
    SET status = ?, completed_at = ?, step_count = ?, error_message = ?
    WHERE id = ?
  `);
  stmt.run(status, now, stepCount, errorMessage || null, id);
}

export function getSession(id: string): Session | undefined {
  const database = initDb();
  const stmt = database.prepare(`SELECT * FROM sessions WHERE id = ?`);
  return stmt.get(id) as Session | undefined;
}

export function listSessions(): Session[] {
  const database = initDb();
  const stmt = database.prepare(`SELECT * FROM sessions ORDER BY created_at DESC`);
  return stmt.all() as Session[];
}

export function deleteSession(id: string) {
  const database = initDb();
  const deleteSteps = database.prepare(`DELETE FROM agent_steps WHERE session_id = ?`);
  const deleteFiles = database.prepare(`DELETE FROM generated_files WHERE session_id = ?`);
  const deleteSess = database.prepare(`DELETE FROM sessions WHERE id = ?`);

  const transaction = database.transaction((sessId: string) => {
    deleteSteps.run(sessId);
    deleteFiles.run(sessId);
    deleteSess.run(sessId);
  });

  transaction(id);
}

// Agent Steps Log CRUD
export interface AgentStepRecord {
  id?: number;
  session_id: string;
  step_type: 'thought' | 'tool_call' | 'tool_result' | 'done' | 'error' | 'user_prompt';
  content: string;
  tool_name?: string;
  duration_ms?: number;
  timestamp: number;
}

export function addAgentStep(record: Omit<AgentStepRecord, 'id'>) {
  const database = initDb();
  const stmt = database.prepare(`
    INSERT INTO agent_steps (session_id, step_type, content, tool_name, duration_ms, timestamp)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    record.session_id,
    record.step_type,
    record.content,
    record.tool_name || null,
    record.duration_ms || null,
    record.timestamp
  );
  
  // Increment step count in session
  const incStmt = database.prepare(`
    UPDATE sessions
    SET step_count = step_count + 1
    WHERE id = ?
  `);
  incStmt.run(record.session_id);
}

export function getAgentSteps(sessionId: string): AgentStepRecord[] {
  const database = initDb();
  const stmt = database.prepare(`
    SELECT * FROM agent_steps
    WHERE session_id = ?
    ORDER BY timestamp ASC, id ASC
  `);
  return stmt.all(sessionId) as AgentStepRecord[];
}

// Settings CRUD
export function saveSetting(key: string, value: string) {
  const database = initDb();
  const stmt = database.prepare(`
    INSERT INTO settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  stmt.run(key, value);
}

export function getSetting(key: string): string | undefined {
  const database = initDb();
  const stmt = database.prepare(`SELECT value FROM settings WHERE key = ?`);
  const result = stmt.get(key) as { value: string } | undefined;
  return result?.value;
}
