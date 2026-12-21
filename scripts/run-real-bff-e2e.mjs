import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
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

const INDEX_HTML_PATH = path.join(WEB_DIST_DIR, 'index.html');

function collectStaticFiles(rootDir, currentDir = rootDir, map = new Map()) {
  if (!fs.existsSync(currentDir)) return map;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectStaticFiles(rootDir, fullPath, map);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).replaceAll(path.sep, '/');
      map.set(`/${rel}`, fullPath);
    }
  }
  return map;
}

const STATIC_FILES = collectStaticFiles(WEB_DIST_DIR);

function shouldProxyPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/health/') ||
    pathname.startsWith('/socket.io/') ||
    pathname.startsWith('/ws/')
  );
}

function serveStaticFile(reqPath, res) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  const normalized = decodedPath === '/' ? '/index.html' : decodedPath;
  let targetPath = STATIC_FILES.get(normalized);
  if (!targetPath) {
    if (path.posix.extname(normalized)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    targetPath = INDEX_HTML_PATH;
  }
  const ext = path.extname(targetPath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
  });
  fs.createReadStream(targetPath).pipe(res);
}

function formatRawUpgradeRequest(req) {
  const lines = [`${req.method ?? 'GET'} ${req.url ?? '/'} HTTP/${req.httpVersion}`];
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i];
    const value = req.rawHeaders[i + 1] ?? '';
    const outValue = name?.toLowerCase() === 'host' ? `127.0.0.1:${API_PORT}` : value;
    lines.push(`${name}: ${outValue}`);
  }
  return `${lines.join('\r\n')}\r\n\r\n`;
}

function proxyWebSocketUpgrade(req, clientSocket, head) {
  const pathname = (req.url ?? '/').split('?')[0] ?? '/';
  if (!shouldProxyPath(pathname)) {
    clientSocket.destroy();
    return;
  }
  const upstream = net.connect(API_PORT, '127.0.0.1', () => {
    upstream.write(formatRawUpgradeRequest(req));
    if (head.length > 0) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  const teardown = () => {
    upstream.destroy();
    clientSocket.destroy();
  };
  upstream.on('error', teardown);
  clientSocket.on('error', teardown);
  upstream.on('close', () => clientSocket.destroy());
  clientSocket.on('close', () => upstream.destroy());
}

function startProxyServer() {
  const server = http.createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    if (shouldProxyPath(pathname)) {
      proxyHttpRequest(req, res);
      return;
    }
    serveStaticFile(pathname, res);
  });
  server.on('upgrade', proxyWebSocketUpgrade);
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
