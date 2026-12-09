// 환영 이미지 배경 (고정 부분만) + 글자 · 프로필 자리 좌표 → assets/wl_*.jpg, assets/wl_slots.json
// 장식 · 프로필 사진 · 이름 · 순번은 Worker 가 그릴 때 넣어요 (실제 디스코드 장식 그림)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, '..', 'package.json'))('playwright');
const F = (n) => 'data:font/otf;base64,' + readFileSync(join(here, '..', 'scripts/fonts', n)).toString('base64');
const AP = 'data:image/png;base64,' + readFileSync(join(here, 'assets/aplus_white.png')).toString('base64');
const fonts = `@font-face{font-family:P;src:url(${F('SUIT-Bold.otf')});font-weight:500}@font-face{font-family:P;src:url(${F('SUIT-Heavy.otf')});font-weight:800}`;
const base = `${fonts}*{margin:0;box-sizing:border-box}body{width:1200px;height:675px;overflow:hidden;position:relative;font-family:P;color:#fff;-webkit-font-smoothing:antialiased}[data-slot]{visibility:hidden}`;
// 배경 장식 자리 (x, y, 크기, 기울기, 투명도, 흐림) · 모든 모양 공통
export const SCATTER = [[90, 110, 120, -12, .6, 1.5], [1090, 120, 130, 10, .6, 1.5], [210, 560, 110, 8, .55, 1.5], [1000, 560, 120, -8, .6, 1.5], [330, 90, 80, 6, .4, 2.5],
  [880, 85, 84, -6, .4, 2.5], [60, 340, 84, 0, .35, 2.5], [1150, 350, 80, 0, .35, 2.5], [440, 610, 70, 0, .3, 2.5], [770, 615, 74, 10, .3, 2.5]];
const S = {
  center: { avatar: { cx: 600, cy: 215, d: 196 }, html: `<style>${base}
body{background:radial-gradient(60% 70% at 50% 45%,#3b2a8a,#120a33 60%,#07051a)}
.glow{position:absolute;left:50%;top:230px;width:520px;height:520px;margin:-260px;border-radius:50%;background:radial-gradient(circle,#8b5cf680,transparent 65%);filter:blur(20px)}
h1{position:absolute;top:388px;left:100px;right:100px;text-align:center;font-size:64px;font-weight:800;letter-spacing:-.04em;line-height:1.2}
p{position:absolute;top:478px;left:0;right:0;text-align:center;font-size:24px;font-weight:500;color:#cfc8f5}
.pill{position:absolute;top:536px;left:400px;width:400px;height:46px;font-size:19px;line-height:46px;text-align:center}
.logo{position:absolute;top:34px;left:40px;display:flex;align-items:center;gap:12px;font-size:22px;font-weight:800}.logo img{height:26px}
</style><body><div class="glow"></div><div class="logo"><img src="${AP}">A+ DECO</div>
<h1 data-slot="title" data-a="m" data-z="64">가</h1><p>A+ DECO에 오신 걸 진심으로 환영해요</p><div class="pill" data-slot="pill" data-a="pill" data-z="19">가</div></body>` },
  side: { skip: [6], avatar: { cx: 905, cy: 330, d: 232 }, html: `<style>${base}
body{background:linear-gradient(120deg,#050b24 0%,#0b1c5c 55%,#1d4ff0 100%)}
.sh{position:absolute;inset:0;background:radial-gradient(40% 60% at 78% 50%,#5fa8ff66,transparent 70%)}
.logo{position:absolute;top:150px;left:80px;display:flex;align-items:center;gap:14px;font-size:24px;font-weight:800;letter-spacing:.06em;color:#bcd2ff}.logo img{height:28px}
h1{position:absolute;top:200px;left:76px;width:660px;font-size:84px;line-height:1.05;font-weight:800;letter-spacing:-.045em}
h1 span{display:block}
p{position:absolute;top:410px;left:80px;font-size:24px;font-weight:500;color:#b9c8f0}
.tags{position:absolute;top:470px;left:80px;width:600px;height:42px;font-size:18px;line-height:42px}
</style><body><div class="sh"></div><div class="logo"><img src="${AP}">A+ DECO</div>
<h1><span data-slot="title" data-a="l" data-z="84">가</span><span>환영해요!</span></h1><p>프로필 꾸미기는 A+ DECO에서 시작해요</p>
<div class="tags" data-slot="tags" data-a="tags" data-z="18">가</div></body>` },
  card: { avatar: { cx: 320, cy: 315, d: 176 }, html: `<style>${base}
body{background:#000}
.glow{position:absolute;left:-10%;right:-10%;top:400px;height:420px;background:radial-gradient(50% 50% at 50% 40%,#ff5fa8cc,#ff5fa844 45%,transparent 72%);filter:blur(30px)}
.card{position:absolute;left:170px;top:150px;width:860px;height:330px;border-radius:36px;background:linear-gradient(180deg,#141519f0,#101114f0 60%,#ff5fa833);border:1.5px solid #ffffff1f;box-shadow:0 18px 60px -8px #ff5fa8aa,inset 0 -2px 0 #ffb3d6cc}
.logo{position:absolute;top:58px;left:0;right:0;display:flex;justify-content:center;align-items:center;gap:14px;font-size:34px;font-weight:800}.logo img{height:38px}
.wl{position:absolute;top:258px;left:442px;font-size:20px;font-weight:500;color:#9a9ca5;letter-spacing:.08em}
h1{position:absolute;top:290px;left:440px;width:560px;font-size:58px;font-weight:800;letter-spacing:-.04em;line-height:1.1}
p{position:absolute;top:388px;left:442px;width:560px;font-size:21px;font-weight:500;line-height:1.3}
.cap{position:absolute;top:548px;left:0;right:0;text-align:center;font-size:40px;font-weight:800;letter-spacing:-.03em;text-shadow:0 4px 30px #ff5fa8}
</style><body><div class="glow"></div><div class="logo"><img src="${AP}">A+ DECO</div><div class="card"></div>
<div class="wl">WELCOME</div><h1 data-slot="title" data-a="l" data-z="58">가</h1><p data-slot="sub" data-a="l" data-z="21">가</p>
<div class="cap">환영해요! 🎉</div></body>` },
};
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1200, height: 675 } });
const out = { scatter: SCATTER, styles: {} };
for (const [k, st] of Object.entries(S)) {
  await p.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>${st.html}</html>`);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: join(here, `assets/wl_${k}.jpg`), type: 'jpeg', quality: 90 });
  const slots = await p.evaluate(() => [...document.querySelectorAll('[data-slot]')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.slot, a: el.dataset.a, z: +el.dataset.z, x: r.left, y: r.top, w: r.width, h: r.height }; }));
  out.styles[k] = { avatar: st.avatar, skip: st.skip || [], slots };
}
await b.close();
writeFileSync(join(here, 'assets/wl_slots.json'), JSON.stringify(out, null, 1));
console.log('ok');
