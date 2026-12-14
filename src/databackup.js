// /데이터백업 — 손님 잔액 · 주문 · 충전 · 설정 등 운영 데이터 전체 백업 / 복원 / 내려받기
// 보관: 분리된 보관함(Vault) 최근 30개 + (설정하면) 비공개 디스코드 채널에 파일로 한 부 더
// 매일 오전 4시(한국) 자동 · 복원 전에는 지금 상태를 먼저 백업 · 복원은 한 번에(중간 실패 시 원래대로)
import { text, sep, container, row, btn, select, channelSelect, reply, update, msg, fail, ok, now, ts, head, rows, e } from './ui.js';
import { getConfig, setConfig, adminLog, kvGet, kvSet, randomKey } from './store.js';
import { rest, send } from './discord.js';
import { makeXlsx } from './xlsx.js';

const KEEP = 30;
// 다시 만들 수 있는 캐시 · 세션 · 비밀값은 빼요
const SKIP_TABLES = new Set(['deco_ai', '_cf_KV', 'sqlite_sequence']);
const SKIP_KV = /^(sess:|oauth_|kkcat:|aiimg:|sup:|ai:|grd:c:|grd:hit:|rapi:rl:|dep:rl:|auto:warn:|rb:|bkdl:|gw:)/;

const vault = (env) => (env.VAULT ? env.VAULT.get(env.VAULT.idFromName('main')) : null);
const kstName = (sec) => new Date((sec + 9 * 3600) * 1000).toISOString().slice(0, 16).replace('T', '_').replace(':', '');
const kb = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);

async function gzip(str) {
  const cs = new Blob([str]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(cs).arrayBuffer());
}
async function gunzip(bytes) {
  const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(ds).text();
}

async function tables(env) {
  const { results } = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  return results.map((r) => r.name).filter((n) => !SKIP_TABLES.has(n) && !n.startsWith('sqlite_') && !n.startsWith('_cf'));
}

export async function dumpAll(env) {
  const out = { v: 1, at: now(), tables: {} };
  let count = 0;
  for (const t of await tables(env)) {
    const rowsOut = [];
    for (let last = 0; ;) {
      const { results } = await env.DB.prepare(`SELECT rowid AS __rowid, * FROM "${t}" WHERE rowid > ? ORDER BY rowid LIMIT 2000`).bind(last).all();
      if (!results.length) break;
      for (const r of results) {
        last = r.__rowid;
        delete r.__rowid;
        if (t === 'kv' && SKIP_KV.test(r.k)) continue;
        for (const [k, v] of Object.entries(r)) if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) delete r[k]; // 이진 데이터는 빼요
        rowsOut.push(r);
      }
      if (results.length < 2000) break;
    }
    out.tables[t] = rowsOut;
    count += rowsOut.length;
  }
  return { data: out, count };
}

export async function makeBackup(env, gid, by, note) {
  const v = vault(env);
  if (!v) throw new Error('보관함이 연결되지 않았어요');
  const { data, count } = await dumpAll(env);
  const bytes = await gzip(JSON.stringify(data));
  const name = `${kstName(data.at)}_${by === 'auto' ? 'auto' : by === 'pre-restore' ? 'pre' : 'manual'}`;
  const meta = { by, note: note || '', rows: count, users: data.tables.users?.length || 0, orders: data.tables.orders?.length || 0, balance: (data.tables.users || []).reduce((a, u) => a + (u.balance || 0), 0) };
  await v.save(name, meta, bytes);
  // 제대로 저장됐는지 다시 읽어서 확인 (깨진 백업이 남지 않게)
  const back = await v.load(name);
  if (!back || back.length !== bytes.length || back[0] !== bytes[0] || back[bytes.length - 1] !== bytes[bytes.length - 1]) { await v.remove(name); throw new Error('백업을 저장한 뒤 다시 읽어보니 내용이 달라요'); }
  JSON.parse(await gunzip(back)); // 풀어서 읽히는지까지
  const list = await v.list();
  for (const old of list.slice(KEEP)) await v.remove(old.name);
  // 디스코드 채널에도 한 부 (10MB 이하)
  const cfg = await getConfig(env, gid);
  const ch = cfg.dataBackup?.channel;
  let posted = false;
  if (ch && bytes.length < 9.5 * 1024 * 1024) {
    try {
      await send(env, ch, msg(container('sky', text(`### ${e('folder')} 운영 데이터 백업\n-# ${name} · ${kb(bytes.length)} · 손님 ${meta.users}명 · 주문 ${meta.orders}건 · 잔액 합계 ${meta.balance.toLocaleString('ko-KR')}원`))),
        [{ name: `aplus-deco-${name}.json.gz`, data: bytes, type: 'application/gzip' }]);
      posted = true;
    } catch (err) { console.log('backup post', err.message); }
  }
  await kvSet(env, `dbk:last:${gid}`, JSON.stringify({ name, at: data.at, size: bytes.length, ...meta, posted }), 90 * 86400);
  return { name, size: bytes.length, ...meta, posted };
}

