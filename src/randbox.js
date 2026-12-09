// /랜덤박스 — 하루 한 번 무료 뽑기 · 당첨 확률은 아주 낮게 · 당첨되면 킹콩에서 랜덤 장식을 사서 DM 선물
// 모든 뽑기는 랜덤박스 로그 채널에 남고, 당첨은 패널 채널에 공개로 알려요
import {
  e, img, text, sep, section, thumb, gallery, container, row, btn, channelSelect, input, modal, reply, update, msg, fail, won, ts, now, esc, head, rows,
} from './ui.js';
import { getConfig, setConfig, adminLog } from './store.js';
import { send, avatarUrl } from './discord.js';
import { kkRandomDeco, kkGift, KKError } from './kk.js';

// chance = 당첨 확률(%) · dailyMax = 하루 최대 당첨 수 · maxCost = 장식 최대 공급가 · minAgeDays = 계정 나이 · minJoinHours = 서버 체류 시간
const DEF = { on: false, chance: 0.1, dailyMax: 1, maxCost: 2000, minAgeDays: 30, minJoinHours: 24, log: null, channel: null };
export const rboxCfg = (cfg) => ({ ...DEF, ...(cfg.rbox || {}) });

const KST = 9 * 3600;
const dayOf = (sec = now()) => new Date((sec + KST) * 1000).toISOString().slice(0, 10);
const nextReset = (sec = now()) => Math.floor((sec + KST) / 86400 + 1) * 86400 - KST; // 다음 자정 (한국 시간)
const accountAge = (uid) => (Date.now() - Number((BigInt(uid) >> 22n) + 1420070400000n)) / 86400000;
const pct = (n) => `${Number(n.toFixed(4))}%`;
const odds = (n) => (n > 0 ? `${Math.round(100 / n).toLocaleString('ko-KR')}분의 1` : '없음');

// 0 ~ 100 사이 난수 (암호학적 난수)
const roll = () => (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296) * 100;

function panel(env, rc) {
  return container('lav',
    gallery(img(env, 'randombox')),
    text(head('gift', '랜덤박스', '하루 한 번 무료로 열 수 있어요', 2)),
    sep(),
    text([
      `> ${e('gift')} 당첨되면 **랜덤 Discord 장식**을 DM 선물 링크로 드려요`,
      `> ${e('spark')} 당첨 확률 **${pct(rc.chance)}** (${odds(rc.chance)})`,
      `> ${e('clock')} 매일 자정(한국 시간)에 다시 열 수 있어요`,
      `> ${e('shield')} 계정 생성 ${rc.minAgeDays}일 이상 · 서버 입장 ${rc.minJoinHours}시간 이상만 참여할 수 있어요`,
    ].join('\n')),
    sep(),
    row(btn('rb:open', '랜덤박스 열기', 'gift', { style: 1 }), btn('rb:me', '내 기록', 'user')),
  );
}

async function log(env, rc, components) {
  const ch = rc.log || rc.channel;
  if (!ch) return;
  await send(env, ch, msg(components, { parse: [] })).catch((err) => console.log('rbox log', err.message));
}

// 오늘 기록: 참여 수 · 당첨 수
const counter = async (env, k) => parseInt((await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first())?.v || '0', 10);
const bump = (env, k) => env.DB.prepare("INSERT INTO kv (k, v, exp) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1").bind(k, now() + 3 * 86400).run();

