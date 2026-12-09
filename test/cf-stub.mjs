// node 테스트용: 'cloudflare:workers' 대체 + png/jpg/apk 를 ArrayBuffer 모듈로 로드
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function resolve(spec, ctx, next) {
  if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,export class DurableObject{constructor(ctx,env){this.ctx=ctx;this.env=env}}', shortCircuit: true };
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  if (/\\.(png|jpg|apk)$/.test(url)) {
    const b64 = readFileSync(fileURLToPath(url)).toString('base64');
    return { format: 'module', shortCircuit: true, source: 'export default Uint8Array.from(atob("' + b64 + '"), (c) => c.charCodeAt(0)).buffer;' };
  }
  if (url.endsWith('.html')) {
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(readFileSync(fileURLToPath(url), 'utf8')) + ';' };
  }
  return next(url, ctx);
}`));
