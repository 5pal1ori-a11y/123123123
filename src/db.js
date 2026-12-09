// D1 대신 Durable Object 내장 SQLite를 쓰는 저장소.
// env.DB 와 같은 모양(prepare/bind/first/all/run/batch)으로 감싸서 나머지 코드는 그대로 동작해요.
import { DurableObject } from 'cloudflare:workers';
import { b64ToVec, cosineTop } from './aikit.js';

export class Store extends DurableObject {
  exec1(sql, params) {
    const sqlite = this.ctx.storage.sql;
    const rows = sqlite.exec(sql, ...params).toArray();
    const changes = /^\s*(insert|update|delete|replace)/i.test(sql) ? sqlite.exec('SELECT changes() AS n').one().n : 0;
    return { rows, changes };
  }
  query(sql, params = []) {
    return this.exec1(sql, params);
  }
  batch(list) {
    return this.ctx.storage.transactionSync(() => list.map(([sql, params]) => this.exec1(sql, params)));
  }
  // 장식 의미 검색: 벡터를 메모리에 올려두고 코사인 유사도 상위 k개 (개수가 바뀌면 다시 읽기)
  vsearch(q, k = 60) {
    const sqlite = this.ctx.storage.sql;
    const n = sqlite.exec('SELECT COUNT(*) AS n, MAX(updated_at) AS t FROM deco_ai WHERE vec IS NOT NULL').one();
    const sig = `${n.n}:${n.t}`;
    if (!this.vcache || this.vcache.sig !== sig) {
      const rows = sqlite.exec('SELECT sku, vec FROM deco_ai WHERE vec IS NOT NULL').toArray();
      this.vcache = { sig, rows: rows.map((r) => ({ id: r.sku, v: b64ToVec(r.vec) })) };
    }
    return cosineTop(q, this.vcache.rows, k);
  }
}

class Stmt {
  constructor(stub, sql, params = []) { this.stub = stub; this.sql = sql; this.params = params; }
  bind(...p) {
    p.forEach((v, i) => { if (v === undefined) throw new Error(`undefined bind #${i}: ${this.sql}`); });
    return new Stmt(this.stub, this.sql, p);
  }
  async first(col) {
    const { rows } = await this.stub.query(this.sql, this.params);
    const r = rows[0];
    return r ? (col ? r[col] : r) : null;
  }
  async all() { return { results: (await this.stub.query(this.sql, this.params)).rows }; }
  async run() {
    const { rows, changes } = await this.stub.query(this.sql, this.params);
    return { results: rows, meta: { changes } };
  }
}

// 연결(stub)은 요청마다 새로 얻어야 해요 (다른 요청에서 만든 stub 재사용 금지)
function makeDB(ns) {
  const stub = { query: (...a) => ns.get(ns.idFromName('main')).query(...a), batch: (...a) => ns.get(ns.idFromName('main')).batch(...a) };
  return {
    prepare: (sql) => new Stmt(stub, sql),
    batch: async (stmts) => (await stub.batch(stmts.map((s) => [s.sql, s.params])))
      .map(({ rows, changes }) => ({ results: rows, meta: { changes } })),
  };
}

export function withDB(env) {
  if (env.DB || !env.STORE) return env;
  return { ...env, DB: makeDB(env.STORE) };
}
