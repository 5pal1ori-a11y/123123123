// 오픈소스 AI 공용 도구 (Cloudflare Workers AI)
// 글: Llama 3.3 70B · 이미지 이해: Llama 4 Scout · 이미지 생성: FLUX.1 schnell · 의미 검색: bge-m3
export const TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const VISION_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const EMBED_MODEL = '@cf/baai/bge-m3';

const outText = (r) => {
  if (r == null) return '';
  if (typeof r === 'string') return r;
  const v = r.response ?? r.choices?.[0]?.message?.content ?? r.result?.response;
  return typeof v === 'string' ? v : v != null ? JSON.stringify(v) : JSON.stringify(r);
};
const stripTokens = (s) => String(s || '').replace(/<\|[^|>]*\|>/g, '').replace(/(assistant|user|system)\s*(?=\n|$)/gi, '').trim();

export async function aiText(env, messages, { model = TEXT_MODEL, max = 700, temp = 0.3 } = {}) {
  if (!env.AI) throw new Error('AI 없음');
  const r = await env.AI.run(model, { messages, max_tokens: max, temperature: temp });
  return stripTokens(outText(r));
}

// JSON 응답 받기 (코드 블록 · 앞뒤 설명이 섞여도 첫 JSON만)
export function pickJSON(s) {
  if (s && typeof s === 'object') return s;
  const t = String(s || '').replace(/```(?:json)?/gi, '');
  for (const [o, c] of [['{', '}'], ['[', ']']]) {
    const a = t.indexOf(o), b = t.lastIndexOf(c);
    if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* 다음 */ } }
  }
  return null;
}
export async function aiJSON(env, messages, opts = {}) {
  if (!env.AI) throw new Error('AI 없음');
  const r = await env.AI.run(opts.model || TEXT_MODEL, { messages, max_tokens: opts.max || 900, temperature: opts.temp ?? 0.1 });
  const v = r?.response && typeof r.response === 'object' ? r.response : pickJSON(outText(r));
  if (v == null) throw new Error('AI가 형식에 맞게 답하지 않았어요');
  return v;
}

// 이미지 이해 (바이트를 data URI로 보내요)
export async function aiVision(env, bytes, mime, prompt, max = 300) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const r = await env.AI.run(VISION_MODEL, {
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: `data:${mime};base64,${btoa(bin)}` } }] }],
    max_tokens: max, temperature: 0.2,
  });
  return r?.response && typeof r.response === 'object' ? r.response : outText(r);
}

// 이미지 생성 → base64 JPEG
export async function aiImage(env, prompt) {
  const r = await env.AI.run(IMAGE_MODEL, { prompt: String(prompt).slice(0, 2000), steps: 6 });
  if (r?.image) return r.image;
  if (r instanceof ReadableStream) {
    const b = new Uint8Array(await new Response(r).arrayBuffer());
    let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  throw new Error('이미지를 만들지 못했어요');
}

// 의미 벡터 (여러 언어)
export async function embed(env, texts) {
  const r = await env.AI.run(EMBED_MODEL, { text: texts.map((t) => String(t).slice(0, 2000)) });
  return r.data;
}
// 벡터 ↔ 문자열 (Float32 → base64)
export const vecToB64 = (v) => { const f = new Float32Array(v); const b = new Uint8Array(f.buffer); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
export const b64ToVec = (s) => { const bin = atob(s); const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i); return new Float32Array(b.buffer); };
export function cosineTop(q, rows, k) {
  const qv = q instanceof Float32Array ? q : new Float32Array(q);
  let qn = 0; for (let i = 0; i < qv.length; i++) qn += qv[i] * qv[i]; qn = Math.sqrt(qn) || 1;
  const out = [];
  for (const r of rows) {
    const v = r.v; let d = 0, n = 0;
    for (let i = 0; i < v.length; i++) { d += v[i] * qv[i]; n += v[i] * v[i]; }
    out.push([r.id, d / ((Math.sqrt(n) || 1) * qn)]);
  }
  return out.sort((a, b) => b[1] - a[1]).slice(0, k);
}
