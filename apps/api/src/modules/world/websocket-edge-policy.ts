import type { ConfigService } from '@nestjs/config';
import type { Socket } from 'socket.io';
import {
  normalizeOrigin,
  parseOriginList,
} from '../../config/env-refinements.util';
import type { ApiEnvConfig } from '../../config/env.schema';

export interface WebSocketEdgePolicy {
  readonly trustProxy: number;
  readonly allowedOrigins: readonly string[];
  readonly allowMissingOrigin: boolean;
  /** Segredo do proxy do Cloudflare; vazio = sem trava no handshake. */
  readonly originSecret: string;
}

export const WEBSOCKET_EDGE_POLICY = Symbol('WEBSOCKET_EDGE_POLICY');

export function createWebSocketEdgePolicy(
  config: ConfigService<ApiEnvConfig, true>,
): WebSocketEdgePolicy {
  return {
    trustProxy: config.get('TRUST_PROXY', { infer: true }),
    allowedOrigins: parseOriginList(
      config.get('CORS_ORIGINS', { infer: true }),
    ),
    allowMissingOrigin:
      config.get('NODE_ENV', { infer: true }) !== 'production',
    originSecret: config.get('ORIGIN_SHARED_SECRET', { infer: true }),
  };
}

export function resolveSocketClientIp(
  client: Socket,
  trustProxy: number,
): string {
  if (trustProxy > 0) {
    const forwarded = client.handshake.headers['x-forwarded-for'];
    const rawForwarded = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const hops =
      rawForwarded
        ?.split(',')
        .map((ip) => ip.trim())
        .filter(Boolean) ?? [];
    if (hops.length > 0) {
      const trustedIndex = Math.max(0, hops.length - trustProxy);
      return hops[trustedIndex] ?? client.handshake.address ?? 'unknown';
    }
  }
  return client.handshake.address || 'unknown';
}

export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  policy: Pick<WebSocketEdgePolicy, 'allowedOrigins' | 'allowMissingOrigin'>,
): boolean {
  if (!origin) {
    return policy.allowMissingOrigin;
  }
  return policy.allowedOrigins.includes(normalizeOrigin(origin));
}
