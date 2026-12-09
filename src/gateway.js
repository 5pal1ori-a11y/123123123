// 입장 이벤트(GUILD_MEMBER_ADD)를 받기 위한 게이트웨이 연결.
// Durable Object 하나가 웹소켓을 유지하고, 알람/크론이 끊기면 다시 연결합니다.
import { onMemberAdd } from './community.js';
import { onInviteJoin, onInviteLeave } from './invite.js';
import { onAuditLog } from './guard.js';
import { onMessage as onPhish } from './phish.js';
import { onMessage as onChatMsg, onVoice as onChatVoice } from './chatevent.js';
import * as slog from './serverlog.js';
import { withDB } from './db.js';
import { cronKK } from './kk.js';
import { cronBoost } from './boost.js';
import { cronRestock } from './restock.js';
import { cronMBoost } from './mboost.js';
import { loadEmojis, setBase, baseUrl } from './ui.js';
import { kvGet } from './store.js';

const FAST_POLL = 5000; // 공급처 주문(선택장식 · 랜덤장식 · 부스트) 확인 간격

const BASE_INTENTS = (1 << 1) | (1 << 2); // GUILD_MEMBERS (개발자 포털에서 Server Members Intent 켜야 함) · GUILD_MODERATION (감사 로그 → 서버 보안)
const MSG_INTENTS = (1 << 9) | (1 << 15); // GUILD_MESSAGES · MESSAGE_CONTENT (피싱 링크 삭제 · 서버 로그 · 포털에서 Message Content Intent 켜야 함)
const VOICE_INTENT = 1 << 7; // GUILD_VOICE_STATES (서버 로그 · 음성 채널 입장 · 퇴장)
const FATAL = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

export class Gateway {
  constructor(state, env) {
    this.state = state;
    this.env = withDB(env);
    this.ws = null;
    this.seq = null;
    this.session = null;
    this.resumeUrl = null;
    this.hbTimer = null;
    this.acked = true;
    this.lastBeat = 0;
    this.interval = 41250;
    this.connecting = false;
    this.ready = state.blockConcurrencyWhile(async () => {
      const s = await state.storage.get(['session', 'seq', 'resumeUrl', 'fatal', 'intents', 'noMsg']);
      this.noMsg = !!s.get('noMsg'); // Message Content Intent 가 꺼져 있으면 메시지 이벤트 없이 연결
      this.session = s.get('intents') === this.intents() ? (s.get('session') || null) : null; // 받는 이벤트가 바뀌면 새로 연결
      this.seq = s.get('seq') ?? null;
      this.resumeUrl = s.get('resumeUrl') || null;
      this.fatal = s.get('fatal') || null;
    });
  }

  // 서버 로그는 순서대로 하나씩 보내요 (디스코드 전송 제한 · 순서 유지)
  log(fn) { this.logQ = (this.logQ || Promise.resolve()).then(fn).catch((err) => console.log('server log', err.message)); }