async function columnsOf(env, t) {
  const { results } = await env.DB.prepare('SELECT name FROM pragma_table_info(?)').bind(t).all();
  return results.map((r) => r.name);
}

// 백업 내용으로 통째로 바꾸기 (한 번에 처리 · 실패하면 원래대로)
export async function restoreData(env, data) {
  if (!data || data.v !== 1 || !data.tables) throw new Error('백업 파일 형식이 아니에요');
  const now0 = await tables(env);
  const stmts = [];
  let count = 0;
  for (const [t, list] of Object.entries(data.tables)) {
    if (!now0.includes(t)) continue; // 지금 없는 표는 건너뛰기
    const cols = new Set(await columnsOf(env, t));
    if (!cols.size) throw new Error(`${t} 표의 구조를 읽지 못해서 복원을 멈췄어요`); // 절대 비우기만 하지 않게
    if (t === 'kv') { // 캐시 · 세션은 지금 것 그대로 두고 나머지만 바꿔요
      const { results: ks } = await env.DB.prepare('SELECT k FROM kv').all();
      for (const { k } of ks) if (!SKIP_KV.test(k)) stmts.push(env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(k));
    } else stmts.push(env.DB.prepare(`DELETE FROM "${t}"`));
    for (const r of list) {
      const keys = Object.keys(r).filter((k) => cols.has(k));
      if (!keys.length) continue;
      stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO "${t}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).bind(...keys.map((k) => r[k] ?? null)));
      count++;
    }
  }
  const expectedRows = Object.values(data.tables).reduce((a, l) => a + l.length, 0);
  if (expectedRows > 0 && count === 0) throw new Error('넣을 데이터가 없어서 복원을 멈췄어요');
  await env.DB.batch(stmts);
  return { rows: count };
}

export async function restoreBackup(env, gid, name, actor) {
  const v = vault(env);
  const bytes = await v.load(name);
  if (!bytes) return { error: '백업을 찾을 수 없어요' };
  const data = JSON.parse(await gunzip(bytes));
  const pre = await makeBackup(env, gid, 'pre-restore', `${name} 복원 전`); // 되돌릴 수 있게
  const r = await restoreData(env, data);
  await adminLog(env, await getConfig(env, gid), actor, '⚠️ 운영 데이터 복원', `${name} 로 되돌렸어요 · ${r.rows}줄\n-# 복원 전 상태는 ${pre.name} 로 저장해 뒀어요`).catch(() => {});
  return { ...r, pre: pre.name };
}

export async function cronDataBackup(env, date = new Date()) {
  const kst = new Date(date.getTime() + 9 * 3600000);
  if (kst.getUTCHours() !== 4 || kst.getUTCMinutes() !== 0 || !env.VAULT || !env.WEB_GUILD_ID) return;
  await makeBackup(env, env.WEB_GUILD_ID, 'auto').catch(async (err) => {
    console.log('data backup', err.message);
    await adminLog(env, await getConfig(env, env.WEB_GUILD_ID), null, '⚠️ 데이터 자동 백업 실패', String(err.message).slice(0, 300)).catch(() => {});
  });
}

