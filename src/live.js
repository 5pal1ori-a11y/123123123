// 자동 갱신 공개 패널: 대기현황(10분) · 재고상태(3분) · 구매랭킹(1시간)
import { img, text, sep, gallery, container, row, btn, msg, reply, ok, won, ts, now, esc, head, rows } from './ui.js';
import { getConfig, setConfig } from './store.js';
import { rest, send } from './discord.js';
import { queueData, queuePanel } from './extra.js';
import { kkPid } from './kk.js';
import { partnerPanel } from './partner.js';
import { restockPanel, restockCfg, bundleCfg, nitroCfg } from './restock.js';
import { resellerPanel } from './reseller.js';
import { tierBenefitsPanel } from './perks.js';
import { TEMPLATE_PANELS } from './template.js';
import { profitPanel } from './profit.js';
import { rankPanel as inviteRankPanel } from './invrank.js';
import { chatEventPanel } from './chatevent.js';

async function stockPanel(env, gid) {
  // 자판기와 같은 정보로 (선택장식 · 상단배너 · 부스트 · 주문 즉시 발급 상품을 각각 맞게 표시)
  const { categories, products, onSale } = await import('./vending.js');
  const cfg = await getConfig(env, gid);
  const [cats, all] = await Promise.all([categories(env, gid), products(env, gid)]);
  const prods = await onSale(env, gid, all);
  let kkFrom = null;
  if (prods.some((p) => p.kk) && env.KK_API_KEY) {
    try {
      const { decoCatalog, sellPrice } = await import('./kk.js');
      const list = await decoCatalog(env);
      if (list.length) kkFrom = Math.min(...list.map((i) => sellPrice(cfg, i.price, i.regular, i.cat)));
    } catch { kkFrom = null; }
  }
  let boostLine = null;
  if (prods.some((p) => p.boost)) {
    const { mboostCfg, boostStockInfo } = await import('./mboost.js');
    const mc = mboostCfg(cfg);
    const info = await boostStockInfo(env, mc).catch(() => null);
    // 1개월 · 3개월 각각 킹콩 재고 개수 (자동 주문이 꺼져 있으면 대리 지급이라 개수 대신 주문 가능)
    boostLine = [1, 3].filter((m) => info?.[m]?.open).map((m) => {
      const n = info[m].stock;
      return `${m}개월 ${n == null ? '**주문 가능**' : n > 0 ? `**${n.toLocaleString('ko-KR')}개**` : '~~품절~~'} · ${won(mc.prices[m])}`;
    });
  }
  const normal = prods.filter((p) => !p.kk && !p.banner && !p.boost);
  const total = normal.reduce((a, p) => a + (p.nitro ? (p.realStock || 0) + (p.nitroStock || 0) : p.auto ? p.realStock || 0 : p.stock), 0);
  const soldOut = normal.filter((p) => !p.auto && p.stock < 1).length;
  const line = (p) => {
    if (p.kk) return `> ${esc(p.name)} **${kkFrom ? `${won(kkFrom)}~` : '골라서 구매'}**`;
    if (p.banner) return `> ${esc(p.name)} **즉시 발급** · ${won(p.price)}`;
    if (p.boost) return boostLine?.length ? boostLine.map((x) => `> ${esc(p.name)} ${x}`).join('\n') : `> ${esc(p.name)} ~~품절~~`;
    if (p.nitro) { const n = (p.realStock || 0) + (p.nitroStock || 0); return `> ${esc(p.name)} ${n > 0 ? `**${n.toLocaleString('ko-KR')}개**` : '~~품절~~'} · ${won(p.price)}`; }
    if (p.auto) return `> ${esc(p.name)} ${p.realStock > 0 ? `**${p.realStock}개**` : '**주문 즉시 발급**'} · ${won(p.price)}`;
    return `> ${esc(p.name)} ${p.stock > 0 ? `**${p.stock}개**` : '~~품절~~'} · ${won(p.price)}`;
  };
  const blocks = cats.map((cat) => {
    const list = prods.filter((p) => p.category_id === cat.id);
    if (!list.length) return null;
    return text(`**${cat.emoji ? `${cat.emoji} ` : ''}${esc(cat.name)}**\n` + list.map(line).join('\n'));
  }).filter(Boolean);
  return container('blue',
    gallery(img(env, 'stock')),
    text(head('box', '재고 현황', `제품 ${prods.length}개${total ? ` · 재고 ${total}개` : ''}${soldOut ? ` · 품절 ${soldOut}` : ''}`, 2)),
    sep(),
    blocks.length ? blocks.slice(0, 15) : text('-# 등록된 제품이 없어요'),
    sep(),
    text(`-# 마지막 갱신 ${ts(now(), 'R')} · 3분마다 자동 갱신`),
    row(btn('vm:buy', '구매하기', 'cart'), btn('live:r:stock', '새로고침', 'clock')),
  );
}

