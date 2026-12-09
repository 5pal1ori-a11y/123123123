const API = 'https://discord.com/api/v10';

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

let keyCache = null;
export async function verifyRequest(request, publicKey) {
  const sig = request.headers.get('x-signature-ed25519');
  const ts = request.headers.get('x-signature-timestamp');
  const body = await request.text();
  if (!sig || !ts) return null;
  try {
    if (!keyCache || keyCache.hex !== publicKey) {
      keyCache = { hex: publicKey, key: await crypto.subtle.importKey('raw', hexToBytes(publicKey), { name: 'Ed25519' }, false, ['verify']) };
    }
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, keyCache.key, hexToBytes(sig), new TextEncoder().encode(ts + body));
    return ok ? body : null;
  } catch {
    return null;
  }
}

export class DiscordError extends Error {
  constructor(status, data, path) {
    super(`Discord ${status} ${path}: ${JSON.stringify(data)}`);
    this.status = status;
    this.data = data;
  }
}

// files: [{ name, data(string|Uint8Array), type }]
export async function rest(env, method, path, body, { files, reason, auth = true } = {}) {
  // 보내는 메시지의 멘션을 이름으로 (알 수 없는 사용자 방지)
  if (body?.components && (method === 'POST' || method === 'PATCH') && !path.includes('/members/')) {
    const { withNames } = await import('./names.js');
    body = await withNames(env, body).catch(() => body);
  }
  const headers = { 'User-Agent': 'DiscordBot (https://discord.com, 1.0) A+DECO' };
  if (auth) headers.Authorization = `Bot ${env.DISCORD_TOKEN}`;
  if (reason) headers['X-Audit-Log-Reason'] = encodeURIComponent(reason);
  let payload;
  if (files?.length) {
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify({ ...body, attachments: files.map((f, id) => ({ id, filename: f.name })) }));
    files.forEach((f, i) => fd.append(`files[${i}]`, new Blob([f.data], { type: f.type || 'text/plain; charset=utf-8' }), f.name));
    payload = fd;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, { method, headers, body: payload });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, Math.min(5000, (j.retry_after || 1) * 1000)));
      continue;
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new DiscordError(res.status, data, path);
    return data;
  }
  throw new DiscordError(429, { message: 'rate limited' }, path);
}

export const send = (env, channelId, msg, files) => rest(env, 'POST', `/channels/${channelId}/messages`, msg, { files });

export async function sendDM(env, userId, msg, files) {
  const ch = await rest(env, 'POST', '/users/@me/channels', { recipient_id: userId });
  return send(env, ch.id, msg, files);
}

export const editOriginal = (env, token, msg) =>
  rest(env, 'PATCH', `/webhooks/${env.DISCORD_APPLICATION_ID}/${token}/messages/@original`, msg, { auth: false });

export const followup = (env, token, msg) =>
  rest(env, 'POST', `/webhooks/${env.DISCORD_APPLICATION_ID}/${token}`, msg, { auth: false });

export function avatarUrl(user, size = 256) {
  if (!user) return 'https://cdn.discordapp.com/embed/avatars/0.png';
  if (user.avatar) {
    const ext = user.avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=${size}`;
  }
  const idx = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

export const displayName = (user, member) => member?.nick || user?.global_name || user?.username || '알 수 없음';

export const snowflakeTime = (id) => Math.floor((Number(BigInt(id) >> 22n) + 1420070400000) / 1000);