// 내려받기 (10분짜리 일회용 주소)
export async function serveDownload(env, token) {
  const raw = await kvGet(env, `bkdl:${token}`);
  if (!raw) return new Response('만료된 주소예요', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  await env.DB.prepare('DELETE FROM kv WHERE k = ?').bind(`bkdl:${token}`).run();
  const bytes = await vault(env).load(raw);
  if (!bytes) return new Response('백업을 찾을 수 없어요', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  return new Response(bytes, { headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="aplus-deco-${raw}.json.gz"`, 'cache-control': 'no-store' } });
}

// 다른 곳에서 옮겨오기: POST /backup/import?key=SETUP_KEY (백업 파일 .json.gz 그대로)
export async function importUpload(request, env) {
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 10 || bytes.length > 50 * 1024 * 1024) return Response.json({ ok: false, error: '파일 크기를 확인해주세요' }, { status: 400 });
  let data;
  try { data = JSON.parse(bytes[0] === 0x1f && bytes[1] === 0x8b ? await gunzip(bytes) : new TextDecoder().decode(bytes)); } catch { return Response.json({ ok: false, error: '백업 파일을 읽지 못했어요' }, { status: 400 }); }
  const gid = env.WEB_GUILD_ID;
  const pre = env.VAULT ? await makeBackup(env, gid, 'pre-restore', '파일 가져오기 전') : null;
  try {
    const r = await restoreData(env, data);
    await adminLog(env, await getConfig(env, gid), null, '⚠️ 백업 파일 가져오기', `${r.rows}줄${pre ? `\n-# 가져오기 전 상태는 ${pre.name} 로 저장해 뒀어요` : ''}`).catch(() => {});
    return Response.json({ ok: true, ...r, pre: pre?.name || null });
  } catch (err) { return Response.json({ ok: false, error: err.message }, { status: 400 }); }
}

/* ───────────── /데이터백업 ───────────── */
const ownerOf = async (env, gid) => (await rest(env, 'GET', `/guilds/${gid}`))?.owner_id;

async function view(c, asUpdate, note) {
  const { env, gid } = c;
  const cfg = await getConfig(env, gid);
  const last = JSON.parse((await kvGet(env, `dbk:last:${gid}`)) || 'null');
  const list = env.VAULT ? await vault(env).list() : [];
  const v = container('sky',
    text(head('folder', '데이터 백업', '손님 잔액 · 주문 · 충전 기록 · 재고 · 설정 전체')),
    sep(),
    text(rows([
      ['자동 백업', '매일 오전 4시 (한국 시간) · 최근 30개 보관'],
      ['최근 백업', last ? `${ts(last.at, 'R')} · ${kb(last.size)} · 손님 ${last.users}명 · 주문 ${last.orders}건 · 잔액 합계 ${(last.balance || 0).toLocaleString('ko-KR')}원` : '아직 없어요'],
      ['보관 중', `${list.length}개`],
      ['디스코드 사본', cfg.dataBackup?.channel ? `<#${cfg.dataBackup.channel}> (파일로 올려요)` : '미설정 · 아래에서 **비공개 채널**을 골라주세요'],
    ])),
    text('-# 백업 파일에는 선물 링크 · 잔액 같은 민감한 정보가 들어 있어요. 디스코드 사본 채널은 서버 주인만 볼 수 있게 해주세요\n-# 복원 · 백업 내려받기 · 채널 설정은 **서버 주인**만 · 손님 명단 엑셀은 관리자 누구나'),
    note ? text(`-# ${note}`) : null,
    row(channelSelect('dbk:ch', '백업 파일을 올릴 비공개 채널', cfg.dataBackup?.channel)),
    row(btn('dbk:now', '지금 백업', 'folder', { style: 1 }), btn('dbk:restore', '복원', 'back', { disabled: !list.length }), btn('dbk:dl', '내려받기', 'send', { disabled: !list.length })),
    row(btn('dbk:xlsx', '손님 명단 엑셀 (충전 · 구매 · 잔액)', 'folder')),
  );
  return asUpdate ? update(v) : reply(v);
}

export const cmdDataBackup = (c) => view(c, false);

