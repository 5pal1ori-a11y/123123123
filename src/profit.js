// /차액계산기 — 오늘 · 어제 판매 차액(매출 − 킹콩 원가) 공개 패널 (10분마다 갱신) + 직접 계산기
// 원가 기록: 선택장식 · 선물(킹콩 주문 금액), 랜덤장식 · 랜덤번들 자동 구매(받은 만큼), 미리 입고한 재고(입고 단가)
// 기록이 없는 예전 주문은 추정(선택장식 = 판매가 − 마진, 랜덤장식 = 지금 공급가, 랜덤번들 = 최대 공급가)
import { text, sep, container, row, btn, input, modal, reply, fail, won, ts, now, e, head, rows } from './ui.js';
import { getConfig } from './store.js';

const KST = 9 * 3600;
const dayStart = (offset = 0) => Math.floor((now() + KST) / 86400 + offset) * 86400 - KST;

// 원가 기록 (주문 단위 · 누적)
export const recordOrderCost = (env, gid, orderId, cost, refund = 0) =>
  env.DB.prepare(`INSERT INTO order_costs (order_id, guild_id, cost, refund, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(order_id) DO UPDATE SET cost = cost + excluded.cost, refund = refund + excluded.refund`)
    .bind(orderId, gid, Math.max(0, Math.round(cost)), Math.max(0, Math.round(refund)), now()).run();
// 미리 입고한 재고 한 개의 원가
export const recordStockCosts = (env, pid, codes, unit) => env.DB.batch(codes.map((c) =>
  env.DB.prepare('INSERT OR IGNORE INTO stock_costs (stock_id, cost) SELECT id, ? FROM stock WHERE product_id = ? AND content = ? AND order_id IS NULL').bind(Math.round(unit), pid, c)));

export async function daySummary(env, gid, from, to) {
  const cfg = await getConfig(env, gid);
  const { markup, kkPid } = await import('./kk.js');
  const { restockCfg, bundleCfg, supplyCost } = await import('./restock.js');
  const kid = kkPid(cfg), rid = restockCfg(cfg).productId, bid = bundleCfg(cfg).productId;
  const { results } = await env.DB.prepare(`
    SELECT o.id, o.product_id, o.qty, o.total, oc.cost AS oc, oc.refund AS rf,
      (SELECT SUM(sc.cost) FROM stock s JOIN stock_costs sc ON sc.stock_id = s.id WHERE s.order_id = o.id) AS sc
    FROM orders o LEFT JOIN order_costs oc ON oc.order_id = o.id
    WHERE o.guild_id = ? AND o.created_at >= ? AND o.created_at < ?
      AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.order_id = o.id)`).bind(gid, from, to).all();
  let sales = 0, cost = 0, gift = 0, orders = 0, est = 0, unknown = 0;
  let sup = null;
  for (const o of results) {
    const known = o.oc != null || o.sc != null;
    let c = (o.oc || 0) + (o.sc || 0);
    if (!known) { // 예전 주문 추정
      if (o.product_id === kid && o.total > 0) { c = Math.max(0, o.total - markup(cfg) * o.qty); est++; }
      else if (o.product_id && o.product_id === rid) { sup ??= await supplyCost(env, gid).catch(() => restockCfg(cfg).cost); c = sup * o.qty; est++; }
      else if (o.product_id && o.product_id === bid) { c = bundleCfg(cfg).cost * o.qty; est++; }
      else if (o.total > 0) unknown++;
    }
    if (o.total === 0) { gift += c; continue; } // 초대 보상 · 랜덤박스 같은 무료 지급
    sales += o.total - (o.rf || 0);
    cost += c;
    orders++;
  }
  return { sales, cost, diff: sales - cost, gift, orders, est, unknown };
}

const pct = (a, b) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const delta = (a, b) => (a === b ? '어제와 같아요' : `어제보다 ${a > b ? '▲' : '▼'} ${won(Math.abs(a - b))}`);

export async function profitPanel(env, gid) {
  const [t, y] = await Promise.all([daySummary(env, gid, dayStart(0), dayStart(1)), daySummary(env, gid, dayStart(-1), dayStart(0))]);
  const block = (label, s) => text(`### ${label}\n${rows([
    ['매출', won(s.sales)], ['원가', won(s.cost)], ['차액', `${won(s.diff)} (${pct(s.diff, s.sales)})`], ['주문', `${s.orders}건`],
    s.gift ? ['이벤트 지급', `-${won(s.gift)}`] : null,
  ])}`);
  const notes = [t.est + y.est ? `≈ 원가 기록 전 주문 ${t.est + y.est}건은 추정치예요` : null, t.unknown + y.unknown ? `원가를 모르는 직접 등록 상품 ${t.unknown + y.unknown}건은 원가 0원으로 계산했어요` : null].filter(Boolean);
  return container('blue',
    text(head('coin', '차액 계산기', '판매가 − 킹콩 원가 = 차액', 2)),
    sep(),
    block(`${e('star')} 오늘`, t),
    text(`-# ${delta(t.diff, y.diff)}`),
    sep(),
    block(`${e('clock')} 어제`, y),
    sep(),
    text(`-# 한국 시간 0시 기준 · 환불된 주문 제외 · 10분마다 갱신 · ${ts(now(), 'R')}${notes.length ? `\n-# ${notes.join(' · ')}` : ''}`),
    row(btn('pf:calc', '직접 계산하기', 'coin', { style: 1 }), btn('live:r:profit', '새로고침', 'clock')),
  );
}

export async function handleProfit(c) {
  const [, act] = c.args;
  if (act === 'calc') {
    return modal('pf:m', '차액 계산기',
      input('price', '판매가 (원)', { placeholder: '예) 4500', max: 9 }),
      input('cost', '원가 (원)', { placeholder: '예) 3900', max: 9 }),
      input('qty', '수량 (개)', { value: '1', max: 5, required: false }));
  }
  if (act === 'm') {
    const num = (v) => parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
    const price = num(c.fields.price), cost = num(c.fields.cost), qty = num(c.fields.qty) || 1;
    if (!(price >= 0) || !(cost >= 0) || !(qty >= 1 && qty <= 100000)) return reply(fail('숫자로 입력해주세요'));
    const diff = (price - cost) * qty;
    return reply(container(diff >= 0 ? 'mint' : 'red',
      text(head('coin', '계산 결과')),
      text(rows([['판매가', `${won(price)} × ${qty}개 = ${won(price * qty)}`], ['원가', `${won(cost)} × ${qty}개 = ${won(cost * qty)}`], ['차액', `${won(diff)}${price > 0 ? ` (${pct(price - cost, price)})` : ''}`]])),
    ));
  }
  return null;
}
