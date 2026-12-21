import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test as base } from '@playwright/test';
import type {
  BookDetail,
  CharacterSheet,
  CombatMatchState,
  DevkitAgentThreadDetail,
  WorldMoveIntent,
  WorldTeleportRequest,
} from '@covenant/shared';
import { handleE2eAdminAndBooksRoute } from './bff-e2e-admin-books.data';
import { handleE2eCharacterRoute } from './bff-e2e-character.data';
import { handleE2eCombatRoute } from './bff-e2e-combat.data';
import { handleE2eDevkitRoute } from './bff-e2e-devkit.data';
import { installE2eWorldWebSocket } from './bff-e2e-world.data';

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

function createAccountPayload(role: 'PLAYER' | 'ADMIN' = 'PLAYER') {
  return {
    id:
      role === 'ADMIN'
        ? '550e8400-e29b-41d4-a716-446655440010'
        : '550e8400-e29b-41d4-a716-446655440000',
    username: role === 'ADMIN' ? 'WardenAdmin' : 'KaelNorte',
    email: role === 'ADMIN' ? 'admin@covenant.dev' : 'kael@covenant.dev',
    emailVerifiedAt: new Date().toISOString(),
    mfaEnabled: role === 'ADMIN',
    hasPassword: true,
    role,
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

function writeAuthSessionJson(
  res: http.ServerResponse,
  role: 'PLAYER' | 'ADMIN',
  extraHeaders?: Record<string, string>,
): void {
  writeJson(
    res,
    200,
    {
      authenticated: true,
      sessionState: 'AUTHENTICATED',
      mfaMethods: [],
      expiresInSec: 900,
      account: createAccountPayload(role),
    },
    extraHeaders,
  );
}

function handleSessionProbe(req: http.IncomingMessage, res: http.ServerResponse): void {
  const cookieHeader = req.headers.cookie ?? '';
  if (cookieHeader.includes('covenant_session=e2e-admin-1')) {
    writeAuthSessionJson(res, 'ADMIN');
    return;
  }
  if (cookieHeader.includes('covenant_session=e2e-sid-1')) {
    writeAuthSessionJson(res, 'PLAYER');
    return;
  }
  writeJson(res, 200, { authenticated: false, canRefresh: false });
}

async function handleLoginPost(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const rawBody = await readRequestBody(req);
  const parsedBody = rawBody ? (JSON.parse(rawBody) as { readonly email?: string }) : {};
  const role = parsedBody.email === 'admin@covenant.dev' ? 'ADMIN' : 'PLAYER';
  const cookieSid = role === 'ADMIN' ? 'e2e-admin-1' : 'e2e-sid-1';
  writeAuthSessionJson(res, role, {
    'Set-Cookie': `covenant_session=${cookieSid}; HttpOnly; Path=/; SameSite=Lax`,
  });
}

async function handleAuthRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (pathname === '/api/v1/auth/providers') {
    writeJson(res, 200, { googleEnabled: false, webauthnEnabled: true });
    return true;
  }
  if (pathname === '/api/v1/auth/session') {
    handleSessionProbe(req, res);
    return true;
  }
  if (pathname === '/api/v1/auth/login' && req.method === 'POST') {
    await handleLoginPost(req, res);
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
  searchParams: URLSearchParams,
  characters: Map<string, CharacterSheet>,
  devkitThreads: Map<string, DevkitAgentThreadDetail>,
  combatMatches: Map<string, CombatMatchState>,
  books: Map<string, BookDetail>,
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
  if (await handleAuthRoute(req, res, pathname)) {
    return true;
  }
  if (
    await handleE2eAdminAndBooksRoute({
      req,
      res,
      pathname,
      searchParams,
      books,
      readRequestBody,
      writeJson,
    })
  ) {
    return true;
  }
  if (
    await handleE2eCombatRoute({
      req,
      res,
      pathname,
      matches: combatMatches,
      readRequestBody,
      writeJson,
    })
  ) {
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
  readonly worldMoves: WorldMoveIntent[];
  readonly worldTeleports: WorldTeleportRequest[];
}

export const test = base.extend<{ bff: BffE2eHarness }>({
  bff: async ({ page }, provide) => {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      throw new Error(`Missing production build at ${DIST_DIR}. Run npm run build:web first.`);
    }

    const consoleErrors: string[] = [];
    const worldMoves: WorldMoveIntent[] = [];
    const worldTeleports: WorldTeleportRequest[] = [];
    page.on('pageerror', (err) => consoleErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.addInitScript(() => {
      let lockedElement: Element | null = null;
      const setLocked = (element: Element | null) => {
        lockedElement = element;
        queueMicrotask(() => document.dispatchEvent(new Event('pointerlockchange')));
      };
      Object.defineProperty(document, 'pointerLockElement', {
        configurable: true,
        get: () => lockedElement,
      });
      Element.prototype.requestPointerLock = function (this: Element): Promise<void> {
        setLocked(this);
        return Promise.resolve();
      };
      Document.prototype.exitPointerLock = () => {
        if (lockedElement !== null) {
          setLocked(null);
        }
      };
    });

    await installE2eWorldWebSocket(page, worldMoves, worldTeleports);

    const characters = new Map<string, CharacterSheet>();
    const devkitThreads = new Map<string, DevkitAgentThreadDetail>();
    const combatMatches = new Map<string, CombatMatchState>();
    const books = new Map<string, BookDetail>();
    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      void handleApiRoute(
        req,
        res,
        url.pathname,
        url.searchParams,
        characters,
        devkitThreads,
        combatMatches,
        books,
      ).then((handled) => {
        if (!handled) {
          serveStaticAsset(url.pathname, res);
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
      worldMoves,
      worldTeleports,
    });

    server.close();
    server.closeAllConnections();
  },
});

export { expect } from '@playwright/test';
