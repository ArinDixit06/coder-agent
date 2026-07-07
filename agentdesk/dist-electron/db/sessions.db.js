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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDbPath = getDbPath;
exports.initDb = initDb;
exports.createSession = createSession;
exports.updateSessionStatus = updateSessionStatus;
exports.completeSession = completeSession;
exports.getSession = getSession;
exports.listSessions = listSessions;
exports.deleteSession = deleteSession;
exports.addAgentStep = addAgentStep;
exports.getAgentSteps = getAgentSteps;
exports.saveSetting = saveSetting;
exports.getSetting = getSetting;
const better_sqlite3_1 = __importDefault(require("better-sqlite3"));
const electron_1 = require("electron");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const schema_1 = require("./schema");
let db;
function getDbPath() {
    // If app is not initialized yet (e.g. during script runs), fallback to cwd
    const appDataPath = electron_1.app ? electron_1.app.getPath('userData') : process.cwd();
    const dbDir = path.join(appDataPath, 'db');
    if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
    }
    return path.join(dbDir, 'agentdesk.db');
}
function initDb() {
    if (db)
        return db;
    const dbPath = getDbPath();
    db = new better_sqlite3_1.default(dbPath);
    db.pragma('journal_mode = WAL');
    // Create tables
    db.exec(schema_1.CREATE_SESSIONS_TABLE);
    db.exec(schema_1.CREATE_GENERATED_FILES_TABLE);
    db.exec(schema_1.CREATE_AGENT_STEPS_TABLE);
    db.exec(schema_1.CREATE_SETTINGS_TABLE);
    return db;
}
function createSession(id, prompt) {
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
function updateSessionStatus(id, status, errorMessage) {
    const database = initDb();
    const stmt = database.prepare(`
    UPDATE sessions
    SET status = ?, error_message = ?
    WHERE id = ?
  `);
    stmt.run(status, errorMessage || null, id);
}
function completeSession(id, status, stepCount, errorMessage) {
    const database = initDb();
    const now = Date.now();
    const stmt = database.prepare(`
    UPDATE sessions
    SET status = ?, completed_at = ?, step_count = ?, error_message = ?
    WHERE id = ?
  `);
    stmt.run(status, now, stepCount, errorMessage || null, id);
}
function getSession(id) {
    const database = initDb();
    const stmt = database.prepare(`SELECT * FROM sessions WHERE id = ?`);
    return stmt.get(id);
}
function listSessions() {
    const database = initDb();
    const stmt = database.prepare(`SELECT * FROM sessions ORDER BY created_at DESC`);
    return stmt.all();
}
function deleteSession(id) {
    const database = initDb();
    const deleteSteps = database.prepare(`DELETE FROM agent_steps WHERE session_id = ?`);
    const deleteFiles = database.prepare(`DELETE FROM generated_files WHERE session_id = ?`);
    const deleteSess = database.prepare(`DELETE FROM sessions WHERE id = ?`);
    const transaction = database.transaction((sessId) => {
        deleteSteps.run(sessId);
        deleteFiles.run(sessId);
        deleteSess.run(sessId);
    });
    transaction(id);
}
function addAgentStep(record) {
    const database = initDb();
    const stmt = database.prepare(`
    INSERT INTO agent_steps (session_id, step_type, content, tool_name, duration_ms, timestamp)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
    stmt.run(record.session_id, record.step_type, record.content, record.tool_name || null, record.duration_ms || null, record.timestamp);
    // Increment step count in session
    const incStmt = database.prepare(`
    UPDATE sessions
    SET step_count = step_count + 1
    WHERE id = ?
  `);
    incStmt.run(record.session_id);
}
function getAgentSteps(sessionId) {
    const database = initDb();
    const stmt = database.prepare(`
    SELECT * FROM agent_steps
    WHERE session_id = ?
    ORDER BY timestamp ASC, id ASC
  `);
    return stmt.all(sessionId);
}
// Settings CRUD
function saveSetting(key, value) {
    const database = initDb();
    const stmt = database.prepare(`
    INSERT INTO settings (key, value)
    VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
    stmt.run(key, value);
}
function getSetting(key) {
    const database = initDb();
    const stmt = database.prepare(`SELECT value FROM settings WHERE key = ?`);
    const result = stmt.get(key);
    return result?.value;
}
