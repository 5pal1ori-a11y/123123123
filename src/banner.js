// 상단배너: 자판기에서 구매 → DM으로 등록(이모지 · 서버명) → 정해진 카테고리에 채널 생성
// 30일권은 만료 7 · 3 · 1일 전 DM 알림 후 자동 삭제, 영구는 유지
import {
  text, sep, container, gallery, row, btn, select, channelSelect, input, modal, reply, update, msg, fail, won, ts, now, esc, head, rows,
} from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { rest, send, sendDM } from './discord.js';

const DAY = 86400;
const BDEF = { category: null, prefix: '┃', price30: 10000, pricePerm: 50000, products: {}, vendCat: null };
export const bannerCfg = (cfg) => ({ ...BDEF, ...(cfg.banner || {}), products: { ...(cfg.banner?.products || {}) } });
// 채널 보기 · 메시지 보내기 · 링크 첨부 · 파일 첨부 · 기록 보기 · @everyone 멘션 · 외부 이모지 · 반응
export const OWNER_ALLOW = String((1 << 10) | (1 << 11) | (1 << 14) | (1 << 15) | (1 << 16) | (1 << 17) | (1 << 18) | (1 << 6));
const label = (days) => (days ? `${days}일` : '영구');

// 제품 → 기간 (30 / 0=영구 / null=배너 아님)
export function bannerDays(cfg, pid) {
  const p = bannerCfg(cfg).products;
  if (pid && pid === p.d30) return 30;
  if (pid && pid === p.perm) return 0;
  return null;
}

