// 구매 로그를 이미지로 (aplus-deco-img Worker · 서비스 바인딩 IMG) · 이미지를 못 만들면 원래 글자 로그로
import { container, gallery, text, ts, now } from './ui.js';
import { sendLog } from './store.js';
import { send } from './discord.js';
import { msg } from './ui.js';

const nameOf = (u) => u?.global_name || u?.username || u?.id || '-';
const won = (n) => `${Number(n || 0).toLocaleString('ko-KR')}원`;

// d: { user, product, qty, total, source, oid, tail } · fallback: 글자 로그 컴포넌트
export async function purchaseLog(env, cfg, d, fallback) {
  const ch = cfg.logs?.purchase;
  if (!ch) return null;
  if (env.IMG) {
    try {
      const r = await env.IMG.fetch('https://img/purchase-log', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        product: d.product, qty: `${d.qty || 1}개`, total: won(d.total), source: d.source || '디스코드', user: nameOf(d.user), order: `#${d.oid}` }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      return await send(env, ch, msg(container('mint',
        gallery('attachment://purchase.png'),
        text(`-# <@${d.user?.id}> · 구매 로그 · ${d.source || '디스코드'} · 주문 #${d.oid} · ${ts(now())}${d.tail || ''}`),
      ), { parse: [] }), [{ name: 'purchase.png', data, type: 'image/png' }]);
    } catch (err) { console.log('purchase img log', err.message); }
  }
  return sendLog(env, cfg, 'purchase', fallback);
}

// 후기 로그 이미지 (따옴표형) · d: { user, stars, content, product, source } · 이미지를 못 만들면 fallback 글자 로그
export async function reviewLog(env, cfg, d, fallback) {
  const ch = cfg.logs?.review;
  if (!ch) return null;
  if (env.IMG) {
    try {
      const u = d.user || {};
      const avatar = u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128` : null;
      const day = new Date((now() + 9 * 3600) * 1000).toISOString().slice(0, 10).replace(/-/g, '.');
      const r = await env.IMG.fetch('https://img/review', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        stars: d.stars, text: d.content, name: nameOf(u), product: d.product, date: day, avatar }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      return await send(env, ch, msg(container('pink',
        gallery('attachment://review.png'),
        text(`-# 후기 로그 · ${d.source ? `${d.source} · ` : ''}<@${u.id}> · ${'★'.repeat(d.stars)}${'☆'.repeat(5 - d.stars)} · ${ts(now(), 'D')}`),
      ), { parse: [] }), [{ name: 'review.png', data, type: 'image/png' }]);
    } catch (err) { console.log('review img log', err.message); }
  }
  return sendLog(env, cfg, 'review', fallback);
}
