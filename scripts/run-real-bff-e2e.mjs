import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const API_PORT = Number(process.env.API_PORT || 3000);
const WEB_PORT = Number(process.env.REAL_BFF_WEB_PORT || 4200);
const WEB_DIST_DIR = path.join(REPO_ROOT, 'apps', 'web', 'dist', 'covenant-web', 'browser');
const ADMIN_EMAIL = process.env.COVENANT_REAL_ADMIN_EMAIL || 'ci-real-bff-admin@covenant.local';
const ADMIN_USERNAME = 'CiRealAdmin';
const ADMIN_PASSWORD = process.env.COVENANT_REAL_ADMIN_PASSWORD || randomBytes(18).toString('hex');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

const apiRequire = createRequire(path.join(REPO_ROOT, 'apps', 'api', 'package.json'));
const { PrismaClient } = apiRequire('@prisma/client');
const argon2 = apiRequire('argon2');

async function waitForUrl(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  const poll = async () => {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until API accepts connections
    }
    if (Date.now() >= deadline) {
      throw new Error(`[real-bff-e2e] Timeout aguardando ${url}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await poll();
  };
  await poll();
}

function proxyHttpRequest(req, res) {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: API_PORT,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${API_PORT}` },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) res.writeHead(502);
    res.end('Upstream unavailable');
  });
  req.pipe(proxyReq);
}

function serveStaticFile(reqPath, res) {
  const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  let targetPath = path.resolve(WEB_DIST_DIR, relPath);
  if (!targetPath.startsWith(WEB_DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    if (path.extname(relPath)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    targetPath = path.join(WEB_DIST_DIR, 'index.html');
  }
  const ext = path.extname(targetPath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
  });
  fs.createReadStream(targetPath).pipe(res);
}

function startProxyServer() {
  const server = http.createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    if (pathname.startsWith('/api/') || pathname.startsWith('/health/')) {
      proxyHttpRequest(req, res);
      return;
    }
    serveStaticFile(pathname, res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(WEB_PORT, '127.0.0.1', () => resolve(server));
  });
}

function runPlaywright() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        path.join(REPO_ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
        'test',
        'e2e/real-bff.e2e.ts',
      ],
      {
        cwd: path.join(REPO_ROOT, 'apps', 'web'),
        stdio: 'inherit',
        env: {
          ...process.env,
          COVENANT_REAL_BFF_URL: `http://127.0.0.1:${WEB_PORT}`,
          COVENANT_REAL_ADMIN_EMAIL: ADMIN_EMAIL,
          COVENANT_REAL_ADMIN_PASSWORD: ADMIN_PASSWORD,
        },
      },
    );
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`[real-bff-e2e] Playwright encerrou com código ${code ?? 'null'}.`));
    });
  });
}

async function main() {
  const prisma = new PrismaClient();
  const passwordHash = await argon2.hash(ADMIN_PASSWORD, {
    type: argon2.argon2id,
  });
  const admin = await prisma.account.upsert({
    where: { email: ADMIN_EMAIL },
    update: {
      passwordHash,
      role: 'ADMIN',
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
    },
    create: {
      email: ADMIN_EMAIL,
      username: ADMIN_USERNAME,
      passwordHash,
      role: 'ADMIN',
      emailVerifiedAt: new Date(),
      mfaEnabled: false,
    },
    select: { id: true },
  });

  const apiProc = spawn(
    process.execPath,
    [path.join(REPO_ROOT, 'apps', 'api', 'dist', 'main.js')],
    {
      cwd: path.join(REPO_ROOT, 'apps', 'api'),
      stdio: 'inherit',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        API_PORT: String(API_PORT),
        CORS_ORIGINS: `http://127.0.0.1:${WEB_PORT},http://localhost:${WEB_PORT}`,
        COOKIE_SECURE: 'false',
      },
    },
  );
  let proxyServer = null;
  try {
    await waitForUrl(`http://127.0.0.1:${API_PORT}/health/ready`);
    proxyServer = await startProxyServer();
    await runPlaywright();
  } finally {
    proxyServer?.close();
    apiProc.kill('SIGTERM');
    await prisma.account.delete({ where: { id: admin.id } }).catch(() => undefined);
    await prisma.$disconnect().catch(() => undefined);
  }
}

await main();
