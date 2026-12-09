// 운영 데이터 백업 보관함 — 본 저장소(Store)와 분리된 Durable Object (본 저장소가 망가져도 남아 있어요)
import { DurableObject } from 'cloudflare:workers';

const CHUNK = 1024 * 1024; // SQLite 한 칸 최대 2MB → 1MB씩 나눠 저장

export class Vault extends DurableObject {
  init() {
    if (this.ready) return;
    const sql = this.ctx.storage.sql;
    sql.exec('CREATE TABLE IF NOT EXISTS backups (name TEXT PRIMARY KEY, meta TEXT, size INTEGER, created_at INTEGER)');
    sql.exec('CREATE TABLE IF NOT EXISTS chunks (name TEXT NOT NULL, i INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, i))');
    this.ready = true;
  }
  save(name, meta, bytes) {
    this.init();
    const b = new Uint8Array(bytes);
    this.ctx.storage.transactionSync(() => {
      const sql = this.ctx.storage.sql;
      sql.exec('DELETE FROM chunks WHERE name = ?', name);
      for (let i = 0, n = 0; i < b.length; i += CHUNK, n++) sql.exec('INSERT INTO chunks (name, i, data) VALUES (?, ?, ?)', name, n, b.slice(i, i + CHUNK).buffer);
      sql.exec('INSERT OR REPLACE INTO backups (name, meta, size, created_at) VALUES (?, ?, ?, ?)', name, JSON.stringify(meta || {}), b.length, Math.floor(Date.now() / 1000));
    });
    return { name, size: b.length };
  }
  list() {
    this.init();
    return this.ctx.storage.sql.exec('SELECT name, meta, size, created_at FROM backups ORDER BY created_at DESC, name DESC').toArray().map((r) => ({ ...r, meta: JSON.parse(r.meta || '{}') }));
  }
  load(name) {
    this.init();
    const rows = this.ctx.storage.sql.exec('SELECT data FROM chunks WHERE name = ? ORDER BY i', name).toArray();
    if (!rows.length) return null;
    const parts = rows.map((r) => new Uint8Array(r.data));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  remove(name) {
    this.init();
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec('DELETE FROM chunks WHERE name = ?', name);
      this.ctx.storage.sql.exec('DELETE FROM backups WHERE name = ?', name);
    });
  }
}