  intents() { return (this.noMsg ? BASE_INTENTS : BASE_INTENTS | MSG_INTENTS) | VOICE_INTENT; }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/reset') {
      this.fatal = null;
      await this.state.storage.delete('fatal');
      if (this.noMsg) { // 포털에서 켰을 수 있으니 메시지 이벤트도 다시 시도
        this.noMsg = false;
        await this.state.storage.delete('noMsg');
        this.clearSession();
        try { this.ws?.close(4902, 'retry intents'); } catch { /* noop */ }
        this.ws = null;
      }
    }
    await this.ensure();
    return Response.json({ connected: !!this.ws, session: !!this.session, seq: this.seq, fatal: this.fatal });
  }

  async alarm() {
    await this.ready;
    await this.ensure();
    if (this.ws && Date.now() - this.lastBeat > this.interval + 5000) this.beat();
  }

  // 지급 대기 중인 공급처 주문이 있으면 5초마다 확인 (크론 1분 간격보다 빠르게 전달)
  startPoll() {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => this.fastPoll().catch((err) => console.log('fast poll', err.message)), FAST_POLL);
  }

  async fastPoll() {
    if (this.polling) return;
    this.polling = true;
    try {
      const env = this.env;
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM kv WHERE k LIKE 'kkp:%' OR k LIKE 'bst:%' OR k LIKE 'rsk:%' OR (k LIKE 'mbk:%' AND v NOT LIKE '%\"closed\":true%')").first();
      if (!row?.n) return;
      await loadEmojis(env);
      if (!baseUrl(env)) setBase(await kvGet(env, 'base'));
      await cronKK(env).catch((err) => console.log('fast kk', err.message));
      await cronRestock(env).catch((err) => console.log('fast restock', err.message));
      await cronBoost(env).catch((err) => console.log('fast boost', err.message));
      await cronMBoost(env).catch((err) => console.log('fast mboost', err.message));
    } finally {
      this.polling = false;
    }
  }

  async ensure() {
    this.startPoll();
    await this.state.storage.setAlarm(Date.now() + 30_000);
    if (this.ws || this.connecting || this.fatal || !this.env.DISCORD_TOKEN) return;
    this.connecting = true;
    try {
      const base = (this.session && this.resumeUrl) ? this.resumeUrl : 'wss://gateway.discord.gg';
      const res = await fetch(base.replace(/^wss:/, 'https:') + '/?v=10&encoding=json', { headers: { Upgrade: 'websocket' } });
      const ws = res.webSocket;
      if (!ws) throw new Error(`upgrade failed ${res.status}`);
      ws.accept();
      this.ws = ws;
      ws.addEventListener('message', (ev) => { if (this.ws === ws) this.onMessage(ev.data); });
      ws.addEventListener('close', (ev) => { if (this.ws === ws) this.onClose(ev.code); });
      ws.addEventListener('error', () => { if (this.ws === ws) this.onClose(1006); });
    } catch (err) {
      console.log('gateway connect', err.message);
    } finally {
      this.connecting = false;
    }
  }

  send(op, d) {
    try { this.ws?.send(JSON.stringify({ op, d })); } catch { /* noop */ }
  }

  beat() {
    if (!this.acked) { // 응답 없음 → 재연결
      try { this.ws?.close(4000, 'zombie'); } catch { /* noop */ }
      this.onClose(4000);
      return;
    }
    this.acked = false;
    this.lastBeat = Date.now();
    this.send(1, this.seq);
  }

  onClose(code) {
    if (this.hbTimer) clearInterval(this.hbTimer);
    this.hbTimer = null;
    this.ws = null;
    console.log('gateway closed', code);
    if (code === 4014 && !this.noMsg) { // Message Content Intent 꺼짐 → 메시지 이벤트 없이 다시 연결 (다른 기능은 그대로)
      this.noMsg = true;
      this.state.storage.put('noMsg', true);
      this.clearSession();
      this.env.DB.prepare("INSERT OR REPLACE INTO kv (k, v, exp) VALUES ('gw:nomsg', '1', NULL)").run().catch(() => {});
      this.state.storage.setAlarm(Date.now() + 1000);
      return;
    }
    if (FATAL.has(code)) {
      this.fatal = code;
      this.state.storage.put('fatal', code);
      return;
    }
    if (code === 1000 || code === 4007 || code === 4009) this.clearSession();
    this.state.storage.setAlarm(Date.now() + 3000);
  }

  clearSession() {
    this.session = null;
    this.seq = null;
    this.resumeUrl = null;
    this.state.storage.delete(['session', 'seq', 'resumeUrl']);
  }

  async onMessage(raw) {
    let p;
    try { p = JSON.parse(raw); } catch { return; }
    if (p.s != null) this.seq = p.s;
    switch (p.op) {
      case 10: { // HELLO
        this.interval = p.d.heartbeat_interval;
        this.acked = true;
        if (this.hbTimer) clearInterval(this.hbTimer);
        setTimeout(() => this.beat(), Math.floor(this.interval * Math.random()));
        this.hbTimer = setInterval(() => this.beat(), this.interval);
        if (this.session) {
          this.send(6, { token: this.env.DISCORD_TOKEN, session_id: this.session, seq: this.seq });
        } else {
          this.send(2, {
            token: this.env.DISCORD_TOKEN,
            intents: this.intents(),
            properties: { os: 'cloudflare', browser: 'aplus-deco', device: 'aplus-deco' },
            presence: { status: 'online', afk: false, since: null, activities: [{ name: 'A+ DECO', type: 4, state: '🎀 A+ DECO' }] },
          });
        }
        break;
      }
      case 11: this.acked = true; break;
      case 1: this.beat(); break;
      case 7: // RECONNECT
        try { this.ws?.close(4900, 'reconnect'); } catch { /* noop */ }
        this.onClose(4900);
        break;
      case 9: // INVALID SESSION
        if (!p.d) this.clearSession();
        try { this.ws?.close(4901, 'invalid'); } catch { /* noop */ }
        this.onClose(4901);
        break;
      case 0: {
        if (p.t === 'READY') {
          this.session = p.d.session_id;
          this.resumeUrl = p.d.resume_gateway_url;
          await this.state.storage.put({ session: this.session, resumeUrl: this.resumeUrl, intents: this.intents() });
          if (!this.noMsg) this.env.DB.prepare("DELETE FROM kv WHERE k = 'gw:nomsg'").run().catch(() => {});
        } else if (p.t === 'GUILD_MEMBER_ADD') {
          onMemberAdd(this.env, p.d).catch((err) => console.log('member add', err.message));
          // 초대 추적은 순서대로 (동시에 들어와도 누가 초대했는지 섞이지 않게)
          this.inviteQ = (this.inviteQ || Promise.resolve()).then(() => onInviteJoin(this.env, p.d)).catch((err) => console.log('invite join', err.message));
          this.log(() => slog.onJoin(this.env, p.d));
        } else if (p.t === 'MESSAGE_CREATE') {
          slog.onMessageCreate(this.env, p.d).catch((err) => console.log('msg cache', err.message));
          // 메시지 내용이 실제로 오는지 기록 (Message Content Intent 가 꺼져 있으면 내용이 빈 칸으로 와요) · 10분에 한 번만 저장
          if (!p.d.author?.bot) {
            const k = p.d.content ? 'gw:content' : 'gw:empty';
            if (Date.now() - (this[k] || 0) > 600_000) { this[k] = Date.now(); this.env.DB.prepare('INSERT OR REPLACE INTO kv (k, v, exp) VALUES (?, ?, NULL)').bind(k, String(Math.floor(Date.now() / 1000))).run().catch(() => {}); }
          }
          onPhish(this.env, p.d).catch((err) => console.log('phish', err.message));
          onChatMsg(this.env, p.d).catch((err) => console.log('chat xp', err.message));
        } else if (p.t === 'GUILD_AUDIT_LOG_ENTRY_CREATE') {
          // 서버 보안: 순서대로 세야 정확해요
          this.guardQ = (this.guardQ || Promise.resolve()).then(() => onAuditLog(this.env, p.d)).catch((err) => console.log('guard', err.message));
          this.log(() => slog.onAudit(this.env, p.d));
        } else if (p.t === 'GUILD_MEMBER_REMOVE') {
          this.inviteQ = (this.inviteQ || Promise.resolve()).then(() => onInviteLeave(this.env, p.d)).catch((err) => console.log('invite leave', err.message));
          this.log(() => slog.onLeave(this.env, p.d));
        } else if (p.t === 'MESSAGE_UPDATE') {
          this.log(() => slog.onMessageUpdate(this.env, p.d));
        } else if (p.t === 'MESSAGE_DELETE') {
          this.log(() => slog.onMessageDelete(this.env, p.d));
        } else if (p.t === 'MESSAGE_DELETE_BULK') {
          this.log(() => slog.onMessageDeleteBulk(this.env, p.d));
        } else if (p.t === 'VOICE_STATE_UPDATE') {
          // 이전 음성 채널은 메모리에 기억 (입장 · 퇴장 · 이동 구분)
          this.voice = this.voice || new Map();
          const vk = `${p.d.guild_id}:${p.d.user_id}`, prev = this.voice.get(vk) ?? null;
          if (p.d.channel_id) this.voice.set(vk, p.d.channel_id); else this.voice.delete(vk);
          this.log(() => slog.onVoice(this.env, p.d, prev));
          onChatVoice(this.env, p.d, prev).catch((err) => console.log('chat voice', err.message));
        } else if (p.t === 'GUILD_CREATE' && Array.isArray(p.d.voice_states)) {
          this.voice = this.voice || new Map();
          for (const v of p.d.voice_states) if (v.channel_id) this.voice.set(`${p.d.id}:${v.user_id}`, v.channel_id);
        }
        if (this.seq != null) this.state.storage.put('seq', this.seq);
        break;
      }
    }
  }
}
