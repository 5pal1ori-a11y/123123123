// 인증 화면 이미지 배경 (환영 이미지와 같은 결) → assets/vf_bg.jpg · 흩어진 실제 장식은 Worker 가 얹어요
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const AP = 'data:image/png;base64,' + readFileSync(join(here, 'assets/aplus_white.png')).toString('base64');
const html = `<style>@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:500}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:800}
*{margin:0;box-sizing:border-box}body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;color:#fff;-webkit-font-smoothing:antialiased;
 background:linear-gradient(120deg,#050b24 0%,#0b1c5c 55%,#1d4ff0 100%)}
.sh{position:absolute;inset:0;background:radial-gradient(40% 60% at 78% 50%,#5fa8ff66,transparent 70%)}
.logo{position:absolute;top:176px;left:80px;display:flex;align-items:center;gap:14px;font-size:24px;font-weight:800;letter-spacing:.06em;color:#bcd2ff}.logo img{height:28px}
h1{position:absolute;top:226px;left:76px;font-size:70px;line-height:1.12;font-weight:800;letter-spacing:-.045em}
h1 em{font-style:normal;color:#7cc0ff}
p{position:absolute;top:420px;left:80px;display:flex;align-items:center;gap:12px;font-size:23px;font-weight:500;color:#c9d6ff}
p i{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#22c55e26;border:1px solid #22c55e66}
.glow{position:absolute;left:905px;top:330px;width:420px;height:420px;margin:-210px;border-radius:50%;background:radial-gradient(circle,#9fd0ff88,transparent 65%)}
.ring{position:absolute;left:905px;top:330px;border-radius:50%;border:2px solid #ffffff2a}
.shield{position:absolute;left:805px;top:215px;width:200px;height:230px;filter:drop-shadow(0 30px 40px #00104fcc)}
</style><body><div class="sh"></div><div class="glow"></div>
<div class="ring" style="width:300px;height:300px;margin:-150px"></div><div class="ring" style="width:400px;height:400px;margin:-200px;border-style:dashed"></div>
<svg class="shield" viewBox="0 0 200 230"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d6e3ff"/></linearGradient>
<linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa9ff"/><stop offset="1" stop-color="#1d4ff0"/></linearGradient></defs>
<path d="M100 8 L184 40 V112 C184 166 146 204 100 222 C54 204 16 166 16 112 V40 Z" fill="url(#s)"/>
<path d="M100 26 L168 52 V112 C168 156 138 188 100 204 C62 188 32 156 32 112 V52 Z" fill="url(#c)"/>
<path d="M62 114 L90 142 L142 88" stroke="#fff" stroke-width="16" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M40 56 L100 33 L100 60 L44 80Z" fill="#fff" opacity=".18"/></svg>
<div class="logo"><img src="${AP}">A+ DECO</div>
<h1>버튼을 눌러<br><em>인증</em>을 완료해주세요!</h1>
<p><i><svg width="16" height="16" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#4ade80" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></i>A+ DECO는 고객님의 개인정보를 수집하지 않아요.</p></body>`;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 675 } });
await p.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>${html}</html>`); await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: join(here, 'assets/vf_bg.jpg'), type: 'jpeg', quality: 92 });
await b.close(); console.log('ok');
