// 웹 상품 카드용 다크 썸네일 (720x720) → public/img/p_*.jpg
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const { chromium } = createRequire(join(root, 'package.json'))('playwright');
const ICON = {
  crown: '<path d="M14 40 L20 8 L34 24 L50 6 L66 24 L80 8 L86 40 Z"/><path d="M14 40 H86 V52 H14 Z"/>',
  palette: '<path d="M50 14 C30 14 16 28 16 46 C16 58 25 64 34 64 C40 64 42 60 42 56 C42 50 48 50 52 54 C56 58 64 58 70 52 C80 42 76 14 50 14 Z"/><circle cx="34" cy="34" r="4.5"/><circle cx="50" cy="28" r="4.5"/><circle cx="64" cy="36" r="4.5"/>',
  box: '<path d="M50 10 L84 28 V60 L50 78 L16 60 V28 Z"/><path d="M16 28 L50 46 L84 28 M50 46 V78"/>',
  rocket: '<path d="M50 8 C64 20 68 38 64 56 H36 C32 38 36 20 50 8 Z"/><path d="M36 56 L26 68 M64 56 L74 68 M44 72 L50 82 L56 72"/><circle cx="50" cy="34" r="7"/>',
  gift: '<rect x="18" y="38" width="64" height="44" rx="5"/><path d="M14 38 H86 M50 38 V82"/><path d="M50 38 C38 38 28 32 31 23 C34 14 46 20 50 38 C54 20 66 14 69 23 C72 32 62 38 50 38 Z"/>',
};
const GLOW = { crown:'#6472FF', palette:'#c084fc', box:'#ffb020', rocket:'#f472b6', gift:'#5ec8ff' };
const tile = (ic) => `<!doctype html><meta charset=utf-8><body style="margin:0"><div style="position:relative;width:720px;height:720px;overflow:hidden;background:radial-gradient(120% 120% at 70% 20%,${GLOW[ic]}2e,transparent 60%),linear-gradient(150deg,#1a1726,#141020 60%,#0f0c18)">
<div style="position:absolute;width:560px;height:560px;left:-180px;bottom:-220px;border-radius:50%;background:radial-gradient(circle,${GLOW[ic]}22,transparent 62%)"></div>
<div style="position:absolute;inset:0;display:grid;place-items:center">
<svg width="300" height="300" viewBox="0 0 100 100" fill="none" stroke="#fff" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" style="filter:drop-shadow(0 12px 30px #0008);opacity:.96">${ICON[ic]}</svg></div>
<div style="position:absolute;width:10px;height:10px;left:150px;top:160px;background:#fff;border-radius:50%;box-shadow:0 0 12px #fff,420px 300px 0 -2px #fff,-40px 360px 0 -3px #fff;opacity:.7"></div>
</div></body>`;
const TILES = [['p_pick','palette'],['p_random','gift'],['p_bundle','box'],['p_boost','rocket'],['p_nitro','crown']];
const b = await chromium.launch(); const p = await b.newPage({ viewport:{width:720,height:720}, deviceScaleFactor:1 });
for (const [file, ic] of TILES) { await p.setContent(tile(ic)); await p.screenshot({ path: join(process.env.OUT || join(root,'public/img'), `${file}.jpg`), type:'jpeg', quality:88 }); }
await b.close(); console.log('dark tiles done');
