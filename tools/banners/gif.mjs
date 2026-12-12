// 움직이는 흑백 배너 (도트 웨이브 · 800×450 GIF · 3초 반복): SUIT_WOFF2=<글꼴 경로> node tools/banners/gif.mjs [이름,이름…]
// → static/img/<이름>.gif (Workers 정적 파일 · 번들 용량에 안 들어가요) · 바꾼 뒤 src/ui.js 의 GIF_V 를 올려요
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON, jobs } from './jobs.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const { chromium } = createRequire(join(root, 'package.json'))('playwright');
const F = process.env.SUIT_WOFF2 || join(here, 'SUIT-Variable.woff2');
const font = `@font-face{font-family:SUIT;src:url(data:font/woff2;base64,${readFileSync(F).toString('base64')}) format('woff2');font-weight:100 900}`;
const mark = `data:image/png;base64,${readFileSync(join(root, 'img-worker/assets/aplus_white.png')).toString('base64')}`;
const D = 3, FPS = 20, N = D * FPS;
const icon = (k) => `<svg viewBox="0 0 96 96" width="100%" height="100%"><defs><linearGradient id="ga" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a0a0a"/><stop offset="1" stop-color="#555"/></linearGradient></defs>${ICON[k]('#0a0a0a', '#0a0a0a')}</svg>`;
const dots = [];
for (let r = 0; r < 15; r++) for (let c = 0; c < 16; c++) {
  const d = Math.hypot(c - 12, r - 7);
  dots.push(`<i style="left:${640 + c * 40}px;top:${70 + r * 40}px;animation-delay:${(-d * 0.18).toFixed(2)}s"></i>`);
}
const page = (o) => `<style>${font}*{box-sizing:border-box;margin:0}
body{width:1280px;height:720px;overflow:hidden;position:relative;font-family:SUIT;letter-spacing:-.03em;-webkit-font-smoothing:antialiased;background:#090909;color:#fff}
i{position:absolute;width:8px;height:8px;margin:-4px;border-radius:50%;background:#fff;animation:wv ${D}s ease-in-out infinite}
@keyframes wv{0%,100%{transform:scale(.35);opacity:.18}50%{transform:scale(1.5);opacity:.95}}
.fade{position:absolute;inset:0;background:linear-gradient(90deg,#090909 46%,#09090900 70%)}
.b{position:absolute;left:90px;top:76px;display:flex;align-items:center;gap:14px;font-size:28px;font-weight:800;letter-spacing:-.01em}.b img{height:34px}
.lab{position:absolute;left:92px;top:232px;font-size:24px;font-weight:700;letter-spacing:.26em;color:#7a7a7a}
h1{position:absolute;left:88px;top:274px;font-size:150px;font-weight:900;letter-spacing:-.055em;line-height:1.05;white-space:nowrap}
p{position:absolute;left:92px;top:462px;font-size:38px;font-weight:500;color:#8f8f8f;white-space:nowrap}
.ic{position:absolute;right:180px;top:250px;width:200px;height:200px;border-radius:56px;background:#fff;display:grid;place-items:center;box-shadow:0 0 0 14px #090909}.ic div{width:116px;height:116px}
</style>${dots.join('')}<div class="fade"></div><div class="b"><img src="${mark}">A+ DECO</div><div class="lab">${o.en}</div>
<h1>${o.hi}${o.rest}</h1><p>${o.sub}</p><div class="ic"><div>${icon(o.icon)}</div></div>`;
// 글자가 점 영역(오른쪽)으로 넘어가지 않게 줄여요
const fit = () => { for (const [sel, max] of [['h1', 600], ['p', 620]]) { const e = document.querySelector(sel); let z = parseFloat(getComputedStyle(e).fontSize); while (e.scrollWidth > max && z > 20) e.style.fontSize = `${--z}px`; } };
const only = process.argv[2]?.split(',');
const out = join(root, 'static/img');
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
for (const [n, o] of jobs.filter(([n]) => !only || only.includes(n))) {
  const dir = join(here, `_f_${n}`); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir);
  await pg.setContent(page(o)); await pg.evaluate(fit); await pg.waitForTimeout(150);
  for (let i = 0; i < N; i++) {
    await pg.evaluate((ms) => document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ms; }), i * 1000 / FPS);
    await pg.screenshot({ path: join(dir, `${String(i).padStart(3, '0')}.png`) });
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(dir, '%03d.png'), '-vf',
    'scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', join(out, `${n}.gif`)]);
  rmSync(dir, { recursive: true, force: true });
  console.log(n);
}
await b.close();
