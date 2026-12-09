// 후기 저장 · 모아보기 (웹 상점 상품별 별점 · 후기 목록)
import { now, esc } from './ui.js';
import { aiJSON, aiText } from './aikit.js';
import { getConfig, adminLog } from './store.js';

// 이름 가리기: "데코유저" → "데코**"
export const maskName = (n) => {
  const s = String(n || '익명').trim();
  if (s.length <= 1) return s + '*';
  return s.slice(0, Math.ceil(s.length / 2)) + '*'.repeat(Math.min(3, Math.floor(s.length / 2)));
};

// AI 검사: 욕설 · 광고 · 개인정보 · 의미 없는 글이면 숨김 (AI가 없거나 실패하면 그대로 공개)
export async function moderate(env, content) {
  if (!env.AI) return { ok: true };
  try {
    const v = await aiJSON(env, [
      { role: 'system', content: '너는 쇼핑몰 후기 검수자야. JSON으로만 답해.' },
      { role: 'user', content: `다음 구매 후기를 공개해도 되는지 판단해. 숨길 기준: 욕설 · 비하 · 혐오, 광고 · 다른 상점 홍보 · 링크, 전화번호 · 계좌 등 개인정보, 의미 없는 글자 반복. 짧거나 불만이 있는 정상 후기는 공개해.\n답 형식: {"ok": true 또는 false, "reason": "숨기는 이유 한국어 짧게"}\n후기: «${String(content).slice(0, 500)}»` },
    ], { max: 120 });
    return { ok: v.ok !== false, reason: String(v.reason || '').slice(0, 80) };
  } catch { return { ok: true }; }
}

export async function saveReview(env, gid, order, uid, stars, content) {
  const mod = await moderate(env, content);
  await env.DB.prepare('INSERT OR IGNORE INTO reviews (guild_id, order_id, user_id, product_id, product_name, stars, content, hidden, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(gid, order.id, uid, order.product_id ?? null, order.product_name, stars, content, mod.ok ? 0 : 1, now()).run();
  if (!mod.ok) {
    await env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)").bind(`rvflag:${order.id}`, mod.reason || 'AI 검수').run().catch(() => {});
    await adminLog(env, await getConfig(env, gid), null, '후기 자동 숨김 (AI)', `<@${uid}> · ${esc(order.product_name)}\n> ${esc(String(content).slice(0, 200))}\n-# ${esc(mod.reason || '')} · 웹 관리자 → 후기 관리에서 다시 표시할 수 있어요`).catch(() => {});
  }
  return mod;
}

// 상품별 후기 한 줄 요약 (후기 3개 이상 · 새 후기가 생기면 다시 만들기)
export async function reviewSummary(env, gid, pid) {
  if (!env.AI || !pid) return null;
  const { results } = await env.DB.prepare('SELECT stars, content FROM reviews WHERE guild_id = ? AND product_id = ? AND hidden = 0 ORDER BY id DESC LIMIT 30').bind(gid, pid).all();
  if (results.length < 3) return null;
  const k = `rvsum:${gid}:${pid}`;
  const hit = await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first();
  const cur = hit ? JSON.parse(hit.v) : null;
  if (cur && cur.n === results.length) return cur.text;
  try {
    const t = await aiText(env, [
      { role: 'system', content: '너는 쇼핑몰 후기를 요약하는 도우미야. 한국어로, 손님들이 공통으로 말한 장점과 단점을 40자 이내 한 줄로만 써. 따옴표 · 이모지 · 존댓말 어미 없이 "빠른 전달 · 링크 정상 작동" 같은 형태로.' },
      { role: 'user', content: results.map((r) => `${r.stars}점: ${String(r.content).slice(0, 200)}`).join('\n') },
    ], { max: 80, temp: 0.2 });
    const text = t.replace(/["'“”]/g, '').split('\n')[0].slice(0, 60).trim();
    if (!text) return cur?.text || null;
    await env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(k, JSON.stringify({ n: results.length, text })).run();
    return text;
  } catch { return cur?.text || null; }
}

// 상품별 평균 별점 · 개수
export async function ratings(env, gid) {
  const { results } = await env.DB.prepare('SELECT product_id, AVG(stars) AS avg, COUNT(*) AS n FROM reviews WHERE guild_id = ? AND hidden = 0 AND product_id IS NOT NULL GROUP BY product_id').bind(gid).all();
  return new Map(results.map((r) => [r.product_id, { avg: Math.round(r.avg * 10) / 10, count: r.n }]));
}

// 웹 구매 후기 페이지: 전체 평균 · 별점 분포 · 정렬 · 더보기
const RV_SORT = { new: 'r.id DESC', high: 'r.stars DESC, r.id DESC', low: 'r.stars ASC, r.id DESC' };
export async function allReviews(env, gid, { sort = 'new', offset = 0, limit = 20 } = {}) {
  const { results: dist } = await env.DB.prepare('SELECT stars, COUNT(*) AS n FROM reviews WHERE guild_id = ? AND hidden = 0 GROUP BY stars').bind(gid).all();
  const by = new Map(dist.map((d) => [d.stars, d.n]));
  const count = dist.reduce((a, d) => a + d.n, 0);
  const avg = count ? Math.round((dist.reduce((a, d) => a + d.stars * d.n, 0) / count) * 10) / 10 : 0;
  const { results } = await env.DB.prepare(`SELECT r.id, r.stars, r.content, r.created_at, r.product_id, r.product_name, p.name AS uname, pr.image AS pimage
    FROM reviews r LEFT JOIN profiles p ON p.user_id = r.user_id LEFT JOIN products pr ON pr.id = r.product_id
    WHERE r.guild_id = ? AND r.hidden = 0 ORDER BY ${RV_SORT[sort] || RV_SORT.new} LIMIT ? OFFSET ?`).bind(gid, limit, offset).all();
  return {
    summary: { avg, count, dist: [5, 4, 3, 2, 1].map((k) => by.get(k) || 0) },
    total: count,
    reviews: results.map((r) => ({ id: r.id, stars: r.stars, content: r.content, createdAt: r.created_at, product: r.product_name, productId: r.product_id ?? null, productImage: r.pimage || '', name: maskName(r.uname) })),
  };
}

export async function listReviews(env, gid, pid, limit = 20) {
  const { results } = await env.DB.prepare(`SELECT r.id, r.stars, r.content, r.created_at, r.product_name, p.name AS uname
    FROM reviews r LEFT JOIN profiles p ON p.user_id = r.user_id
    WHERE r.guild_id = ? AND r.hidden = 0 ${pid ? 'AND r.product_id = ?' : ''} ORDER BY r.id DESC LIMIT ?`).bind(...(pid ? [gid, pid, limit] : [gid, limit])).all();
  return results.map((r) => ({ id: r.id, stars: r.stars, content: r.content, createdAt: r.created_at, product: r.product_name, name: maskName(r.uname) }));
}
