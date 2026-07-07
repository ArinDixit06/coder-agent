import { initDb } from './sessions.db';

export interface GeneratedFileRecord {
  id: string;
  session_id: string;
  file_name: string;
  file_path: string;
  file_type: 'pptx' | 'docx' | 'xlsx' | 'pdf' | 'other';
  size_bytes?: number;
  created_at: number;
}

export function createGeneratedFile(record: Omit<GeneratedFileRecord, 'created_at'>): GeneratedFileRecord {
  const database = initDb();
  const now = Date.now();
  const stmt = database.prepare(`
    INSERT INTO generated_files (id, session_id, file_name, file_path, file_type, size_bytes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    record.id,
    record.session_id,
    record.file_name,
    record.file_path,
    record.file_type,
    record.size_bytes || null,
    now
  );

  return {
    ...record,
    created_at: now
  };
}

export function getGeneratedFiles(sessionId: string): GeneratedFileRecord[] {
  const database = initDb();
  const stmt = database.prepare(`
    SELECT * FROM generated_files
    WHERE session_id = ?
    ORDER BY created_at DESC
  `);
  return stmt.all(sessionId) as GeneratedFileRecord[];
}

export function listAllGeneratedFiles(): GeneratedFileRecord[] {
  const database = initDb();
  const stmt = database.prepare(`
    SELECT * FROM generated_files
    ORDER BY created_at DESC
  `);
  return stmt.all() as GeneratedFileRecord[];
}

export function deleteGeneratedFile(id: string) {
  const database = initDb();
  const stmt = database.prepare(`DELETE FROM generated_files WHERE id = ?`);
  stmt.run(id);
}