async function open(c) {
  const { env, gid, uid } = c;
  const cfg = await getConfig(env, gid);
  const rc = rboxCfg(cfg);
  if (!rc.on) return reply(fail('지금은 랜덤박스를 열 수 없어요'));
  if (!env.KK_API_KEY) return reply(fail('지금은 랜덤박스를 열 수 없어요'));
  if (c.user?.bot) return reply(fail('봇은 참여할 수 없어요'));
  if (accountAge(uid) < rc.minAgeDays) return reply(fail(`계정을 만든 지 ${rc.minAgeDays}일이 지나야 참여할 수 있어요`, '참여 조건'));
  const joined = c.i.member?.joined_at ? Date.parse(c.i.member.joined_at) / 1000 : null;
  if (joined && now() - joined < rc.minJoinHours * 3600) {
    return reply(fail(`서버에 들어온 지 ${rc.minJoinHours}시간이 지나야 참여할 수 있어요 · ${ts(joined + rc.minJoinHours * 3600, 'R')} 가능`, '참여 조건'));
  }
  const day = dayOf();
  // 하루 한 번: 같은 날 키가 있으면 거절 (동시에 눌러도 한 번만)
  const first = await env.DB.prepare('INSERT INTO kv (k, v, exp) VALUES (?, ?, ?) ON CONFLICT(k) DO NOTHING RETURNING k')
    .bind(`rb:d:${gid}:${uid}:${day}`, 'lose', now() + 3 * 86400).first();
  if (!first) return reply(fail(`오늘은 이미 열었어요 · 다음 랜덤박스 ${ts(nextReset(), 'R')}`, '내일 다시 만나요'));
  await bump(env, `rb:n:${gid}:${day}`);
  await bump(env, `rb:u:${gid}:${uid}`);

  let win = roll() < rc.chance;
  if (win) { // 하루 최대 당첨 수 (비용 상한)
    const slot = await env.DB.prepare("INSERT INTO kv (k, v, exp) VALUES (?, '1', ?) ON CONFLICT(k) DO UPDATE SET v = CAST(v AS INTEGER) + 1 WHERE CAST(v AS INTEGER) < ? RETURNING v")
      .bind(`rb:w:${gid}:${day}`, now() + 3 * 86400, rc.dailyMax).first();
    if (!slot) win = false;
  }
  const who = esc(c.user.global_name || c.user.username || uid);
  if (!win) {
    await log(env, rc, container('sky', text(`${e('cross')} <@${uid}> · 랜덤박스 **꽝**\n-# ${who} · ${ts(now())}`)));
    return reply(container('sky',
      text(head('gift', '꽝이에요', '아쉽지만 다음 기회에')),
      text(`-# 다음 랜덤박스 ${ts(nextReset(), 'R')} · 당첨 확률 ${pct(rc.chance)}`),
    ));
  }

  // 당첨 → 랜덤 장식 지급
  return c.defer(async () => {
    await env.DB.prepare('UPDATE kv SET v = ? WHERE k = ?').bind('win', `rb:d:${gid}:${uid}:${day}`).run();
    await bump(env, `rb:wu:${gid}:${uid}`);
    let item = null, err = null;
    try {
      item = await kkRandomDeco(env, rc.maxCost);
      if (!item) err = `${won(rc.maxCost)} 이하 장식이 없어요`;
      else await kkGift(env, gid, c.user, { item, title: '랜덤박스 당첨', idem: `rbox-${gid}-${uid}-${day}`, logChannel: rc.log || null });
    } catch (x) {
      err = x instanceof KKError && x.status === 402 ? '공급처 잔액이 부족해요' : (x.data?.err || x.message || '공급처 오류');
    }
    await log(env, rc, container('butter',
      section(`${head('gift', '랜덤박스 당첨!')}\n<@${uid}>`, thumb(avatarUrl(c.user))),
      text(rows([['장식', item ? esc(item.name) : '—'], ['상태', err ? `지급 실패 · ${esc(err)}` : 'DM 지급 중']])),
      text(`-# ${who} · ${ts(now())}`),
    ));
    if (rc.channel && rc.channel !== rc.log) { // 패널 채널에 공개 축하
      await send(env, rc.channel, msg(container('butter', text(`${e('gift')} <@${uid}> 님이 **랜덤박스**에 당첨됐어요! 🎉\n-# 당첨 확률 ${pct(rc.chance)} · 내일도 도전해보세요`)), { parse: ['users'] })).catch(() => {});
    }
    if (err) {
      await adminLog(env, cfg, null, '랜덤박스 당첨 · 지급 실패', `<@${uid}> 직접 지급해주세요\n-# ${esc(err)}`).catch(() => {});
      return msg(container('butter',
        text(head('gift', '당첨됐어요! 🎉', `확률 ${pct(rc.chance)}을 뚫었어요`)),
        text('-# 상품 준비에 문제가 생겨 관리자에게 알렸어요. 곧 직접 지급해드릴게요'),
      ));
    }
    return msg(container('butter',
      item.image ? section(`${head('gift', '당첨됐어요! 🎉', `확률 ${pct(rc.chance)}을 뚫었어요`)}\n**${esc(item.name)}**`, thumb(item.image))
        : text(`${head('gift', '당첨됐어요! 🎉', `확률 ${pct(rc.chance)}을 뚫었어요`)}\n**${esc(item.name)}**`),
      text('-# 선물 링크를 곧 DM으로 보내드려요'),
    ));
  }, { ephemeralNew: true });
}

async function mine(c) {
  const { env, gid, uid } = c;
  const rc = rboxCfg(await getConfig(env, gid));
  const today = (await env.DB.prepare('SELECT v FROM kv WHERE k = ?').bind(`rb:d:${gid}:${uid}:${dayOf()}`).first())?.v;
  return reply(container('lav',
    text(head('user', '내 랜덤박스 기록')),
    text(rows([
      ['오늘', today ? (today === 'win' ? '당첨 🎉' : '열었어요 · 꽝') : '아직 안 열었어요'],
      ['총 연 횟수', `${await counter(env, `rb:u:${gid}:${uid}`)}번`],
      ['당첨', `${await counter(env, `rb:wu:${gid}:${uid}`)}번`],
    ])),
    text(`-# 당첨 확률 ${pct(rc.chance)} · ${today ? `다음 랜덤박스 ${ts(nextReset(), 'R')}` : '지금 열 수 있어요'}`),
  ));
}

