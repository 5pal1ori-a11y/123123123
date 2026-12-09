// 장식 AI 색인 · 한국어 의미 검색 · 비슷한 장식 · AI 스타일리스트
import { now, text, sep, section, thumb, container, row, btn, linkBtn, select, reply, msg, fail, won, esc, head } from './ui.js';
import { avatarUrl } from './discord.js';
import { getConfig, kvGet, kvSet } from './store.js';
import { decoCatalog, markup, sellPrice } from './kk.js';
import { aiJSON, aiVision, embed, vecToB64, b64ToVec, cosineTop, pickJSON } from './aikit.js';

const CAT_KO = { deco: '장식 프로필 테두리', nameplate: '이름표', profile: '프로필 효과', frame: '프레임', bundle: '번들 세트' };
const BATCH = 30;
const INDEX_VER = '2';
const HANGUL = /^[가-힣0-9a-zA-Z ]{1,12}$/;

// 크론: 아직 색인 안 된 장식을 한국어 이름 · 태그 · 의미 벡터로 (1분에 2묶음)
export async function indexDeco(env, rounds = 2) {
  if (!env.AI || !env.KK_API_KEY) return { done: 0 };
  // 색인 규칙이 바뀌면 처음부터 다시
  if ((await env.DB.prepare("SELECT v FROM kv WHERE k = 'decoai:ver'").first())?.v !== INDEX_VER) {
    await env.DB.batch([env.DB.prepare('DELETE FROM deco_ai'), env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('decoai:ver', ?, NULL)").bind(INDEX_VER)]);
  }
  let list;
  try { list = await decoCatalog(env); } catch { return { done: 0 }; }
  const have = new Set((await env.DB.prepare('SELECT sku FROM deco_ai WHERE vec IS NOT NULL').all()).results.map((r) => r.sku));
  const todo = list.filter((i) => !have.has(i.sku));
  let done = 0;
  for (let r = 0; r < rounds && todo.length; r++) {
    const batch = todo.splice(0, BATCH);
    let ko = [];
    try {
      ko = await aiJSON(env, [
        { role: 'system', content: '너는 디스코드 장식 상품명을 한국어로 옮기고 검색 태그를 만드는 도우미야. 반드시 JSON 배열만 출력해. 모든 글자는 한국어(한글)로만 써. 일본어 · 중국어 · 영어 태그 금지.' },
        { role: 'user', content: `각 상품에 대해 {"sku":"...","ko":"한국어 이름","tags":["태그"]} 를 만들어 JSON 배열로만 답해.\n- ko: 이름이 이미 한국어면 그대로, 영어면 자연스러운 한국어로 (종류 이름은 붙이지 마)\n- tags: 이름에서 확실히 알 수 있는 색 · 동물 · 사물 · 계절 · 분위기를 한글 단어 3~5개 (모르면 넣지 마)\n${JSON.stringify(batch.map((i) => ({ sku: i.sku, name: i.name, kind: CAT_KO[i.cat] || i.cat })))}` },
      ], { max: 2500 });
    } catch (err) { console.log('deco index ko', err.message); }
    const map = new Map((Array.isArray(ko) ? ko : []).filter((x) => x && x.sku).map((x) => [String(x.sku), {
      ko: /[\u3040-\u30ff\u4e00-\u9fff]/.test(String(x.ko || '')) ? '' : String(x.ko || '').trim(),
      tags: (Array.isArray(x.tags) ? x.tags : []).map((t) => String(t).trim()).filter((t) => HANGUL.test(t)).slice(0, 6),
    }]));
    const texts = batch.map((i) => { const k = map.get(i.sku); return `${i.name} | ${k?.ko || ''} | ${CAT_KO[i.cat] || i.cat} | ${(k?.tags || []).join(', ')}`; });
    let vecs;
    try { vecs = await embed(env, texts); } catch (err) { console.log('deco index embed', err.message); break; }
    await env.DB.batch(batch.map((i, n) => {
      const k = map.get(i.sku);
      return env.DB.prepare('INSERT OR REPLACE INTO deco_ai (sku, name, name_ko, tags, cat, vec, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(i.sku, i.name, String(k?.ko || '').slice(0, 80) || null, (k?.tags || []).slice(0, 8).join(',') || null, i.cat, vecToB64(vecs[n]), now());
    }));
    done += batch.length;
  }
  return { done, left: todo.length };
}

// 벡터 검색 (운영: 저장소 메모리에서 · 테스트/D1: 여기서 계산)
async function vtop(env, q, k) {
  if (env.STORE) return env.STORE.get(env.STORE.idFromName('main')).vsearch([...q], k);
  const { results } = await env.DB.prepare('SELECT sku, vec FROM deco_ai WHERE vec IS NOT NULL').all();
  return cosineTop(q, results.map((r) => ({ id: r.sku, v: b64ToVec(r.vec) })), k);
}

export async function koNames(env) {
  const { results } = await env.DB.prepare('SELECT sku, name_ko FROM deco_ai WHERE name_ko IS NOT NULL').all();
  return new Map(results.map((r) => [r.sku, r.name_ko]));
}
export async function indexCoverage(env) {
  return (await env.DB.prepare('SELECT COUNT(*) AS n FROM deco_ai WHERE vec IS NOT NULL').first()).n;
}

// "3000원 이하 핑크 고양이 이름표" → 가격 · 종류 조건 + 의미 검색
export function parseQuery(q) {
  let s = String(q || '');
  const out = { max: null, min: null, cat: null };
  const num = (x) => parseInt(String(x).replace(/[,\s]/g, ''), 10) * (/천/.test(x) ? 1000 : /만/.test(x) ? 10000 : 1);
  s = s.replace(/(\d[\d,]*\s*[천만]?)\s*원?\s*(이하|미만|까지|아래)/g, (_, v) => { out.max = num(v); return ' '; });
  s = s.replace(/(\d[\d,]*\s*[천만]?)\s*원?\s*(이상|넘는|초과)/g, (_, v) => { out.min = num(v); return ' '; });
  for (const [k, re] of [['nameplate', /이름표|네임플레이트/], ['profile', /프로필\s*효과|프로필이펙트/], ['frame', /프레임/], ['bundle', /번들|세트/]]) if (re.test(s)) out.cat = k;
  out.text = s.replace(/\s+/g, ' ').trim();
  return out;
}

// 의미 검색 결과 (판매가 포함) — 이름에 바로 들어간 것은 맨 앞
export async function aiSearch(env, cfg, q, { cat, limit = 40, offset = 0, reseller = false } = {}) {
  const sp = (i) => sellPrice(cfg, i.price, i.regular, i.cat, reseller);
  const pq = parseQuery(q);
  const list = await decoCatalog(env);
  const bySku = new Map(list.map((i) => [i.sku, i]));
  const ko = await koNames(env);
  const c = (cat && cat !== 'all') ? cat : pq.cat;
  const okItem = (i) => i && (!c || i.cat === c) && (pq.max == null || sp(i) <= pq.max) && (pq.min == null || sp(i) >= pq.min);
  let ranked = [];
  if (pq.text) {
    const [qv] = await embed(env, [pq.text]);
    const top = await vtop(env, qv, 300);
    const kw = pq.text.toLowerCase();
    const direct = list.filter((i) => okItem(i) && (i.name.toLowerCase().includes(kw) || (ko.get(i.sku) || '').includes(pq.text)));
    const seen = new Set(direct.map((i) => i.sku));
    ranked = [...direct, ...top.filter(([sku, sc]) => sc > 0.35 && !seen.has(sku)).map(([sku]) => bySku.get(sku)).filter(okItem)];
  } else {
    ranked = list.filter(okItem).sort((a, b) => a.price - b.price);
  }
  return {
    total: ranked.length, offset, limit, parsed: pq,
    items: ranked.slice(offset, offset + limit).map((i) => ({ ...i, ko: ko.get(i.sku) || null, price: sp(i), regular: i.regular && i.regular > sp(i) ? i.regular : null })),
  };
}

export async function similar(env, cfg, sku, k = 8, reseller = false) {
  const row = await env.DB.prepare('SELECT vec FROM deco_ai WHERE sku = ?').bind(sku).first();
  if (!row?.vec) return [];
  const bySku = new Map((await decoCatalog(env)).map((i) => [i.sku, i]));
  const ko = await koNames(env);
  return (await vtop(env, b64ToVec(row.vec), k + 1)).filter(([s]) => s !== sku).slice(0, k)
    .map(([s]) => bySku.get(s)).filter(Boolean).map((i) => ({ ...i, ko: ko.get(i.sku) || null, price: sellPrice(cfg, i.price, i.regular, i.cat, reseller) }));
}

/* ───────────── AI 스타일리스트: 프로필 사진에 어울리는 장식 ───────────── */
export async function stylist(env, gid, avatarUrl) {
  const cfg = await getConfig(env, gid);
  const res = await fetch(avatarUrl);
  if (!res.ok) throw new Error('프로필 사진을 불러오지 못했어요');
  const bytes = new Uint8Array(await res.arrayBuffer());
  const mime = res.headers.get('content-type')?.split(';')[0] || 'image/png';
  const raw = await aiVision(env, bytes, mime,
    '이 디스코드 프로필 사진을 보고 JSON으로만 답해: {"colors":["주요 색 한국어 2~3개"],"mood":["분위기 한국어 2~3개"],"theme":"캐릭터/사진/풍경 등 한 단어","search":"이 프로필에 어울리는 디스코드 장식을 찾는 검색 문장 (한국어, 색과 분위기 포함)","comment":"이 프로필과 어울리는 장식 스타일을 한국어 해요체 한 문장으로"}', 300);
  const v = pickJSON(raw) || {};
  const query = String(v.search || [...(v.colors || []), ...(v.mood || [])].join(' ') || '귀여운 파스텔');
  const deco = await aiSearch(env, cfg, query, { cat: 'deco', limit: 6 });
  const plate = await aiSearch(env, cfg, query, { cat: 'nameplate', limit: 3 });
  return {
    colors: (v.colors || []).slice(0, 3), mood: (v.mood || []).slice(0, 3), comment: String(v.comment || '').slice(0, 200), query,
    picks: [...deco.items.slice(0, 5), ...plate.items.slice(0, 2)],
  };
}

/* ───────────── 디스코드: /스타일리스트 ───────────── */
const KIND_KO = { deco: '장식', nameplate: '이름표', profile: '프로필 효과', frame: '프레임', bundle: '번들' };
export async function stylistLimit(env, uid) {
  const rk = `ai:sty:${uid}:${Math.floor(Date.now() / 3600000)}`;
  const used = parseInt((await kvGet(env, rk)) || '0', 10);
  if (used >= 5) return false;
  await kvSet(env, rk, String(used + 1), 3700);
  return true;
}

export async function cmdStylist(c) {
  const { aiCfg } = await import('./ai.js');
  if (!c.env.AI || !aiCfg(await getConfig(c.env, c.gid)).on) return reply(fail('지금은 AI 스타일리스트를 쓸 수 없어요'));
  return c.defer(async () => {
    if (!(await stylistLimit(c.env, c.uid))) return msg(fail('1시간에 5번까지 추천받을 수 있어요', 'AI 스타일리스트'));
    const av = avatarUrl(c.user, 256).replace(/\.gif(\?|$)/, '.png$1');
    let r;
    try { r = await stylist(c.env, c.gid, av); } catch (err) { console.log('stylist', err.message); return msg(fail('추천을 만들지 못했어요. 잠시 후 다시 시도해주세요', 'AI 스타일리스트')); }
    const base = (c.env.PUBLIC_URL || '').replace(/\/$/, '');
    const picks = r.picks.slice(0, 5);
    return msg(container('blue',
      section(`${head('spark', 'AI 스타일리스트', [...r.colors, ...r.mood].map(esc).join(' · ') || '내 프로필 분석')}${r.comment ? `\n${esc(r.comment)}` : ''}`, thumb(av)),
      sep(),
      picks.length ? picks.map((i, n) => (i.img
        ? section(`**${n + 1}. ${esc(i.ko || i.name)}**\n${won(i.price)} · ${KIND_KO[i.cat] || '장식'}`, thumb(i.img))
        : text(`**${n + 1}. ${esc(i.ko || i.name)}**\n${won(i.price)} · ${KIND_KO[i.cat] || '장식'}`))) : text('-# 어울리는 장식을 찾지 못했어요. 잠시 후 다시 시도해주세요'),
      picks.length ? row(select('kk:pick:0', '마음에 드는 장식을 골라 구매하기', picks.map((i) => ({
        label: (i.ko || i.name).slice(0, 100), value: i.sku, emoji: 'gift', description: `${won(i.price)} · ${KIND_KO[i.cat] || '장식'}`,
      })))) : null,
      text('-# 프로필 사진의 색과 분위기를 AI가 보고 골랐어요 · 사진은 저장하지 않아요'),
      row(btn('sty:again', '다시 추천받기', 'spark'), base ? linkBtn(`${base}/#/deco`, '웹 장식 상점', 'link') : null),
    ));
  }, { ephemeralNew: true });
}

export async function handleStylist(c) {
  if (c.args[1] === 'again') return cmdStylist(c);
  return null;
}
