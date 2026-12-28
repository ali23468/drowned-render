// Repo-relative copy of /workspace/work/v4_upgrade/render.mjs (same seek-per-frame logic, same capture settings).
// Routes: /w/ -> <repo>/w/   /f/ -> <repo>/f/   /nm/ -> <repo>/w/hark-pipeline/motion/node_modules/   / -> page dir
// Chrome: $CHROME_PATH (runner) or /tmp/chs/headless_shell (Hark sandbox).
// usage: node render.mjs <page.html> <out.(mp4|mov)> <frames> <w> <h> '<json params>' [--alpha] [--start N] [--jpgdir dir] [--one]
import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
const R = path.dirname(fileURLToPath(import.meta.url)) + '/';
const pm = await import('puppeteer-core').catch(() =>
  import(process.env.PPTR_MODULE || '/workspace/hark-pipeline/motion/node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js'));
const puppeteer = pm.default || pm;
const [, , page_, out, framesS, wS, hS, paramsS = '{}', ...rest] = process.argv;
const alpha = rest.includes('--alpha'); const frames = +framesS, W = +wS, H = +hS;
const si = rest.indexOf('--start'); const start = si >= 0 ? +rest[si + 1] : 0;
const vi = rest.indexOf('--vf'); const vf = vi >= 0 ? ['-vf', rest[vi + 1]] : [];
const di = rest.indexOf('--jpgdir'); const jpgdir = di >= 0 ? rest[di + 1] : null;
const ROOTS = { '/w/': R + 'w/', '/f/': R + 'f/', '/t/': os.tmpdir() + '/', '/nm/': R + 'w/hark-pipeline/motion/node_modules/',
  '/': path.dirname(path.resolve(page_)) + '/' };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json', '.css': 'text/css', '.glsl': 'text/plain', '.bin': 'application/octet-stream' };
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  const k = Object.keys(ROOTS).find(k => u.startsWith(k));
  const f = ROOTS[k] + u.slice(k.length);
  fs.readFile(f, (e, d) => { if (e) { if (!u.endsWith('favicon.ico')) console.error('[404]', u);
    if (/\.(m?js|json|html)$/.test(u)) { console.error('missing required file, aborting'); process.exit(4); } r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
}).listen(0);
const port = srv.address().port;
const exe = process.env.CHROME_PATH || '/tmp/chs/headless_shell';
const br = await puppeteer.launch({ executablePath: exe, headless: true,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage',
    '--font-render-hinting=none', '--force-color-profile=srgb', `--window-size=${W},${H}`] });
const pg = await br.newPage();
await pg.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
pg.on('console', m => { const t = m.text(); if (!t.includes('GPU stall')) console.error('[page]', t); });
pg.on('pageerror', e => console.error('[pageerror]', e.message));
await pg.goto(`http://127.0.0.1:${port}/${path.basename(page_)}#` + encodeURIComponent(paramsS), { waitUntil: 'load', timeout: 120000 });
await pg.waitForFunction('window.__ready === true', { timeout: 300000, polling: 200 });
let ff = null;
if (!jpgdir) {
  const enc = alpha ? ['-c:v', 'qtrle', '-pix_fmt', 'argb'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p'];
  ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', '24', '-c:v', alpha ? 'png' : 'mjpeg', '-i', '-', ...vf, ...enc, '-r', '24', out],
    { stdio: ['pipe', 'inherit', 'inherit'] });
} else fs.mkdirSync(jpgdir, { recursive: true });
const t0 = Date.now();
const endF = rest.includes("--one") ? start + 1 : frames;
for (let i = start; i < endF; i++) {
  await pg.evaluate(async (i) => { await window.__seek(i); }, i);
  const buf = await pg.screenshot(alpha ? { type: 'png', omitBackground: true } : { type: 'jpeg', quality: 94 });
  if (jpgdir) fs.writeFileSync(`${jpgdir}/f${String(i).padStart(4, '0')}.jpg`, buf);
  else if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  if (i % 24 === 0) console.error(`frame ${i}/${frames} ${((Date.now() - t0) / (i - start + 1)).toFixed(0)} ms/f`);
}
if (ff) { ff.stdin.end(); await new Promise(r => ff.on('close', r)); }
await br.close(); srv.close();
console.error(`done ${out} frames ${start}-${endF - 1} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
