import { proxyToApiOrigin } from '../../../../cloudflare/api-proxy';

const API_ORIGIN = 'https://api.covenant.test';
const PROXY_SECRET = 'p'.repeat(32);
const EDGE_URL = 'https://covenant.test/socket.io/?EIO=4&transport=websocket';

function captureUpstream(): { readonly sent: () => Request | undefined } {
  let captured: Request | undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    captured = input instanceof Request ? input : new Request(String(input), init);
    return Promise.resolve(new Response(null, { status: 200 }));
  });
  return { sent: () => captured };
}

describe('Cloudflare Pages proxy (handshake WebSocket)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps Upgrade, Connection and Sec-WebSocket-* on the upgrade request', async () => {
    const upstream = captureUpstream();

    await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request(EDGE_URL, {
        headers: {
          upgrade: 'websocket',
          connection: 'keep-alive, Upgrade',
          'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'sec-websocket-version': '13',
          cookie: '__Host-covenant_session=sid',
        },
      }),
    });

    const sent = upstream.sent();
    expect(sent?.url).toBe(`${API_ORIGIN}/socket.io/?EIO=4&transport=websocket`);
    expect(sent?.headers.get('upgrade')).toBe('websocket');
    expect(sent?.headers.get('connection')).toBe('Upgrade');
    expect(sent?.headers.get('sec-websocket-key')).toBe('dGhlIHNhbXBsZSBub25jZQ==');
    expect(sent?.headers.get('cookie')).toBe('__Host-covenant_session=sid');
  });

  it('still strips hop-by-hop headers on plain HTTP requests', async () => {
    const upstream = captureUpstream();

    await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request('https://covenant.test/api/v1/health', {
        headers: { connection: 'keep-alive', 'keep-alive': 'timeout=5' },
      }),
    });

    expect(upstream.sent()?.headers.get('connection')).toBeNull();
    expect(upstream.sent()?.headers.get('keep-alive')).toBeNull();
  });

  it('sends the origin secret to the API and never forwards a client copy', async () => {
    const upstream = captureUpstream();

    await proxyToApiOrigin({
      env: { API_ORIGIN, ORIGIN_SHARED_SECRET: PROXY_SECRET },
      request: new Request('https://covenant.test/api/v1/books', {
        headers: { 'x-covenant-origin-secret': 'forjado' },
      }),
    });
    expect(upstream.sent()?.headers.get('x-covenant-origin-secret')).toBe(PROXY_SECRET);

    await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request('https://covenant.test/api/v1/books', {
        headers: { 'x-covenant-origin-secret': 'forjado' },
      }),
    });
    expect(upstream.sent()?.headers.get('x-covenant-origin-secret')).toBeNull();
  });

  it('only rewrites Location redirects matching the exact upstream origin', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://api.covenant.test.evil.com/phish' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://api.covenant.test/api/v1/auth/google/done?ok=1' },
        }),
      );

    const lookalike = await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request('https://covenant.test/api/v1/auth/google'),
    });
    const sameOrigin = await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request('https://covenant.test/api/v1/auth/google'),
    });

    expect(lookalike.headers.get('location')).toBe('https://api.covenant.test.evil.com/phish');
    expect(sameOrigin.headers.get('location')).toBe(
      'https://covenant.test/api/v1/auth/google/done?ok=1',
    );
  });

  it('applies a timeout signal on WebSocket upgrade requests', async () => {
    const upstream = captureUpstream();
    await proxyToApiOrigin({
      env: { API_ORIGIN },
      request: new Request(EDGE_URL, { headers: { upgrade: 'websocket' } }),
    });
    expect(upstream.sent()?.signal).toBeDefined();
  });

  it('rejects non-loopback http upstream origins and allows loopback http for local dev', async () => {
    const upstream = captureUpstream();
    const insecure = await proxyToApiOrigin({
      env: { API_ORIGIN: 'http://api.covenant.test' },
      request: new Request('https://covenant.test/api/v1/health'),
    });
    expect(insecure.status).toBe(503);
    expect(upstream.sent()).toBeUndefined();

    await proxyToApiOrigin({
      env: { API_ORIGIN: 'http://127.0.0.1:3000' },
      request: new Request('http://127.0.0.1:4200/api/v1/health'),
    });
    expect(upstream.sent()?.url).toBe('http://127.0.0.1:3000/api/v1/health');
  });
});
