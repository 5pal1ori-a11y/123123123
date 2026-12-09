// 자판기 배너 (입체 궤도형) → assets/shop_orbit.jpg (배경) + assets/shop_icon.png (가운데 아이콘 · 투명)
// 궤도 위 장식(실제 디스코드 장식)은 Worker 가 뒤쪽 → 아이콘 → 앞쪽 순서로 얹어요
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const AP = 'data:image/png;base64,' + readFileSync(join(here, 'assets/aplus_white.png')).toString('base64');
const fonts = `@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:500}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:800}`;
let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const bokeh = [...Array(22)].map(() => { const z = 6 + rnd() * 34; return `<i class="bk" style="left:${rnd() * 1280}px;top:${rnd() * 720}px;width:${z}px;height:${z}px;opacity:${.08 + rnd() * .22}"></i>`; }).join('');
const stars = [...Array(26)].map(() => `<i class="st" style="left:${rnd() * 1280}px;top:${rnd() * 720}px;opacity:${.3 + rnd() * .6};transform:scale(${.4 + rnd()})"></i>`).join('');
const bg = `<style>${fonts}*{margin:0;box-sizing:border-box}body{width:1280px;height:720px;overflow:hidden;position:relative;font-family:P;color:#fff;-webkit-font-smoothing:antialiased;
 background:radial-gradient(42% 52% at 50% 52%,#5aa8ff 0%,#2a6bff 38%,#1238d6 70%,#081a7a 100%)}
.rays{position:absolute;left:50%;top:52%;width:1800px;height:1800px;margin:-900px;background:repeating-conic-gradient(from 0deg,#ffffff0d 0 4deg,transparent 4deg 14deg);-webkit-mask:radial-gradient(circle,#000 0%,transparent 55%)}
.halo{position:absolute;left:50%;top:52%;width:620px;height:620px;margin:-310px;border-radius:50%;background:radial-gradient(circle,#bfe0ff99,#6fb0ff33 40%,transparent 68%)}
.bk{position:absolute;border-radius:50%;background:radial-gradient(circle,#cfe6ff,transparent 70%);filter:blur(1px)}
.st{position:absolute;width:3px;height:3px;border-radius:50%;background:#fff;box-shadow:0 0 6px #fff}
svg.orb{position:absolute;left:0;top:0}
.sp{position:absolute;width:30px;height:30px;background:#fff;clip-path:polygon(50% 0,58% 42%,100% 50%,58% 58%,50% 100%,42% 58%,0 50%,42% 42%);filter:drop-shadow(0 0 8px #fff)}
.vig{position:absolute;inset:0;background:radial-gradient(75% 85% at 50% 50%,transparent 55%,#030b4a99 100%)}
.w{position:absolute;left:62px;bottom:52px}.w small{display:flex;align-items:center;gap:10px;font-size:19px;font-weight:500;color:#d6e4ff;letter-spacing:.01em}.w small img{height:18px}
.w b{display:block;margin-top:8px;font-size:46px;font-weight:800;letter-spacing:-.04em;text-shadow:0 6px 24px #00104f88}
.badge{position:absolute;right:58px;top:50px;display:flex;align-items:center;gap:10px;padding:12px 22px;border-radius:30px;background:linear-gradient(180deg,#ffffff,#e6eeff);color:#0b2aa0;font-size:19px;font-weight:800;box-shadow:0 14px 34px -10px #00104faa,inset 0 -2px 0 #c9d8ff}
.badge i{width:10px;height:10px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 4px #22c55e33}
.chip{position:absolute;left:58px;top:50px;display:flex;align-items:center;gap:8px;padding:10px 18px;border-radius:24px;background:#ffffff1f;border:1px solid #ffffff40;font-size:16px;font-weight:800;backdrop-filter:blur(6px)}
</style><body><div class="rays"></div><div class="halo"></div>${bokeh}${stars}
<svg class="orb" width="1280" height="720" viewBox="0 0 1280 720"><defs>
 <linearGradient id="og" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity=".05"/></linearGradient>
 <filter id="gl"><feGaussianBlur stdDeviation="3"/></filter></defs>
 <g transform="rotate(-9 640 372)"><ellipse cx="640" cy="372" rx="500" ry="175" fill="none" stroke="#9fd0ff" stroke-width="6" opacity=".35" filter="url(#gl)"/><ellipse cx="640" cy="372" rx="500" ry="175" fill="none" stroke="url(#og)" stroke-width="2"/></g>
 <g transform="rotate(10 640 372)"><ellipse cx="640" cy="372" rx="345" ry="118" fill="none" stroke="url(#og)" stroke-width="1.6" stroke-dasharray="4 8"/></g>
</svg>
<i class="sp" style="left:150px;top:150px"></i><i class="sp" style="left:1090px;top:610px;transform:scale(.7)"></i><i class="sp" style="left:1180px;top:250px;transform:scale(.45)"></i><i class="sp" style="left:700px;top:110px;transform:scale(.4)"></i>
<div class="vig"></div>
<div class="w"><small><img src="${AP}">디스코드 장식을 빠르고 안전하게</small><b>A+ DECO 자판기</b></div></body>`;
// 가운데 아이콘 (투명 배경 · 그림자 · 광택)
const icon = `<style>*{margin:0}body{width:1280px;height:720px;background:transparent;position:relative}
.sh{position:absolute;left:520px;top:520px;width:240px;height:40px;border-radius:50%;background:radial-gradient(ellipse,#00104f99,transparent 70%);filter:blur(6px)}
.c{position:absolute;left:510px;top:242px;width:260px;height:260px;border-radius:74px;background:linear-gradient(150deg,#ffffff 0%,#eef3ff 55%,#cfdcff 100%);
 box-shadow:0 50px 90px -24px #00104fdd,0 0 0 1px #ffffff,inset 0 -10px 24px #2a6bff33,inset 0 6px 10px #ffffffcc,0 0 80px 10px #9fd0ff55;display:grid;place-items:center;overflow:hidden}
.c::before{content:"";position:absolute;left:-30%;top:-60%;width:160%;height:100%;background:linear-gradient(180deg,#ffffffcc,#ffffff00);transform:rotate(-12deg)}
.c img{position:relative;width:168px;filter:brightness(0) saturate(100%) invert(18%) sepia(95%) saturate(4200%) hue-rotate(222deg) drop-shadow(0 6px 10px #1d4ff055)}
</style><body><div class="sh"></div><div class="c"><img src="${AP}"></div></body>`;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>${bg}</html>`); await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: join(here, 'assets/shop_orbit.jpg'), type: 'jpeg', quality: 92 });
await p.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>${icon}</html>`);
await p.screenshot({ path: join(here, 'assets/shop_icon.png'), omitBackground: true });
await b.close(); console.log('ok');
