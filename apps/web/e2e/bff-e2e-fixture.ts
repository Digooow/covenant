import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test as base } from '@playwright/test';
import type { CharacterSheet, DevkitAgentThreadDetail } from '@covenant/shared';
import { handleE2eCharacterRoute } from './bff-e2e-character.data';
import { handleE2eDevkitRoute } from './bff-e2e-devkit.data';

const DIST_DIR = path.resolve(__dirname, '..', 'dist', 'covenant-web', 'browser');

const MIME_TYPES: Readonly<Record<string, string>> = {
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

function createAccountPayload() {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    username: 'KaelNorte',
    email: 'kael@covenant.dev',
    emailVerifiedAt: new Date().toISOString(),
    mfaEnabled: false,
    hasPassword: true,
    role: 'PLAYER',
    lastMapId: 'covenant-haven',
    lastX: 400,
    lastY: 320,
    createdAt: new Date().toISOString(),
  };
}

function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

function writeJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function serveStaticAsset(pathname: string, res: http.ServerResponse): void {
  const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  let targetPath = path.resolve(DIST_DIR, relPath);
  if (!targetPath.startsWith(DIST_DIR)) {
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
    targetPath = path.join(DIST_DIR, 'index.html');
  }
  const ext = path.extname(targetPath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
  fs.createReadStream(targetPath).pipe(res);
}

function handleAuthRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): boolean {
  const hasSessionCookie = (req.headers.cookie ?? '').includes('covenant_session=e2e-sid-1');

  if (pathname === '/api/v1/auth/providers') {
    writeJson(res, 200, { googleEnabled: false, webauthnEnabled: true });
    return true;
  }
  if (pathname === '/api/v1/auth/session') {
    const body = hasSessionCookie
      ? {
          authenticated: true,
          sessionState: 'AUTHENTICATED',
          mfaMethods: [],
          expiresInSec: 900,
          account: createAccountPayload(),
        }
      : { authenticated: false, canRefresh: false };
    writeJson(res, 200, body);
    return true;
  }
  if (pathname === '/api/v1/auth/login' && req.method === 'POST') {
    writeJson(
      res,
      200,
      {
        authenticated: true,
        sessionState: 'AUTHENTICATED',
        mfaMethods: [],
        expiresInSec: 900,
        account: createAccountPayload(),
      },
      { 'Set-Cookie': 'covenant_session=e2e-sid-1; HttpOnly; Path=/; SameSite=Lax' },
    );
    return true;
  }
  if (pathname === '/api/v1/auth/logout' && req.method === 'POST') {
    res.writeHead(204, { 'Set-Cookie': 'covenant_session=; HttpOnly; Path=/; Max-Age=0' });
    res.end();
    return true;
  }
  return false;
}

async function handleApiRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  characters: Map<string, CharacterSheet>,
  devkitThreads: Map<string, DevkitAgentThreadDetail>,
): Promise<boolean> {
  if (pathname === '/health/ready') {
    writeJson(res, 200, {
      status: 'ok',
      service: 'covenant-api',
      timestamp: new Date().toISOString(),
      uptimeSec: 12,
      dependencies: {
        postgres: { status: 'up', latencyMs: 1 },
        redis: { status: 'up', latencyMs: 1 },
        kafka: { status: 'up', latencyMs: 2 },
        s3: { status: 'up', latencyMs: 2 },
      },
    });
    return true;
  }
  if (pathname === '/api/v1/system/bootstrap') {
    writeJson(res, 200, { service: 'covenant-api', phase: 'phase-2', modules: [] });
    return true;
  }
  if (pathname.startsWith('/api/v1/telemetry/')) {
    writeJson(res, 202, { accepted: true, count: 1 });
    return true;
  }
  if (handleAuthRoute(req, res, pathname)) {
    return true;
  }
  if (
    await handleE2eCharacterRoute({
      req,
      res,
      pathname,
      characters,
      readRequestBody,
      writeJson,
    })
  ) {
    return true;
  }
  return handleE2eDevkitRoute({
    req,
    res,
    pathname,
    threads: devkitThreads,
    readRequestBody,
    writeJson,
  });
}

export interface BffE2eHarness {
  readonly baseUrl: string;
  readonly consoleErrors: string[];
}

export const test = base.extend<{ bff: BffE2eHarness }>({
  bff: async ({ page }, provide) => {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      throw new Error(`Missing production build at ${DIST_DIR}. Run npm run build:web first.`);
    }

    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.routeWebSocket(/\/socket\.io\//, (ws) => {
      ws.send('0{"sid":"e2e-ws","upgrades":[],"pingInterval":25000,"pingTimeout":20000}');
      ws.onMessage((message) => {
        if (typeof message === 'string' && message.startsWith('40')) {
          ws.send('40/ws/world,{"sid":"e2e-world"}');
        }
      });
    });

    const characters = new Map<string, CharacterSheet>();
    const devkitThreads = new Map<string, DevkitAgentThreadDetail>();
    const server = http.createServer((req, res) => {
      const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      void handleApiRoute(req, res, pathname, characters, devkitThreads).then((handled) => {
        if (!handled) {
          serveStaticAsset(pathname, res);
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind local Playwright E2E HTTP server.');
    }

    await provide({
      baseUrl: `http://127.0.0.1:${addr.port}`,
      consoleErrors,
    });

    server.close();
    server.closeAllConnections();
  },
});

export { expect } from '@playwright/test';
