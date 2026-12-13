import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

export function findBrowserExecutable() {
  const envBin = process.env.CHROME_BIN?.trim();
  const candidates = [
    ...(envBin ? [envBin] : []),
    String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`,
    String.raw`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
    String.raw`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
    String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function writeJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function handleApiMock(pathname, res) {
  if (pathname === '/api/v1/auth/session') {
    writeJson(res, 200, {
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: {
        id: '550e8400-e29b-41d4-a716-446655440000',
        username: 'PerfLabRunner',
        email: 'perf@covenant.dev',
        emailVerifiedAt: new Date().toISOString(),
        mfaEnabled: false,
        hasPassword: true,
        role: 'ADMIN',
        lastMapId: 'porto-alvor',
        lastX: 0,
        lastY: 0,
        createdAt: new Date().toISOString(),
      },
    });
    return true;
  }
  const simple = {
    '/api/v1/auth/providers': [200, { googleEnabled: false, webauthnEnabled: false }],
    '/api/v1/characters': [200, { items: [], total: 0 }],
    '/api/v1/system/bootstrap': [200, { service: 'covenant-api', phase: 'phase-2', modules: [] }],
    '/health/ready': [200, { status: 'ok', service: 'covenant-api' }],
  };
  if (simple[pathname]) {
    const [status, body] = simple[pathname];
    writeJson(res, status, body);
    return true;
  }
  if (pathname.startsWith('/api/v1/telemetry/')) {
    writeJson(res, 202, { accepted: true, count: 1, correlationId: null });
    return true;
  }
  return false;
}

function serveStatic(distDir, pathname, res) {
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let target = path.resolve(distDir, relPath);
  if (!target.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (path.extname(relPath)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    target = path.join(distDir, 'index.html');
  }
  const ext = path.extname(target);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
}

export async function startPerfLabServer(distDir) {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error(`Build ausente em ${distDir}. Rode "npm run build:web" antes.`);
  }
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    if (!handleApiMock(pathname, res)) {
      serveStatic(distDir, pathname, res);
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Falha ao abrir porta loopback para perf:world.');
  }
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

export async function installSoloWorldSocket(page) {
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    ws.send('0{"sid":"perf-lab","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
    ws.onMessage((msg) => {
      if (typeof msg !== 'string') return;
      if (msg === '2') ws.send('3');
      else if (msg.startsWith('40/ws/world-sync')) ws.send('40/ws/world-sync,{"sid":"perf-sync"}');
      else if (msg.startsWith('40')) ws.send('40/ws/world,{"sid":"perf-world"}');
    });
  });
}
