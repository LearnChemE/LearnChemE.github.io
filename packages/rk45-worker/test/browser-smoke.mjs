// Browser smoke test: serves the package over HTTP, opens examples/browser.html
// in headless Chrome via the DevTools protocol, and waits for "DONE".
// No dependencies (Node >= 22 for the global WebSocket).
// Usage: node test/browser-smoke.mjs [--url=http://...] [--chrome=path]
//   --url: check an already-served page instead (it must fill #out and end with "DONE")
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, normalize } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const p = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
  let body;
  try { body = await readFile(p); } catch { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }).end(body);
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const arg = (k) => process.argv.find((x) => x.startsWith(`--${k}=`))?.slice(k.length + 3);
const pageUrl = arg('url') ?? `http://127.0.0.1:${server.address().port}/examples/browser.html`;

const profile = await mkdtemp(join(tmpdir(), 'rk45-chrome-'));
const chrome = spawn(arg('chrome') ?? 'google-chrome', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run',
  `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let code = 1;
try {
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    chrome.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    chrome.once('exit', () => reject(new Error('chrome exited')));
    setTimeout(() => reject(new Error('chrome did not start')), 20000);
  });
  const targets = await (await fetch(wsUrl.replace(/^ws/, 'http').replace(/\/devtools\/browser\/.*/, '/json'))).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const waiting = new Map();
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq; waiting.set(id, resolve); ws.send(JSON.stringify({ id, method, params }));
  });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m.result); waiting.delete(m.id); }
    else if (m.method === 'Runtime.consoleAPICalled') console.log('[console]', m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Runtime.exceptionThrown') console.log('[exception]', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  await send('Runtime.enable');
  await send('Page.navigate', { url: pageUrl });
  const deadline = Date.now() + 30000;
  let text = '';
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    const r = await send('Runtime.evaluate', { expression: "document.getElementById('out')?.textContent ?? ''" });
    text = r?.result?.value ?? '';
    if (/DONE|FAILED/.test(text)) break;
  }
  console.log(text);
  code = /\nDONE$/.test(text) ? 0 : 1;
  ws.close();
} catch (e) {
  console.error(e.message);
} finally {
  chrome.kill();
  server.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
process.exit(code);