// 자판기에 '상단배너' 카테고리와 30일 · 영구 제품을 만들고 가격을 맞춰요
export async function ensureBannerProducts(env, gid) {
  const cfg = await getConfig(env, gid);
  const b = bannerCfg(cfg);
  let cat = b.vendCat && await env.DB.prepare('SELECT id FROM categories WHERE id = ? AND guild_id = ?').bind(b.vendCat, gid).first();
  if (!cat) cat = await env.DB.prepare("SELECT id FROM categories WHERE guild_id = ? AND name = '상단배너'").bind(gid).first();
  if (!cat) {
    cat = await env.DB.prepare('INSERT INTO categories (guild_id, name, emoji, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, '상단배너', null, '서버 상단에 내 홍보 채널을 만들어요', now()).first();
  }
  const make = async (key, name, price, desc) => {
    const cur = b.products[key] && await env.DB.prepare('SELECT id FROM products WHERE id = ? AND guild_id = ?').bind(b.products[key], gid).first();
    if (cur) {
      await env.DB.prepare('UPDATE products SET price = ? WHERE id = ?').bind(price, cur.id).run();
      return cur.id;
    }
    const p = await env.DB.prepare('INSERT INTO products (guild_id, category_id, name, price, description, image, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(gid, cat.id, name, price, desc, null, now()).first();
    return p.id;
  };
  const d30 = await make('d30', '상단배너 30일', b.price30, '구매 후 DM에서 이모지와 서버명을 정하면 내 채널이 생겨요. 30일 뒤 자동 삭제 (7 · 3 · 1일 전 알림)');
  const perm = await make('perm', '상단배너 영구', b.pricePerm, '구매 후 DM에서 이모지와 서버명을 정하면 내 채널이 영구로 생겨요');
  return setConfig(env, gid, (cf) => { cf.banner = { ...bannerCfg(cf), vendCat: cat.id, products: { d30, perm } }; });
}

// 결제 직후 배너 발급 기록
export async function issueBanner(env, gid, uid, orderId, days) {
  const r = await env.DB.prepare(`INSERT INTO banners (guild_id, user_id, order_id, days, status, created_at) VALUES (?, ?, ?, ?, 'unclaimed', ?) RETURNING id`)
    .bind(gid, uid, orderId, days, now()).first();
  return r.id;
}

export async function bannerIssuedView(env, gid, id) {
  const b = await env.DB.prepare('SELECT * FROM banners WHERE id = ?').bind(id).first();
  const active30 = b.days ? await env.DB.prepare(`SELECT * FROM banners WHERE guild_id = ? AND user_id = ? AND status = 'active' AND days > 0 ORDER BY expires_at LIMIT 1`).bind(gid, b.user_id).first() : null;
  return container('mint',
    text(head('gift', '상단배너 구매 완료', `상단배너 ${label(b.days)}`)),
    sep(),
    text('아래 **상단배너 등록하기**를 눌러 채널에 쓸 이모지와 서버명을 정해주세요.\n-# 등록한 순간부터 기간이 시작돼요'),
    active30 ? text(`-# 사용 중인 배너 <#${active30.channel_id}>(${ts(active30.expires_at, 'D')} 만료)에 30일을 더할 수도 있어요`) : null,
    row(
      btn(`bn:reg:${gid}:${id}`, '상단배너 등록하기', 'edit', { style: 3 }),
      active30 ? btn(`bn:ext:${gid}:${id}:${active30.id}`, '기존 배너 30일 연장', 'clock') : null,
    ),
  );
}

/* ───────────── 등록 · 연장 ───────────── */
const mine = (env, gid, id, uid) => env.DB.prepare('SELECT * FROM banners WHERE id = ? AND guild_id = ? AND user_id = ?').bind(id, gid, uid).first();

export const validEmoji = (emoji) => !!emoji && emoji.length <= 8 && !/[<:a-z0-9]/i.test(emoji);

// 배너 채널 만들기 (상단배너 · 파트너 공통): 이모지 + 접두사 + 서버명, 카테고리 권한 동기화 + 주인 권한
export async function createBannerChannel(env, gid, bc, uid, emoji, name, why) {
  const cat = await rest(env, 'GET', `/channels/${bc.category}`);
  const sync = (cat.permission_overwrites || []).filter((o) => o.id !== uid).map(({ id: oid, type, allow, deny }) => ({ id: oid, type, allow, deny }));
  return rest(env, 'POST', `/guilds/${gid}/channels`, {
    name: `${emoji}${bc.prefix}${name}`.slice(0, 100), type: 0, parent_id: bc.category,
    permission_overwrites: [...sync, { id: uid, type: 1, allow: OWNER_ALLOW, deny: '0' }],
  }, { reason: `${why} · ${uid}` });
}

export function cleanName(s) {
  return String(s || '').trim().replace(/\s+/g, '-').replace(/[#@`:<>\\/]/g, '').slice(0, 30);
}

async function register(c, gid, id) {
  const { env } = c;
  const f = c.fields;
  const emoji = String(f.emoji || '').trim().replace(/\s/g, '');
  const name = cleanName(f.name);
  if (!validEmoji(emoji)) return msg(fail('이모지는 기본 이모지 1개로 입력해주세요 (서버 이모지는 채널 이름에 쓸 수 없어요)'));
  if (name.length < 1) return msg(fail('서버명을 입력해주세요'));
  const claim = await env.DB.prepare("UPDATE banners SET status = 'creating' WHERE id = ? AND guild_id = ? AND user_id = ? AND status = 'unclaimed'").bind(id, gid, c.uid).run();
  if (claim.meta.changes !== 1) return msg(fail('이미 등록했거나 사용할 수 없는 배너예요'));
  const b = await env.DB.prepare('SELECT * FROM banners WHERE id = ?').bind(id).first();
  const cfg = await getConfig(env, gid);
  const bc = bannerCfg(cfg);
  const revert = () => env.DB.prepare("UPDATE banners SET status = 'unclaimed' WHERE id = ?").bind(id).run();
  if (!bc.category) { await revert(); return msg(fail('관리자가 아직 배너 카테고리를 정하지 않았어요. 잠시 후 다시 눌러주세요')); }
  let ch;
  try {
    ch = await createBannerChannel(env, gid, bc, c.uid, emoji, name, '상단배너');
  } catch (err) {
    await revert();
    console.log('banner create', err.message);
    return msg(fail('채널을 만들지 못했어요. 관리자에게 봇의 채널 관리 권한을 확인해달라고 해주세요'));
  }
  const exp = b.days ? now() + b.days * DAY : null;
  await env.DB.prepare("UPDATE banners SET status = 'active', channel_id = ?, name = ?, emoji = ?, activated_at = ?, expires_at = ?, notified = 0 WHERE id = ?")
    .bind(ch.id, name, emoji, now(), exp, id).run();
  await send(env, ch.id, msg(container('blue',
    text(`${head('gift', '상단배너', esc(`${emoji} ${name}`))}\n<@${c.uid}> 님의 채널이에요`),
    text(rows([['기간', exp ? `${ts(exp, 'D')}까지 (${ts(exp, 'R')})` : '영구'], ['권한', '메시지 · @everyone · 링크 · 외부 이모지']])),
  ), { users: [c.uid] })).catch(() => {});
  await adminLog(env, cfg, null, '상단배너 생성', `<#${ch.id}> · <@${c.uid}> · ${label(b.days)}${exp ? ` · ${ts(exp, 'D')} 만료` : ''}`).catch(() => {});
  return msg(container('mint',
    text(head('check', '상단배너가 만들어졌어요', `<#${ch.id}>`)),
    text(rows([['채널', `<#${ch.id}>`], ['기간', exp ? `${ts(exp, 'D')}까지` : '영구']])),
    exp ? text('-# 만료 7일 · 3일 · 1일 전에 DM으로 알려드려요') : null,
  ));
}

async function extend(c, gid, newId, oldId) {
  const { env } = c;
  const nb = await mine(env, gid, newId, c.uid), ob = await mine(env, gid, oldId, c.uid);
  if (!nb || nb.status !== 'unclaimed' || !nb.days) return update(fail('이미 사용했거나 연장할 수 없는 배너예요'));
  if (!ob || ob.status !== 'active' || !ob.days) return update(fail('연장할 배너를 찾을 수 없어요'));
  const claim = await env.DB.prepare("UPDATE banners SET status = 'merged', activated_at = ? WHERE id = ? AND status = 'unclaimed'").bind(now(), newId).run();
  if (claim.meta.changes !== 1) return update(fail('이미 사용한 배너예요'));
  const exp = Math.max(ob.expires_at, now()) + nb.days * DAY;
  await env.DB.prepare('UPDATE banners SET expires_at = ?, notified = 0 WHERE id = ?').bind(exp, oldId).run();
  await adminLog(env, await getConfig(env, gid), null, '상단배너 연장', `<#${ob.channel_id}> · <@${c.uid}> · ${ts(exp, 'D')}까지`).catch(() => {});
  return update(container('mint', text(head('check', '상단배너를 연장했어요', `<#${ob.channel_id}>`)), text(rows([['새 만료일', `${ts(exp, 'D')} (${ts(exp, 'R')})`]]))));
}

/* ───────────── 크론: 만료 알림 · 삭제 ───────────── */
export async function cronBanners(env) {
  const { results } = await env.DB.prepare("SELECT * FROM banners WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ? ORDER BY expires_at LIMIT 30")
    .bind(now() + 7 * DAY).all();
  for (const b of results) {
    const left = b.expires_at - now();
    if (left <= 0) {
      await rest(env, 'DELETE', `/channels/${b.channel_id}`, undefined, { reason: '상단배너 만료' }).catch((err) => { if (err.status !== 404) throw err; });
      await env.DB.prepare("UPDATE banners SET status = 'expired' WHERE id = ?").bind(b.id).run();
      await sendDM(env, b.user_id, msg(container('red',
        text(head('clock', '상단배너가 만료됐어요', esc(`${b.emoji} ${b.name}`))),
        text('-# 기간이 끝나 채널이 삭제됐어요. 자판기에서 다시 구매할 수 있어요'),
      ))).catch(() => {});
      await adminLog(env, await getConfig(env, b.guild_id), null, '상단배너 만료 · 삭제', `<@${b.user_id}> · ${esc(`${b.emoji} ${b.name}`)}`).catch(() => {});
      continue;
    }
    const stage = left <= DAY ? 4 : left <= 3 * DAY ? 2 : 1;
    if ((b.notified & stage) === stage) continue;
    const days = Math.ceil(left / DAY);
    const view = msg(container('butter',
      text(head('bell', `상단배너 만료 ${days}일 전`, esc(`${b.emoji} ${b.name}`))),
      text(rows([['채널', `<#${b.channel_id}>`], ['만료', `${ts(b.expires_at, 'f')} (${ts(b.expires_at, 'R')})`]])),
      text('-# 자판기에서 **상단배너 30일**을 구매하면 이 배너에 30일을 더할 수 있어요'),
    ));
    let sent = true;
    await sendDM(env, b.user_id, view).catch(() => { sent = false; });
    if (!sent) await send(env, b.channel_id, { ...view, allowed_mentions: { users: [b.user_id] } }).catch(() => {});
    const bits = stage === 4 ? 7 : stage === 2 ? 3 : 1; // 늦게 확인돼도 앞 단계 알림은 건너뛰기
    await env.DB.prepare('UPDATE banners SET notified = notified | ? WHERE id = ?').bind(bits, b.id).run();
  }
}

/* ───────────── 관리자: /상단배너 ───────────── */
async function settingsView(c, asUpdate, note) {
  const cfg = await getConfig(c.env, c.gid);
  const b = bannerCfg(cfg);
  const { results: act } = await c.env.DB.prepare("SELECT * FROM banners WHERE guild_id = ? AND status = 'active' ORDER BY id DESC LIMIT 10").bind(c.gid).all();
  const wait = (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM banners WHERE guild_id = ? AND status = 'unclaimed'").bind(c.gid).first()).n;
  const view = container('sky',
    text(head('gift', '상단배너 설정', '자판기 → 상단배너 카테고리에서 판매돼요')),
    sep(),
    text(rows([
      ['배너 카테고리', b.category ? `<#${b.category}>` : '**미설정** · 아래에서 골라주세요'],
      ['채널 이름', `\`🎀${b.prefix}서버명\` (이모지 · 접두사 · 서버명)`],
      ['가격', `30일 ${won(b.price30)} · 영구 ${won(b.pricePerm)}`],
      ['자판기 제품', b.products.d30 ? `#${b.products.d30} · #${b.products.perm}` : '미등록'],
      ['현황', `사용 중 ${act.length}개 · 등록 대기 ${wait}개`],
    ])),
    act.length ? text('**사용 중인 배너**\n' + act.map((x) => `-# <#${x.channel_id}> · <@${x.user_id}> · ${x.expires_at ? `${ts(x.expires_at, 'R')} 만료` : '영구'}`).join('\n')) : null,
    text('-# 새 채널은 카테고리 권한을 그대로 따르고, 구매자에게 채널 보기 · 메시지 · @everyone · 링크 · 외부 이모지 권한을 줘요'),
    note ? text(`-# ${note}`) : null,
    row(channelSelect('bns:cat', '배너를 만들 디스코드 카테고리', b.category, [4])),
    act.length ? row(select('bns:del', '배너 삭제 (환불 없음)', act.map((x) => ({ label: `${x.emoji || ''} ${x.name || ''}`.trim().slice(0, 100) || `#${x.id}`, value: x.id, emoji: 'trash', description: x.expires_at ? '30일권' : '영구' })))) : null,
    row(btn('bns:edit', '접두사 · 가격 변경', 'edit'), btn('vs:home', '자판기설정', 'back')),
  );
  return asUpdate ? update(view) : reply(view);
}

// /상단배너 패널: 지금 가격 이미지 (자판기 제품 가격 그대로 · 이미지 서버 IMG) + 구매 버튼 · 못 그리면 글자로
export async function bannerPanel(env, gid) {
  let b = bannerCfg(await getConfig(env, gid));
  if (!b.products.d30 || !b.products.perm) b = bannerCfg(await ensureBannerProducts(env, gid)); // 처음이면 자판기 제품부터 만들어요
  const price = async (id) => (id ? (await env.DB.prepare('SELECT price FROM products WHERE id = ? AND guild_id = ?').bind(id, gid).first())?.price ?? null : null);
  const p30 = await price(b.products.d30), pp = await price(b.products.perm);
  const buy = row(
    p30 != null ? btn(`bnp:buy:${b.products.d30}`, '30일 구매', 'cart') : null,
    pp != null ? btn(`bnp:buy:${b.products.perm}`, '영구 구매', 'cart') : null,
  );
  const btns = buy.components.length ? buy : null;
  if (env.IMG) {
    try {
      const r = await env.IMG.fetch('https://img/banner-price', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ p30: p30 != null ? won(p30) : null, perm: pp != null ? won(pp) : null }) });
      if (!r.ok) throw new Error(`img ${r.status}`);
      const data = new Uint8Array(await r.arrayBuffer());
      return { view: container('sky', gallery('attachment://banner.png'), btns), files: [{ name: 'banner.png', data, type: 'image/png' }] };
    } catch (err) { console.log('banner price img', err.message); }
  }
  return { view: container('sky', text(head('gift', '상단배너', '서버 맨 위에 내 홍보 채널을 만들어요')), sep(), text(rows([['30일', p30 != null ? won(p30) : '판매 안 함'], ['영구', pp != null ? won(pp) : '판매 안 함']])), btns) };
}

const int = (v) => parseInt(String(v ?? '').replace(/[,\s원]/g, ''), 10);

export async function handleBanner(c) {
  const [ns, act, a1, a2, a3] = c.args;
  const { env } = c;
  if (ns === 'bnp' && act === 'buy') { // 공개 가격 카드의 구매 버튼: 누른 사람에게만 보이는 새 구매 창 (공개 카드는 그대로)
    const { handleVending } = await import('./vending.js');
    const r = await handleVending({ ...c, args: ['buy', 'prod', a1] });
    return r?.type === 7 ? { type: 4, data: { ...r.data, flags: (r.data.flags || 0) | 64 } } : r;
  }
  if (ns === 'bn') { // DM에서도 동작 (gid는 버튼에 포함)
    const gid = a1, id = int(a2);
    if (act === 'reg') {
      const b = await mine(env, gid, id, c.uid);
      if (!b || b.status !== 'unclaimed') return reply(fail('이미 등록했거나 사용할 수 없는 배너예요'));
      return modal(`bn:m:${gid}:${id}`, `상단배너 등록 (${label(b.days)})`,
        input('emoji', '이모지', { max: 8, placeholder: '예) 🍓', description: '채널 이름 맨 앞에 붙어요 · 기본 이모지 1개' }),
        input('name', '서버명', { max: 30, placeholder: '예) 딸기상점', description: '접두사 뒤에 붙어요 · 띄어쓰기는 - 로 바뀌어요' }));
    }
    if (act === 'm') return c.defer(() => register(c, gid, id));
    if (act === 'ext') return extend(c, gid, id, int(a3));
  }
  if (ns === 'bns') {
    if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
    const gid = c.gid;
    if (act === 'home') { await ensureBannerProducts(env, gid); return settingsView(c, true); }
    if (act === 'cat') {
      const v = c.values?.[0] || null;
      const cfg = await setConfig(env, gid, (cf) => { cf.banner = { ...bannerCfg(cf), category: v }; });
      await adminLog(env, cfg, c.uid, '상단배너 카테고리 변경', v ? `<#${v}>` : '해제');
      return settingsView(c, true);
    }
    if (act === 'edit') {
      const b = bannerCfg(await getConfig(env, gid));
      return modal('bns:m', '상단배너 설정',
        input('prefix', '채널 접두사', { value: b.prefix, max: 10, required: false, placeholder: '예) ┃ 또는 📢・' }),
        input('p30', '30일 가격 (원)', { value: b.price30, max: 9 }),
        input('perm', '영구 가격 (원)', { value: b.pricePerm, max: 9 }));
    }
    if (act === 'm') {
      const p30 = int(c.fields.p30), perm = int(c.fields.perm);
      if (!(p30 >= 0) || !(perm >= 0)) return update(fail('가격은 숫자로 입력해주세요'));
      const prefix = String(c.fields.prefix || '').trim().slice(0, 10);
      await setConfig(env, gid, (cf) => { cf.banner = { ...bannerCfg(cf), prefix, price30: p30, pricePerm: perm }; });
      const cfg = await ensureBannerProducts(env, gid);
      await adminLog(env, cfg, c.uid, '상단배너 설정 변경', `접두사 \`${prefix || '없음'}\` · 30일 ${won(p30)} · 영구 ${won(perm)}`);
      c.ctx?.waitUntil?.(import('./live.js').then((m) => m.refreshPanels(env, gid, 'banner', cfg)).catch(() => {})); // 올려둔 가격 패널도 바로 갱신
      return settingsView(c, true, '저장했어요 · 자판기 가격도 바뀌었어요');
    }
    if (act === 'del') {
      const id = int(c.values?.[0]);
      const b = await env.DB.prepare("SELECT * FROM banners WHERE id = ? AND guild_id = ? AND status = 'active'").bind(id, gid).first();
      if (b) {
        await rest(env, 'DELETE', `/channels/${b.channel_id}`, undefined, { reason: '상단배너 관리자 삭제' }).catch(() => {});
        await env.DB.prepare("UPDATE banners SET status = 'deleted' WHERE id = ?").bind(id).run();
        await adminLog(env, await getConfig(env, gid), c.uid, '상단배너 삭제', `<@${b.user_id}> · ${esc(`${b.emoji} ${b.name}`)}`);
      }
      return settingsView(c, true, b ? '삭제했어요' : '이미 없는 배너예요');
    }
  }
  return null;
}