/* ───────────── 관리자: /랜덤박스 ───────────── */
async function settingsView(c, asUpdate, note) {
  const { env, gid } = c;
  const rc = rboxCfg(await getConfig(env, gid));
  const day = dayOf();
  const view = container('sky',
    text(head('gift', '랜덤박스 설정', rc.on ? '진행 중' : '꺼져 있어요')),
    sep(),
    text(rows([
      ['당첨 확률', `${pct(rc.chance)} (${odds(rc.chance)})`],
      ['하루 최대 당첨', `${rc.dailyMax}명`],
      ['보상', `랜덤 장식 1개 (공급가 ${won(rc.maxCost)} 이하)`],
      ['참여 조건', `계정 ${rc.minAgeDays}일 이상 · 입장 ${rc.minJoinHours}시간 이상`],
      ['로그 채널', rc.log ? `<#${rc.log}>` : rc.channel ? `미설정 · 패널 채널 <#${rc.channel}>에 남겨요` : '미설정'],
      ['오늘', `참여 ${await counter(env, `rb:n:${gid}:${day}`)}명 · 당첨 ${await counter(env, `rb:w:${gid}:${day}`)}명`],
    ])),
    text(`-# 하루 최대 비용 ≈ ${won(rc.maxCost * rc.dailyMax)} · 당첨자가 하루 최대에 도달하면 그날은 모두 꽝이에요`),
    !env.KK_API_KEY ? text('-# 선택장식 API 키가 없어 보상을 지급할 수 없어요') : null,
    note ? text(`-# ${note}`) : null,
    row(channelSelect('rbs:log', '랜덤박스 로그 채널', rc.log)),
    row(
      btn('rbs:toggle', rc.on ? '랜덤박스 끄기' : '랜덤박스 켜기', rc.on ? 'cross' : 'check', { style: rc.on ? 4 : 3 }),
      btn('rbs:edit', '확률 · 보상 변경', 'edit'),
      btn('rbs:send', '이 채널에 패널 전송', 'send', { style: 1 }),
    ),
  );
  return asUpdate ? update(view) : reply(view);
}

export const cmdRandomBox = (c) => settingsView(c, false);
const num = (v) => Number(String(v ?? '').replace(/[,\s원%]/g, ''));

export async function handleRandomBox(c) {
  const [ns, act] = c.args;
  const { env, gid } = c;
  if (ns === 'rb') {
    if (act === 'open') return open(c);
    if (act === 'me') return mine(c);
    return null;
  }
  if (!c.admin) return reply(fail('관리자만 사용할 수 있어요'));
  const set = async (patch, title, body) => {
    const cfg = await setConfig(env, gid, (cf) => { cf.rbox = { ...rboxCfg(cf), ...patch }; });
    await adminLog(env, cfg, c.uid, title, body).catch(() => {});
    return cfg;
  };
  if (act === 'log') { await set({ log: c.values?.[0] || null }, '랜덤박스 로그 채널 변경', c.values?.[0] ? `<#${c.values[0]}>` : '해제'); return settingsView(c, true); }
  if (act === 'toggle') { const rc = rboxCfg(await getConfig(env, gid)); await set({ on: !rc.on }, `랜덤박스 ${rc.on ? '종료' : '시작'}`); return settingsView(c, true); }
  if (act === 'edit') {
    const rc = rboxCfg(await getConfig(env, gid));
    return modal('rbs:m', '랜덤박스 설정',
      input('chance', '당첨 확률 (%)', { value: String(rc.chance), max: 8, description: '예) 0.1 = 1000분의 1 · 0.01 = 10000분의 1' }),
      input('daily', '하루 최대 당첨 수 (명)', { value: String(rc.dailyMax), max: 3 }),
      input('cost', '장식 최대 공급가 (원)', { value: String(rc.maxCost), max: 6 }),
      input('age', '최소 계정 나이 (일) · 부계정 방지', { value: String(rc.minAgeDays), max: 4 }),
      input('join', '최소 서버 체류 (시간)', { value: String(rc.minJoinHours), max: 4 }));
  }
  if (act === 'm') {
    const chance = num(c.fields.chance), daily = num(c.fields.daily), cost = num(c.fields.cost), age = num(c.fields.age), join = num(c.fields.join);
    if (!(chance > 0 && chance <= 100) || !Number.isInteger(daily) || daily < 1 || daily > 100 || !(cost >= 100) || !(age >= 0 && age <= 3650) || !(join >= 0 && join <= 720)) {
      return update(fail('확률 0~100% · 하루 당첨 1~100명 · 금액 100원 이상 · 계정 0~3650일 · 체류 0~720시간으로 입력해주세요'));
    }
    await set({ chance, dailyMax: daily, maxCost: Math.floor(cost), minAgeDays: age, minJoinHours: join }, '랜덤박스 설정 변경', `확률 ${pct(chance)} · 하루 ${daily}명 · ${won(cost)} 이하 · 계정 ${age}일 · 체류 ${join}시간`);
    return settingsView(c, true);
  }
  if (act === 'send') {
    const cfg = await set({ channel: c.i.channel_id }, '랜덤박스 패널 전송', `<#${c.i.channel_id}>`);
    try { await send(env, c.i.channel_id, msg(panel(env, rboxCfg(cfg)))); } catch (err) { return settingsView(c, true, `패널을 보내지 못했어요 (${err.status || err.message})`); }
    return settingsView(c, true, '패널을 전송했어요');
  }
  return null;
}
