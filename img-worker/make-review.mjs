// 후기 이미지 배경 (따옴표형 · 고정 부분만) → assets/rv_quote.jpg  · 별 · 후기 글 · 이름 줄은 Worker 가 그려요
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
background:radial-gradient(70% 90% at 50% 0%,#ff9a3c55,transparent 60%),radial-gradient(60% 80% at 100% 100%,#ff4f8b55,transparent 60%),linear-gradient(160deg,#1a0b2e,#2b0f3a 50%,#3a1030)}
.qm{position:absolute;left:70px;top:30px;font-size:300px;font-weight:800;line-height:1;color:#ffffff10}
.qm2{position:absolute;right:70px;bottom:-120px;font-size:300px;font-weight:800;line-height:1;color:#ffffff10}
.logo{position:absolute;top:40px;left:50px;display:flex;align-items:center;gap:12px;font-size:22px;font-weight:800}.logo img{height:26px}
.tag{position:absolute;top:36px;right:50px;padding:8px 18px;border-radius:20px;background:#ffffff18;font-size:18px;font-weight:500}
</style><body><div class="qm">“</div><div class="qm2">”</div><div class="logo"><img src="${AP}">A+ DECO</div><div class="tag">구매 후기</div></body>`;
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 675 } });
await p.setContent(`<!doctype html><html><head><meta charset="utf-8"></head>${html}</html>`); await p.evaluate(() => document.fonts.ready);
await p.screenshot({ path: join(here, 'assets/rv_quote.jpg'), type: 'jpeg', quality: 90 });
await b.close(); console.log('ok');
