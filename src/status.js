// 서버 상태: 5분마다 웹서버 · 디스코드 봇 · 데이터베이스 · 이미지 서버를 확인하고 24시간 기록 → /서버상태 패널 (이미지 · 5분마다 갱신)
import { container, gallery, text, sep, ts, now } from './ui.js';
import { rest } from './discord.js';

const KEY = 'status:hist';
const KEEP = 24 * 12 + 2; // 5분 간격 · 24시간
const SERVICES = [['web', '웹서버'], ['bot', '디스코드 봇'], ['db', '데이터베이스'], ['img', '이미지 서버']];

async function timed(fn) {
  const t = Date.now();
  try { const ok = await Promise.race([fn(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]); return [ok !== false, Date.now() - t]; } catch { return [false, Date.now() - t]; }
}

export async function checkServices(env) {
  const r = {};
  // 웹서버: 웹 상점 소개 데이터를 실제로 만들어봐요 (웹 상점을 안 쓰면 빼요)
  const { handleWeb } = await import('./web.js');
  const probe = () => handleWeb(new Request('https://status.local/api/site/landing'), env, { waitUntil() {} });
  if (await probe().catch(() => true)) r.web = await timed(async () => { const res = await probe(); return !!res && res.status < 500 && !(await res.json()).error; });
  r.bot = await timed(async () => !!(await rest(env, 'GET', '/users/@me'))?.id);
  r.db = await timed(async () => !!(await env.DB.prepare('SELECT 1 AS ok').first()));
  if (env.IMG) r.img = await timed(async () => (await env.IMG.fetch('https://img/ping')).status < 500);
  return r;
}

async function loadHist(env) {
  const row = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(KEY).first().catch(() => null);
  try { return row ? JSON.parse(row.v) : []; } catch { return []; }
}

// 크론: 5분마다 확인해서 기록
export async function cronStatus(env, minute, force = false) {
  if (!force && minute % 5 !== 0) return null;
  const r = await checkServices(env);
  const hist = [...(await loadHist(env)), { t: now(), r }].slice(-KEEP);
  await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(KEY, JSON.stringify(hist)).run();
  return hist;
}

// 24시간을 30분씩 48칸: 1 정상 · 0 문제 · -1 기록 없음
function summarize(hist, id) {
  const end = now(), bars = [];
  for (let i = 47; i >= 0; i--) {
    const from = end - (i + 1) * 1800, to = end - i * 1800;
    const s = hist.filter((h) => h.t > from && h.t <= to && h.r[id]);
    bars.push(s.length ? (s.every((h) => h.r[id][0]) ? 1 : 0) : -1);
  }
  const day = hist.filter((h) => h.t > end - 86400 && h.r[id]);
  const pct = day.length ? (day.filter((h) => h.r[id][0]).length / day.length) * 100 : null;
  return { bars, pct };
}
const pctText = (p) => (p == null ? '-' : p >= 99.95 ? '100%' : `${p.toFixed(1)}%`);

export async function statusPanel(env) {
  let hist = await loadHist(env);
  if (!hist.length || hist.at(-1).t < now() - 600) hist = await cronStatus(env, 0, true); // 기록이 없거나 오래됐으면 지금 확인
  const last = hist.at(-1);
  const rows = SERVICES.filter(([id]) => last.r[id]).map(([id, name]) => {
    const [ok, ms] = last.r[id];
    return { id, name, ok, ms, ...summarize(hist, id) };
  });
  const bad = rows.filter((x) => !x.ok);
  const overall = bad.length ? `${bad.length}개 문제가 있어요` : '모두 정상이에요';
  const lines = rows.map((x) => `${x.ok ? '🟢' : '🔴'} **${x.name}** ${x.ok ? '온라인' : '오프라인'} · ${x.ms}ms`).join('\n');
  const foot = text(`-# 5분마다 새로 고쳐요 · 마지막 확인 ${ts(last.t, 'R')}`);
  if (env.IMG) {
    try {
      const kst = new Date((last.t + 9 * 3600) * 1000);
      const when = `${String(kst.getUTCMonth() + 1).padStart(2, '0')}.${String(kst.getUTCDate()).padStart(2, '0')} ${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')} 기준 · 5분마다 확인`;
      const r = await env.IMG.fetch('https://img/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        overall, ok: !bad.length, when, rows: rows.map((x) => ({ name: x.name, ok: x.ok, sub: `${x.ok ? '온라인' : '오프라인'}  ${x.ms}ms`, pct: pctText(x.pct), bars: x.bars })) }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      return { view: container(bad.length ? 'red' : 'mint', gallery('attachment://status.png'), text(lines), foot), files: [{ name: 'status.png', data, type: 'image/png' }] };
    } catch (err) { console.log('status img', err.message); }
  }
  return container(bad.length ? 'red' : 'mint',
    text(`## 서버 상태\n${bad.length ? '🔴' : '🟢'} ${overall}`),
    sep(),
    text(rows.map((x) => `${x.ok ? '🟢' : '🔴'} **${x.name}** ${x.ok ? '온라인' : '오프라인'} · ${x.ms}ms · 24시간 ${pctText(x.pct)}`).join('\n')),
    sep(),
    foot,
  );
}
