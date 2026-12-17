import { DatabaseSync } from 'node:sqlite';

// StorageService uses Node 24 / Electron 45 built-in node:sqlite in WAL mode (zero native C++ addon rebuilds).
export class StorageService {
  private readonly db: DatabaseSync;

  constructor(dbFilePath: string) {
    this.db = new DatabaseSync(dbFilePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS local_tool_logs (
        id TEXT PRIMARY KEY,
        trace_id TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        ok INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  close(): void {
    this.db.close();
  }
}
