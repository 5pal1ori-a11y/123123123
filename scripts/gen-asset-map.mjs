// public/ 의 이미지·APK를 워커 번들에 넣기 위한 import 목록 생성 → src/assets.js
import { readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = ['img', 'emoji', 'app'].flatMap((d) => readdirSync(join(root, 'public', d)).map((f) => `${d}/${f}`)).sort();
const lines = ['// 자동 생성: node scripts/gen-asset-map.mjs', ''];
files.forEach((f, i) => lines.push(`import a${i} from '../public/${f}';`));
lines.push('', 'export default {');
files.forEach((f, i) => lines.push(`  '/${f}': a${i},`));
lines.push('};', '');
writeFileSync(join(root, 'src/assets.js'), lines.join('\n'));
console.log(`assets ${files.length}개`);
