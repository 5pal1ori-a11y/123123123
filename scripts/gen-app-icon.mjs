// APK 런처 아이콘 생성 (개발용)
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const font = 'data:font/otf;base64,' + readFileSync(join(root, 'scripts/fonts/Pretendard-ExtraBold.otf')).toString('base64');
const html = `<html><head><style>@font-face{font-family:P;src:url(${font})}body{margin:0;background:transparent}</style></head><body>
<div style="width:192px;height:192px;border-radius:52px;background:linear-gradient(135deg,#FFE6F0,#F9C3D8 55%,#D5C3FB);display:flex;align-items:center;justify-content:center;position:relative;box-sizing:border-box;border:5px solid rgba(255,255,255,.8)">
<span style="font-family:P;font-size:86px;color:#C4537E;letter-spacing:-3px;margin-top:-4px">A<span style="color:#7B5BC6">+</span></span>
<span style="position:absolute;bottom:24px;font-family:P;font-size:20px;letter-spacing:4px;color:#C4537E">₩ DECO</span></div></body></html>`;
const b = await chromium.launch();
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, px] of Object.entries(sizes)) {
  const p = await b.newPage({ viewport: { width: 192, height: 192 }, deviceScaleFactor: px / 192 });
  await p.setContent(html); await p.evaluate(() => document.fonts.ready);
  mkdirSync(join(root, `android/res/mipmap-${d}`), { recursive: true });
  await p.locator('div').first().screenshot({ path: join(root, `android/res/mipmap-${d}/ic_launcher.png`), omitBackground: true });
}
// 디스코드 봇 프로필 사진용 512px
const ap = await b.newPage({ viewport: { width: 192, height: 192 }, deviceScaleFactor: 512 / 192 });
await ap.setContent(html.replace('border-radius:52px', 'border-radius:0')); await ap.evaluate(() => document.fonts.ready);
await ap.locator('div').first().screenshot({ path: join(root, 'bot-avatar.png') });
await b.close();
console.log('icons ok');
