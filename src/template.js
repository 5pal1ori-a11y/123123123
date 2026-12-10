// /템플릿 — 선택장식 · 랜덤장식 · 랜덤번들 · 니트로 · 서버 부스트 소개 패널 (모두가 보는 메시지 · 가격은 10분마다 실시간 갱신)
import { img, text, sep, gallery, container, row, btn, won, ts, now, e } from './ui.js';
import { getConfig } from './store.js';
import { decoCatalog, sellPrice } from './kk.js';
import { bundleCfg, targetProduct, nitroCfg, nitroInfo } from './restock.js';

const BANNER = 'deco_intro';
const KIND_KO = { deco: '장식', nameplate: '이름표', profile: '프로필 효과', frame: '프레임', bundle: '번들' };
export const TEMPLATES = { kk: '선택장식', rdeco: '랜덤장식', rbundle: '랜덤번들', nitro: '니트로', boost: '서버 부스트' };

const footer = () => text(`-# 가격은 실시간으로 바뀌어요 · ${ts(now(), 'R')} 기준`);
const buy = () => row(btn('vm:buy', '구매하기', 'cart', { style: 1 }));
const productPrice = async (env, gid, pid) => (pid ? (await env.DB.prepare('SELECT price FROM products WHERE id = ? AND guild_id = ?').bind(pid, gid).first())?.price ?? null : null);

async function kkTemplate(env, gid) {
  const cfg = await getConfig(env, gid);
  let list = [];
  try { list = env.KK_API_KEY ? await decoCatalog(env) : []; } catch { list = []; }
  const min = {};
  for (const i of list) min[i.cat] = Math.min(min[i.cat] ?? Infinity, sellPrice(cfg, i.price, i.regular, i.cat));
  const all = list.length ? Math.min(...list.map((i) => sellPrice(cfg, i.price, i.regular, i.cat))) : null;
  const lines = Object.keys(KIND_KO).filter((k) => min[k] != null).map((k) => `> ${KIND_KO[k]} **${won(min[k])}~**`);
  return container('blue',
    gallery(img(env, BANNER)),
    text(`## ${e('gift')} 선택장식\n원하는 Discord 장식 · 이름표 · 프로필 효과를 **직접 골라서** 살 수 있어요`),
    sep(),
    text([
      `${e('search') || '🔍'} 이름으로 검색해서 마음에 드는 걸 바로 구매해요`,
      `${e('gift')} 결제하면 바로 **선물 링크**를 DM으로 보내드려요`,
      `${e('check')} 링크를 수락하면 프로필에 바로 적용돼요`,
    ].join('\n')),
    sep(),
    text(list.length
      ? `### ${e('coin')} 가격\n${lines.join('\n')}\n-# 전체 ${list.length.toLocaleString('ko-KR')}개 · 최저 ${won(all)}부터`
      : `### ${e('coin')} 가격\n-# 지금은 가격을 불러오지 못했어요. 잠시 후 다시 표시돼요`),
    footer(),
    buy(),
  );
}

async function randomDecoTemplate(env, gid) {
  const cfg = await getConfig(env, gid);
  const p = await targetProduct(env, gid, cfg).catch(() => null);
  return container('blue',
    gallery(img(env, 'random_deco')),
    text(`## ${e('gift')} 랜덤장식\n정가 **7,000원** Discord 장식 중 하나를 랜덤으로 드려요`),
    sep(),
    text([
      `${e('star')} 어떤 장식이 나올지 모르는 두근두근 랜덤`,
      `${e('gift')} 결제하면 바로 **선물 링크**를 보내드려요`,
      `${e('check')} 링크를 수락하면 프로필에 바로 적용돼요`,
    ].join('\n')),
    sep(),
    text(p ? `### ${e('coin')} 가격\n> 1개 **${won(p.price)}** ~~7,000원~~` : `### ${e('coin')} 가격\n-# 지금은 판매하지 않아요`),
    footer(),
    buy(),
  );
}

