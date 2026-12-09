// "알 수 없는 사용자" 막기: 봇이 보내는 메시지 속 <@아이디> 멘션을 실제 이름(서버 닉네임 → 표시 이름 → 아이디)으로 바꿔요
// 디스코드는 멘션된 사람 정보를 모르는 화면에서 이름 대신 "알 수 없는 사용자"를 보여줘요 (알림을 안 보내는 멘션 · 컴포넌트 글자)
// 알림을 보내는 멘션(allowed_mentions.users)은 그대로 둬요 · 이름은 6시간 기억해요
const MEM = new Map();
const TTL = 6 * 3600;
const MENTION = /<@!?(\d{15,21})>/g;
const md = (s) => String(s).replace(/([\\*_`~|>#\[\]])/g, '\\$1');

async function nameOf(env, gid, uid) {
  const now = Math.floor(Date.now() / 1000);
  const m = MEM.get(uid);
  if (m && m.exp > now) return m.name;
  let name = null;
  try {
    const hit = await env.DB?.prepare('SELECT v, exp FROM kv WHERE k = ?').bind(`nm:${uid}`).first();
    if (hit && hit.exp > now) name = hit.v;
  } catch { /* 저장소가 없으면 바로 물어봐요 */ }
  if (!name) {
    const { rest } = await import('./discord.js');
    const mem = gid ? await rest(env, 'GET', `/guilds/${gid}/members/${uid}`).catch(() => null) : null;
    const u = mem?.user || await rest(env, 'GET', `/users/${uid}`).catch(() => null);
    name = mem?.nick || u?.global_name || u?.username || null;
    if (!name) return null;
    await env.DB?.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, ?)').bind(`nm:${uid}`, name, now + TTL).run().catch(() => {});
  }
  if (MEM.size > 2000) MEM.clear();
  MEM.set(uid, { name, exp: now + TTL });
  return name;
}

// 메시지 안의 글자 칸(Text Display)들을 찾아요
function texts(list, out = []) {
  for (const c of list || []) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 10 && typeof c.content === 'string') out.push(c);
    if (c.components) texts(c.components, out);
  }
  return out;
}

export async function withNames(env, body, gid) {
  if (!body || env.MENTION_NAMES === '0') return body;
  const data = body.data && body.type ? body.data : body; // 상호작용 응답 { type, data } 도 같이
  if (!data?.components) return body;
  const nodes = texts(data.components);
  const keep = new Set(data.allowed_mentions?.users || []);
  const ids = new Set();
  for (const n of nodes) for (const [, id] of n.content.matchAll(MENTION)) if (!keep.has(id)) ids.add(id);
  if (!ids.size) return body;
  const g = gid || env.WEB_GUILD_ID;
  const names = new Map(await Promise.all([...ids].slice(0, 30).map(async (id) => [id, await nameOf(env, g, id).catch(() => null)])));
  for (const n of nodes) {
    n.content = n.content.replace(/<@!?(\d{15,21})>(?: \(([^)\n]*)\))?/g, (all, id, paren) => {
      const nm = names.get(id);
      if (!nm || keep.has(id)) return all;
      const shown = `**${md(nm)}**`;
      // "<@id> (이름)" 처럼 이름을 이미 붙여둔 곳은 한 번만
      if (paren !== undefined) return paren.replace(/\\/g, '') === nm ? shown : `${shown} (${paren})`;
      return shown;
    });
  }
  return body;
}