// 손님 명단 엑셀 (시트 3개: 누적 충전 · 구매 기록 · 현재 잔액) · 이름은 서버 멤버 목록에서 (나간 사람은 아이디로 찾아봐요)
const kst = (sec) => (sec ? new Date((sec + 9 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ') : '');
async function memberNames(env, gid, ids) {
  const names = new Map();
  try {
    for (let after = '0', k = 0; k < 20; k++) {
      const list = await rest(env, 'GET', `/guilds/${gid}/members?limit=1000&after=${after}`);
      for (const m of list || []) names.set(m.user.id, { nick: m.nick || m.user.global_name || m.user.username, user: m.user.username, here: true });
      if (!list || list.length < 1000) break;
      after = list[list.length - 1].user.id;
    }
  } catch { /* 멤버 목록을 못 읽으면 아래에서 하나씩 */ }
  let left = 150; // 서버에 없는 사람은 하나씩 (너무 많으면 아이디만)
  for (const id of ids) {
    if (names.has(id) || left-- <= 0) continue;
    const u = await rest(env, 'GET', `/users/${id}`).catch(() => null);
    if (u) names.set(id, { nick: u.global_name || u.username, user: u.username, here: false });
  }
  return names;
}
export async function customerXlsx(env, gid) {
  const { results: users } = await env.DB.prepare('SELECT user_id, balance, total_charged, total_spent FROM users WHERE guild_id = ? AND (balance != 0 OR total_charged != 0 OR total_spent != 0)').bind(gid).all();
  const { results: ch } = await env.DB.prepare("SELECT user_id, COUNT(*) AS n, MAX(done_at) AS last FROM charges WHERE guild_id = ? AND status = 'approved' GROUP BY user_id").bind(gid).all();
  const { results: orders } = await env.DB.prepare('SELECT id, user_id, product_name, qty, total, created_at FROM orders WHERE guild_id = ? ORDER BY id DESC LIMIT 50000').bind(gid).all();
  const ids = [...new Set([...users.map((u) => u.user_id), ...orders.map((o) => o.user_id)])];
  const names = await memberNames(env, gid, ids);
  const nm = (id) => names.get(id)?.nick || '', un = (id) => names.get(id)?.user || '', here = (id) => (names.get(id) ? (names.get(id).here ? '있음' : '나감') : '?');
  const chOf = new Map(ch.map((x) => [x.user_id, x]));
  const charged = users.filter((u) => u.total_charged > 0).sort((a, b) => b.total_charged - a.total_charged);
  const bal = users.filter((u) => u.balance !== 0).sort((a, b) => b.balance - a.balance);
  const sum = (a, k) => a.reduce((t, x) => t + (x[k] || 0), 0);
  const sheets = [
    { name: '누적 충전', widths: [6, 18, 16, 22, 14, 10, 18, 14, 8], rows: [['순위', '닉네임', '사용자명', '아이디', '누적 충전', '충전 횟수', '마지막 충전', '누적 구매', '서버'],
      ...charged.map((u, i) => [i + 1, nm(u.user_id), un(u.user_id), u.user_id, u.total_charged, chOf.get(u.user_id)?.n || 0, kst(chOf.get(u.user_id)?.last), u.total_spent, here(u.user_id)]),
      ['합계', `${charged.length}명`, '', '', sum(charged, 'total_charged'), sum(ch, 'n'), '', sum(charged, 'total_spent'), '']] },
    { name: '구매 기록', widths: [9, 18, 18, 16, 22, 30, 7, 12], rows: [['주문번호', '일시 (한국)', '닉네임', '사용자명', '아이디', '제품', '수량', '금액'],
      ...orders.map((o) => [o.id, kst(o.created_at), nm(o.user_id), un(o.user_id), o.user_id, o.product_name, o.qty, o.total]),
      ['합계', `${orders.length}건`, '', '', '', '', sum(orders, 'qty'), sum(orders, 'total')]] },
    { name: '현재 잔액', widths: [6, 18, 16, 22, 14, 14, 14, 8], rows: [['순위', '닉네임', '사용자명', '아이디', '현재 잔액', '누적 충전', '누적 구매', '서버'],
      ...bal.map((u, i) => [i + 1, nm(u.user_id), un(u.user_id), u.user_id, u.balance, u.total_charged, u.total_spent, here(u.user_id)]),
      ['합계', `${bal.length}명`, '', '', sum(bal, 'balance'), '', '', '']] },
  ];
  return { data: makeXlsx(sheets), users: charged.length, orders: orders.length, balance: sum(bal, 'balance'), capped: orders.length >= 50000 };
}

export async function handleDataBackup(c) {
  const [, act, a1] = c.args;
  const { env, gid } = c;
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  if (!env.VAULT) return reply(fail('보관함이 연결되지 않았어요'));
  if (act === 'now') {
    return c.defer(async () => {
      try {
        const b = await makeBackup(env, gid, c.uid);
        return (await view(c, true, `백업했어요 · ${b.name} · ${kb(b.size)}${b.posted ? ' · 디스코드 채널에도 올렸어요' : ''}`)).data;
      } catch (err) { return msg(fail(`백업하지 못했어요 (${err.message})`)); }
    });
  }
  if (act === 'xlsx') { // 손님 명단 엑셀: 관리자 누구나 · 누른 사람에게만 파일로
    return c.defer(async () => {
      try {
        const r = await customerXlsx(env, gid);
        await adminLog(env, await getConfig(env, gid), c.uid, '손님 명단 엑셀 내려받기', `충전 ${r.users}명 · 주문 ${r.orders}건`).catch(() => {});
        const name = `손님명단_${kstName(now())}.xlsx`;
        return { ...msg(container('sky',
          text(head('folder', '손님 명단 엑셀', '시트 3개 · 누적 충전 · 구매 기록 · 현재 잔액')),
          text(rows([['누적 충전', `${r.users}명`], ['구매 기록', `${r.orders.toLocaleString('ko-KR')}건${r.capped ? ' (최근 5만 건)' : ''}`], ['잔액 합계', `${r.balance.toLocaleString('ko-KR')}원`]])),
          text('-# 잔액 · 충전 기록이 들어 있어요. 다른 곳에 올리지 마세요'),
        )), _files: [{ name, data: r.data, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }] };
      } catch (err) { return msg(fail(`엑셀을 만들지 못했어요 (${err.message})`)); }
    }, { ephemeralNew: true });
  }
  const isOwner = c.uid === await ownerOf(env, gid).catch(() => null);
  if (!isOwner) return reply(fail('서버 주인만 할 수 있어요'));
  if (act === 'ch') {
    await setConfig(env, gid, (cf) => { cf.dataBackup = { ...(cf.dataBackup || {}), channel: c.values?.[0] || null }; });
    await adminLog(env, await getConfig(env, gid), c.uid, '데이터 백업 채널 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제').catch(() => {});
    return view(c, true);
  }
  const list = await vault(env).list();
  const opts = (id) => select(id, '백업 고르기', list.slice(0, 25).map((b) => ({
    label: `${b.name.replace(/_(\d{2})(\d{2})_/, ' $1:$2 · ').replace('auto', '자동').replace('manual', '수동').replace('pre', '복원 전')}`.slice(0, 100),
    value: b.name, emoji: 'folder', description: `${kb(b.size)} · 손님 ${b.meta.users ?? '?'}명 · 주문 ${b.meta.orders ?? '?'}건 · 잔액 ${(b.meta.balance ?? 0).toLocaleString('ko-KR')}원`.slice(0, 100),
  })));
  if (act === 'dl') return reply(container('sky', text(head('send', '내려받을 백업 고르기', '10분 동안 한 번만 열리는 주소를 만들어요')), row(opts('dbk:dlp'))));
  if (act === 'dlp') {
    const token = randomKey(32);
    await kvSet(env, `bkdl:${token}`, c.values?.[0], 600);
    await adminLog(env, await getConfig(env, gid), c.uid, '데이터 백업 내려받기', c.values?.[0]).catch(() => {});
    return update(container('sky', text(head('send', '내려받기 주소', '10분 동안 한 번만 열려요 · 다른 사람에게 보여주지 마세요')),
      text(`${(env.PUBLIC_URL || '').replace(/\/$/, '')}/backup/dl/${token}`)));
  }
  if (act === 'restore') return reply(container('red', text(head('back', '복원할 백업 고르기', '지금 데이터가 그 시점으로 바뀌어요 (복원 전 상태는 따로 저장해요)')), row(opts('dbk:pick'))));
  if (act === 'pick') {
    const b = list.find((x) => x.name === c.values?.[0]);
    if (!b) return update(fail('백업을 찾을 수 없어요'));
    return update(container('red',
      text(head('back', '정말 이 시점으로 되돌릴까요?', b.name)),
      text(rows([['손님', `${b.meta.users ?? '?'}명`], ['주문', `${b.meta.orders ?? '?'}건`], ['잔액 합계', `${(b.meta.balance ?? 0).toLocaleString('ko-KR')}원`]])),
      text('-# 백업 뒤에 생긴 충전 · 주문 · 잔액 변화는 사라져요 · 되돌리기 전 지금 상태는 자동으로 백업해요'),
      row(btn(`dbk:go:${b.name}`, '복원하기', 'check', { style: 4 })),
    ));
  }
  if (act === 'go') {
    return c.defer(async () => {
      try {
        const r = await restoreBackup(env, gid, a1, c.uid);
        if (r.error) return msg(fail(r.error));
        return msg(ok(`${a1} 시점으로 되돌렸어요 · ${r.rows}줄\n복원 전 상태는 ${r.pre} 로 저장했어요`, '복원 완료'));
      } catch (err) { return msg(fail(`복원하지 못했어요. 데이터는 그대로예요 (${err.message})`)); }
    });
  }
  return null;
}
