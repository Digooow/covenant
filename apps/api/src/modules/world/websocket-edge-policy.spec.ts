import type { ConfigService } from '@nestjs/config';
import type { Socket } from 'socket.io';
import type { ApiEnvConfig } from '../../config/env.schema';
import {
  createWebSocketEdgePolicy,
  isAllowedWebSocketOrigin,
  resolveSocketClientIp,
} from './websocket-edge-policy';

function socketWith(address: string, xForwardedFor?: string): Socket {
  return {
    handshake: {
      address,
      headers: xForwardedFor ? { 'x-forwarded-for': xForwardedFor } : {},
    },
  } as unknown as Socket;
}

describe('websocket-edge-policy', () => {
  it('lê TRUST_PROXY, CORS_ORIGINS e NODE_ENV a partir do ConfigService', () => {
    const values: Record<string, unknown> = {
      TRUST_PROXY: 2,
      CORS_ORIGINS: 'https://covenant.pages.dev/, https://app.example',
      NODE_ENV: 'production',
      ORIGIN_SHARED_SECRET: '',
    };
    const config = {
      get: (key: string) => values[key],
    } as unknown as ConfigService<ApiEnvConfig, true>;

    expect(createWebSocketEdgePolicy(config)).toEqual({
      trustProxy: 2,
      allowedOrigins: ['https://covenant.pages.dev', 'https://app.example'],
      allowMissingOrigin: false,
      originSecret: '',
    });
  });

  it('usa handshake.address com TRUST_PROXY=0 e o hop confiável à direita com TRUST_PROXY>0', () => {
    const client = socketWith('10.0.0.5', '198.18.0.1, 198.51.100.77');

    expect(resolveSocketClientIp(client, 0)).toBe('10.0.0.5');
    expect(resolveSocketClientIp(client, 1)).toBe('198.51.100.77');
    expect(resolveSocketClientIp(client, 2)).toBe('198.18.0.1');
  });

  it('normaliza barra final na origem e bloqueia origem ausente só quando allowMissingOrigin=false', () => {
    const prod = {
      allowedOrigins: ['https://covenant.pages.dev'],
      allowMissingOrigin: false,
    };
    const dev = {
      allowedOrigins: ['http://localhost:4200'],
      allowMissingOrigin: true,
    };

    expect(isAllowedWebSocketOrigin(undefined, prod)).toBe(false);
    expect(isAllowedWebSocketOrigin(undefined, dev)).toBe(true);
    expect(isAllowedWebSocketOrigin('https://covenant.pages.dev/', prod)).toBe(
      true,
    );
    expect(isAllowedWebSocketOrigin('https://evil.example', prod)).toBe(false);
  });
});
