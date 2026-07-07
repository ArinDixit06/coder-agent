"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CREATE_SETTINGS_TABLE = exports.CREATE_AGENT_STEPS_TABLE = exports.CREATE_GENERATED_FILES_TABLE = exports.CREATE_SESSIONS_TABLE = void 0;
exports.CREATE_SESSIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL,         -- 'running' | 'done' | 'error' | 'cancelled'
    created_at INTEGER NOT NULL,
    completed_at INTEGER,
    step_count INTEGER DEFAULT 0,
    error_message TEXT
  );
`;
exports.CREATE_GENERATED_FILES_TABLE = `
  CREATE TABLE IF NOT EXISTS generated_files (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_type TEXT NOT NULL,      -- 'pptx' | 'docx' | 'xlsx' | 'pdf' | 'other'
    size_bytes INTEGER,
    created_at INTEGER NOT NULL
  );
`;
exports.CREATE_AGENT_STEPS_TABLE = `
  CREATE TABLE IF NOT EXISTS agent_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    step_type TEXT NOT NULL,      -- 'thought' | 'tool_call' | 'tool_result' | 'done' | 'error'
    content TEXT NOT NULL,
    tool_name TEXT,
    duration_ms INTEGER,
    timestamp INTEGER NOT NULL
  );
`;
exports.CREATE_SETTINGS_TABLE = `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;
