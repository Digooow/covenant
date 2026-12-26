export interface PagesProxyEnv {
  readonly API_ORIGIN?: string;
  /** Mesmo valor de `ORIGIN_SHARED_SECRET` na API; a origem recusa quem não o traz. */
  readonly ORIGIN_SHARED_SECRET?: string;
}

export interface PagesFunctionContext {
  readonly request: Request;
  readonly env: PagesProxyEnv;
}

/** Mesmo nome que `ORIGIN_SECRET_HEADER` em `apps/api`. */
const ORIGIN_SECRET_HEADER = 'x-covenant-origin-secret';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function resolveUpstreamOrigin(rawOrigin: string | undefined): URL | null {
  const trimmed = rawOrigin?.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    const isAllowedHttp = parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);
    if (parsed.protocol !== 'https:' && !isAllowedHttp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface HeadersWithOptionalSetCookie {
  readonly getSetCookie?: () => string[];
}

export function stripUpstreamDomainAttribute(rawSetCookie: string): string {
  return rawSetCookie
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^domain=/i.test(part))
    .join('; ');
}

function readAllSetCookieHeaders(headers: Headers): string[] {
  const getter: unknown = Reflect.get(headers, 'getSetCookie');
  if (typeof getter === 'function') {
    const bound = (headers as HeadersWithOptionalSetCookie).getSetCookie;
    if (bound) {
      return bound.call(headers);
    }
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

const UPSTREAM_TIMEOUT_MS = 35_000;
const HOP_BY_HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
] as const;

function buildUpstreamUnavailableResponse(): Response {
  return new Response(
    JSON.stringify({
      error: 'API_UPSTREAM_UNREACHABLE',
      message: 'API temporariamente indisponível.',
    }),
    {
      status: 502,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    },
  );
}

function isWebSocketUpgrade(request: Request): boolean {
  return request.headers.get('upgrade')?.toLowerCase() === 'websocket';
}

/**
 * Remove os cabeçalhos hop-by-hop do proxy HTTP comum. No handshake WebSocket,
 * `Upgrade` e `Connection` são justamente o pedido de troca de protocolo: sem
 * eles o upstream responde como HTTP e o Socket.IO cai para long-polling.
 */
function buildUpstreamHeaders(
  request: Request,
  incomingUrl: URL,
  websocket: boolean,
  originSecret: string | undefined,
): Headers {
  const upstreamHeaders = new Headers(request.headers);
  upstreamHeaders.delete('host');
  upstreamHeaders.delete(ORIGIN_SECRET_HEADER);
  if (originSecret) {
    upstreamHeaders.set(ORIGIN_SECRET_HEADER, originSecret);
  }
  for (const header of HOP_BY_HOP_HEADERS) {
    upstreamHeaders.delete(header);
  }
  if (websocket) {
    upstreamHeaders.set('upgrade', 'websocket');
    upstreamHeaders.set('connection', 'Upgrade');
  }
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) {
    upstreamHeaders.set('x-forwarded-for', cfIp);
  }
  upstreamHeaders.set('x-forwarded-host', incomingUrl.host);
  upstreamHeaders.set('x-forwarded-proto', incomingUrl.protocol.replace(':', ''));
  return upstreamHeaders;
}

function rewriteLocationHeader(location: string, upstreamBase: URL, incomingUrl: URL): string {
  try {
    const resolved = new URL(location, upstreamBase);
    if (resolved.origin !== upstreamBase.origin) {
      return location;
    }
    return `${incomingUrl.origin}${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return location;
  }
}

function buildClientResponse(
  upstreamResponse: Response,
  upstreamBase: URL,
  incomingUrl: URL,
): Response {
  const responseHeaders = new Headers(upstreamResponse.headers);
  const location = responseHeaders.get('location');
  if (location) {
    responseHeaders.set('location', rewriteLocationHeader(location, upstreamBase, incomingUrl));
  }

  const setCookies = readAllSetCookieHeaders(upstreamResponse.headers);
  if (setCookies.length > 0 && upstreamBase.hostname !== incomingUrl.hostname) {
    responseHeaders.delete('set-cookie');
    for (const cookieHeader of setCookies) {
      responseHeaders.append('set-cookie', stripUpstreamDomainAttribute(cookieHeader));
    }
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}

export async function proxyToApiOrigin(context: PagesFunctionContext): Promise<Response> {
  const { request, env } = context;
  const upstreamBase = resolveUpstreamOrigin(env.API_ORIGIN);
  if (!upstreamBase) {
    return new Response(
      JSON.stringify({
        error: 'API_ORIGIN_UNCONFIGURED',
        message: 'Serviço de API não configurado.',
      }),
      {
        status: 503,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      },
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, upstreamBase);
  const websocket = isWebSocketUpgrade(request);
  const upstreamHeaders = buildUpstreamHeaders(
    request,
    incomingUrl,
    websocket,
    env.ORIGIN_SHARED_SECRET?.trim(),
  );

  if (websocket) {
    try {
      return await fetch(
        new Request(targetUrl.toString(), {
          method: request.method,
          headers: upstreamHeaders,
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }),
      );
    } catch {
      console.warn('[api-proxy] WebSocket upstream upgrade failed.');
      return buildUpstreamUnavailableResponse();
    }
  }

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  try {
    const upstreamResponse = await fetch(targetUrl.toString(), {
      method: request.method,
      headers: upstreamHeaders,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    return buildClientResponse(upstreamResponse, upstreamBase, incomingUrl);
  } catch {
    return buildUpstreamUnavailableResponse();
  }
}