async function randomBundleTemplate(env, gid) {
  const cfg = await getConfig(env, gid);
  const price = await productPrice(env, gid, bundleCfg(cfg).productId);
  return container('blue',
    gallery(img(env, 'random_bundle')),
    text(`## ${e('gift')} 랜덤번들\n장식과 프로필 효과가 함께 들어있는 Discord **번들** 중 하나를 랜덤으로 드려요`),
    sep(),
    text([
      `${e('star')} 정가 **12,500원** 번들이 랜덤으로`,
      `${e('gift')} 결제하면 바로 **선물 링크**를 보내드려요`,
      `${e('check')} 링크를 수락하면 장식 · 효과가 한 번에 적용돼요`,
    ].join('\n')),
    sep(),
    text(price != null ? `### ${e('coin')} 가격\n> 1개 **${won(price)}** ~~12,500원~~` : `### ${e('coin')} 가격\n-# 지금은 판매하지 않아요`),
    footer(),
    buy(),
  );
}

async function nitroTemplate(env, gid) {
  const cfg = await getConfig(env, gid);
  const nc = nitroCfg(cfg);
  const price = await productPrice(env, gid, nc.productId);
  const ni = env.KK_API_KEY ? await nitroInfo(env).catch(() => null) : null;
  const open = price != null && ni?.price && ni.price <= nc.maxCost && ni.stock > 0;
  return container('blue',
    gallery(img(env, 'nitro_intro')),
    text(`## ${e('gift')} 니트로\nDiscord **니트로 1개월** 선물 링크를 바로 보내드려요`),
    sep(),
    text([
      `${e('star')} 결제하는 순간 새로 만든 링크라 안심하고 쓸 수 있어요`,
      `${e('gift')} 결제하면 바로 **선물 링크**를 DM으로 보내드려요`,
      `${e('check')} 링크를 수락하면 바로 니트로가 적용돼요`,
    ].join('\n')),
    sep(),
    text(price != null ? `### ${e('coin')} 가격\n> 1개월\u2003**${won(price)}**${open ? '' : '\u2003~~지금은 품절~~'}` : `### ${e('coin')} 가격\n-# 지금은 판매하지 않아요`),
    footer(),
    buy(),
  );
}

async function boostTemplate(env, gid) {
  const cfg = await getConfig(env, gid);
  const { mboostCfg, boostAvailable } = await import('./mboost.js');
  const mc = mboostCfg(cfg);
  const lines = [];
  for (const m of [1, 3]) {
    const n = mc.on ? await boostAvailable(env, mc, m).catch(() => 0) : 0;
    lines.push(`> ${m}개월\u2003**${won(mc.prices[m])}**${n > 0 ? '' : '\u2003~~지금은 품절~~'}`);
  }
  return container('blue',
    gallery(img(env, 'boost_intro')),
    text(`## ${e('spark')} 서버 부스트\n내 서버에 부스트를 원하는 개수만큼 넣어드려요`),
    sep(),
    text([
      `${e('star')} 2개면 1레벨 · 7개면 2레벨 · 14개면 3레벨`,
      `${e('check')} 서버 초대 링크만 넣으면 끝 · 계정 정보는 필요 없어요`,
      `${e('gift')} 넣지 못한 개수는 잔액으로 돌려드려요`,
    ].join('\n')),
    sep(),
    text(mc.on ? `### ${e('coin')} 가격 (부스트 1개)\n${lines.join('\n')}` : `### ${e('coin')} 가격\n-# 지금은 판매하지 않아요`),
    footer(),
    buy(),
  );
}

export const TEMPLATE_PANELS = {
  tpl_nitro: { every: 10, label: '니트로 소개', build: nitroTemplate },
  tpl_boost: { every: 10, label: '서버 부스트 소개', build: boostTemplate },
  tpl_kk: { every: 10, label: '선택장식 소개', build: kkTemplate },
  tpl_rdeco: { every: 10, label: '랜덤장식 소개', build: randomDecoTemplate },
  tpl_rbundle: { every: 10, label: '랜덤번들 소개', build: randomBundleTemplate },
};
