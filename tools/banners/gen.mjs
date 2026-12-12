// 디스코드 배너 이미지 (1280×720) 만들기: SUIT_WOFF2=<글꼴 경로> node tools/banners/gen.mjs → out/*.jpg 를 public/img 로 복사하고 src/ui.js 의 ?v= 를 올려요
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/home/user/123123123/')('playwright');
const F = process.env.SUIT_WOFF2 || './SUIT-Variable.woff2'; // npm pack @sun-typeface/suit 의 fonts/variable/woff2 파일
const font = `@font-face{font-family:SUIT;src:url(data:font/woff2;base64,${readFileSync(F).toString('base64')}) format('woff2');font-weight:100 900}`;
const logo = `data:image/png;base64,${readFileSync('/home/user/123123123/public/img/logo.png').toString('base64')}`;
import { ICON, chk, jobs } from './jobs.mjs';
const page = (o) => `<style>${font}*{box-sizing:border-box;margin:0}
body{width:1280px;height:720px;overflow:hidden;font-family:SUIT;letter-spacing:-.025em;-webkit-font-smoothing:antialiased;color:#0f172a;
  background:radial-gradient(60% 80% at 82% 45%,${o.soft} 0%,transparent 60%),linear-gradient(135deg,#fbfcfe 0%,#f2f5fb 100%)}
.dots{position:absolute;right:0;top:0;width:700px;height:720px;background-image:radial-gradient(${o.a}33 1.6px,transparent 1.7px);background-size:26px 26px;-webkit-mask-image:radial-gradient(50% 55% at 60% 50%,#000,transparent 75%)}
.brand{position:absolute;left:100px;top:86px;display:flex;align-items:center;gap:16px;font-size:30px;font-weight:800}
.brand img{width:56px;height:56px;border-radius:12px;box-shadow:0 6px 16px rgba(47,102,255,.3)}
.brand i{width:1.5px;height:20px;background:#cbd5e1;margin:0 4px}
.brand span{font-weight:800;color:${o.a};font-size:24px;letter-spacing:.12em}
.t{position:absolute;left:100px;top:210px}
.t h1{font-size:124px;font-weight:900;line-height:1;letter-spacing:-.05em}
.t h1 em{font-style:normal;color:${o.a};position:relative}
.t h1 em::after{content:"";position:absolute;left:-4px;right:-4px;bottom:10px;height:28px;background:${o.a}26;border-radius:6px;z-index:-1}
.t p{margin-top:28px;font-size:38px;font-weight:600;color:#5b6576}
.chips{position:absolute;left:100px;bottom:80px;display:flex;gap:14px}
.chip{display:flex;align-items:center;gap:9px;height:64px;padding:0 26px 0 16px;border-radius:99px;background:#fff;box-shadow:0 1px 0 #e5e9f2,0 10px 24px -14px rgba(15,23,42,.25);font-size:26px;font-weight:700;color:#334155}
.chip i{width:34px;height:34px;border-radius:50%;background:${o.a};color:#fff;display:grid;place-items:center}.chip i svg{width:19px;height:19px}
.hero{position:absolute;left:820px;top:150px;width:330px;height:330px;border-radius:84px;background:linear-gradient(160deg,#ffffff,#f3f6fc);
  box-shadow:inset 0 2px 0 #fff,0 2px 0 #e6eaf3,0 60px 90px -40px ${o.a}88,0 30px 60px -30px rgba(15,23,42,.25);display:grid;place-items:center;transform:rotate(-5deg)}
.hero svg{width:190px;height:190px;filter:drop-shadow(0 16px 20px ${o.a}55)}
.float{position:absolute;display:flex;align-items:center;gap:14px;padding:18px 28px 18px 18px;border-radius:26px;background:rgba(255,255,255,.92);backdrop-filter:blur(8px);
  box-shadow:0 1px 0 #e6eaf3,0 24px 50px -24px rgba(15,23,42,.35)}
.float .b{width:58px;height:58px;border-radius:16px;display:grid;place-items:center;background:${o.a}1f;color:${o.a};font-size:28px;font-weight:900}
.float .b svg{width:30px;height:30px}
.float small{display:block;font-size:20px;color:#8a94a6;font-weight:700}.float b{font-size:29px;font-weight:850}
.f1{left:700px;top:480px}.f2{left:960px;top:80px}
.url{position:absolute;right:60px;bottom:40px;font-size:22px;font-weight:700;color:#94a3b8;letter-spacing:.02em}
</style>
<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="ga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.a2}"/><stop offset="1" stop-color="${o.a}"/></linearGradient></defs></svg>
<div class="dots"></div>
<div class="brand"><img src="${logo}">A+ DECO<i></i><span>${o.en}</span></div>
<div class="t"><h1><em>${o.hi}</em>${o.rest}</h1><p>${o.sub}</p></div>
<div class="chips">${o.chips.map((c) => `<span class="chip"><i>${chk}</i>${c}</span>`).join('')}</div>
<div class="hero"><svg viewBox="0 0 96 96">${ICON[o.icon](o.a, o.a2)}</svg></div>
<div class="float f1"><div class="b">${o.f1[0]}</div><div><small>${o.f1[1]}</small><b>${o.f1[2]}</b></div></div>
<div class="float f2"><div class="b">${o.f2[0]}</div><div><small>${o.f2[1]}</small><b>${o.f2[2]}</b></div></div>
<div class="url">dec0.shop</div>`;
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
for (const [n, o] of jobs) { await pg.setContent(page(o)); await pg.waitForTimeout(150); await pg.screenshot({ path: `out/${n}.jpg`, type: 'jpeg', quality: 88 }); }
await b.close(); console.log('ok');
