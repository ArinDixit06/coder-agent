"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createGeneratedFile = createGeneratedFile;
exports.getGeneratedFiles = getGeneratedFiles;
exports.listAllGeneratedFiles = listAllGeneratedFiles;
exports.deleteGeneratedFile = deleteGeneratedFile;
const sessions_db_1 = require("./sessions.db");
function createGeneratedFile(record) {
    const database = (0, sessions_db_1.initDb)();
    const now = Date.now();
    const stmt = database.prepare(`
    INSERT INTO generated_files (id, session_id, file_name, file_path, file_type, size_bytes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
    stmt.run(record.id, record.session_id, record.file_name, record.file_path, record.file_type, record.size_bytes || null, now);
    return {
        ...record,
        created_at: now
    };
}
function getGeneratedFiles(sessionId) {
    const database = (0, sessions_db_1.initDb)();
    const stmt = database.prepare(`
    SELECT * FROM generated_files
    WHERE session_id = ?
    ORDER BY created_at DESC
  `);
    return stmt.all(sessionId);
}
function listAllGeneratedFiles() {
    const database = (0, sessions_db_1.initDb)();
    const stmt = database.prepare(`
    SELECT * FROM generated_files
    ORDER BY created_at DESC
  `);
    return stmt.all();
}
function deleteGeneratedFile(id) {
    const database = (0, sessions_db_1.initDb)();
    const stmt = database.prepare(`DELETE FROM generated_files WHERE id = ?`);
    stmt.run(id);
}
