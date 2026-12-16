import { openDB, type IDBPDatabase } from 'idb';
import type { AppEvent } from './types';

export interface LogRecord {
  path: string;
  sha: string;
  events: AppEvent[];
  updatedAt: number;
}

interface StoreSchema {
  logs: LogRecord;
  outbox: AppEvent;
}

const DB_VERSION = 1;

export class LocalCache {
  private readonly dbName: string;
  private db: IDBPDatabase<StoreSchema> | null = null;

  constructor(dbName: string) {
    this.dbName = dbName;
  }

  async open(): Promise<void> {
    if (this.db) return;
    this.db = await openDB<StoreSchema>(this.dbName, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('logs')) {
          db.createObjectStore('logs', { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'id' });
        }
      },
    });
  }

  private requireDb(): IDBPDatabase<StoreSchema> {
    if (!this.db) throw new Error('本地数据库尚未打开');
    return this.db;
  }

  async loadLogs(): Promise<LogRecord[]> {
    return (await this.requireDb().getAll('logs')) as LogRecord[];
  }

  async loadLogsByPath(paths: string[]): Promise<LogRecord[]> {
    const db = this.requireDb();
    const out: LogRecord[] = [];
    for (const path of paths) {
      const record = await db.get('logs', path);
      if (record) out.push(record);
    }
    return out;
  }

  async saveLogs(records: LogRecord[]): Promise<void> {
    if (records.length === 0) return;
    const tx = this.requireDb().transaction('logs', 'readwrite');
    for (const record of records) await tx.store.put(record);
    await tx.done;
  }

  async deleteLogs(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const tx = this.requireDb().transaction('logs', 'readwrite');
    for (const path of paths) await tx.store.delete(path);
    await tx.done;
  }

  async loadOutbox(): Promise<AppEvent[]> {
    return (await this.requireDb().getAll('outbox')) as AppEvent[];
  }

  async putOutbox(events: AppEvent | AppEvent[]): Promise<void> {
    const list = Array.isArray(events) ? events : [events];
    if (list.length === 0) return;
    const tx = this.requireDb().transaction('outbox', 'readwrite');
    for (const event of list) await tx.store.put(event);
    await tx.done;
  }

  async removeOutbox(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const tx = this.requireDb().transaction('outbox', 'readwrite');
    for (const id of ids) await tx.store.delete(id);
    await tx.done;
  }

  async clearOutbox(): Promise<void> {
    await this.requireDb().clear('outbox');
  }

  async close(): Promise<void> {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}