const MEDAL = ['🥇', '🥈', '🥉'];
async function rankPanel(env, gid) {
  const { results } = await env.DB.prepare(`SELECT u.user_id, u.total_spent,
      (SELECT COUNT(*) FROM orders o WHERE o.guild_id = u.guild_id AND o.user_id = u.user_id) AS cnt
    FROM users u WHERE u.guild_id = ? AND u.total_spent > 0 ORDER BY u.total_spent DESC LIMIT 10`).bind(gid).all();
  const top = results.slice(0, 3).map((r, i) => `${MEDAL[i]} <@${r.user_id}> **${won(r.total_spent)}** · ${r.cnt}건`).join('\n');
  const rest10 = results.slice(3).map((r, i) => `> \`${String(i + 4).padStart(2, ' ')}\` <@${r.user_id}> **${won(r.total_spent)}** · ${r.cnt}건`).join('\n');
  return container('blue',
    gallery(img(env, 'rank')),
    text(head('crown', '구매 랭킹', '누적 구매 금액 기준 TOP 10', 2)),
    sep(),
    results.length ? [text(top), rest10 ? text(rest10) : null] : text('-# 아직 구매 기록이 없어요'),
    sep(),
    text(`-# 마지막 갱신 ${ts(now(), 'R')} · 1시간마다 자동 갱신`),
    row(btn('vm:info', '내 정보', 'user')),
  );
}

export const PANELS = {
  queue: { every: 10, label: '대기 현황', build: async (env, gid) => queuePanel(env, await queueData(env, gid)) },
  stock: { every: 3, label: '재고 현황', build: stockPanel },
  rank: { every: 60, label: '구매 랭킹', build: rankPanel },
  partner: { every: 60, label: '파트너 신청', build: partnerPanel },
  restock: { every: 3, label: '랜덤장식 입고', build: restockPanel },
  reseller: { every: 10, label: '리셀러', build: resellerPanel },
  tiers: { every: 60, label: '역할별 혜택', build: tierBenefitsPanel },
  ...TEMPLATE_PANELS,
  profit: { every: 10, label: '차액 계산기', build: profitPanel },
  irank: { every: 5, label: '초대 랭킹', build: inviteRankPanel },
  cevent: { every: 5, label: '채팅 이벤트', build: chatEventPanel },
};

const listOf = (cfg, type) => (cfg.live?.[type] || (type === 'queue' ? cfg.queuePanels : null) || []);

export async function postPanel(c, type) {
  const m = await send(c.env, c.i.channel_id, msg(await PANELS[type].build(c.env, c.gid)));
  await setConfig(c.env, c.gid, (cf) => {
    cf.live = cf.live || {};
    const cur = listOf(cf, type).filter((p) => p.channel !== m.channel_id);
    cf.live[type] = [...cur, { channel: m.channel_id, message: m.id }].slice(-5);
  });
  return reply(ok(`모두가 볼 수 있는 패널이에요 · ${PANELS[type].every >= 60 ? '1시간' : `${PANELS[type].every}분`}마다 자동 갱신`, `${PANELS[type].label} 패널을 올렸어요`));
}

export async function refreshPanels(env, gid, type, cfg) {
  cfg = cfg || await getConfig(env, gid);
  const panels = listOf(cfg, type);
  if (!panels.length) return;
  const view = msg(await PANELS[type].build(env, gid));
  const alive = [];
  for (const p of panels) {
    try {
      await rest(env, 'PATCH', `/channels/${p.channel}/messages/${p.message}`, view);
      alive.push(p);
    } catch (err) {
      if (err.status !== 404 && err.status !== 403) alive.push(p); // 삭제된 패널만 목록에서 제거
    }
  }
  if (alive.length !== panels.length) {
    await setConfig(env, gid, (cf) => { cf.live = cf.live || {}; cf.live[type] = alive; });
  }
}
export const refreshQueuePanels = (env, gid) => refreshPanels(env, gid, 'queue');

// 크론(1분마다): 주기가 된 패널만 갱신
export async function cronPanels(env, minute) {
  const due = Object.entries(PANELS).filter(([, p]) => minute % p.every === 0).map(([t]) => t);
  if (!due.length) return;
  const { results } = await env.DB.prepare('SELECT guild_id FROM guild_config').all();
  for (const { guild_id: gid } of results) {
    const cfg = await getConfig(env, gid);
    for (const t of due) {
      if (listOf(cfg, t).length) await refreshPanels(env, gid, t, cfg).catch((err) => console.log('panel', t, err.message));
    }
  }
}

// 새로고침 버튼 (누른 패널만 즉시 갱신)
export async function handleLive(c) {
  const [, act, type] = c.args;
  if (act === 'r' && PANELS[type]) {
    return { type: 7, data: msg(await PANELS[type].build(c.env, c.gid)) };
  }
  return null;
}
