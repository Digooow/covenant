import { Injectable } from '@nestjs/common';
import type { AccountRole } from '@covenant/shared';
import { SessionService } from '../auth/session.service';

export interface WorldSocketAccount {
  readonly accountId: string;
  readonly username: string;
  readonly role: AccountRole;
}

/** Conta do socket mais a família da sessão, usada para derrubá-lo no logout. */
export interface WorldSocketIdentity extends WorldSocketAccount {
  readonly familyId: string;
}

const MAX_COOKIE_HEADER_LENGTH = 8_192;

export function readCookieFromHeader(
  rawHeader: string | undefined,
  cookieName: string,
): string | undefined {
  if (!rawHeader || rawHeader.length > MAX_COOKIE_HEADER_LENGTH) {
    return undefined;
  }
  for (const pair of rawHeader.split(';')) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }
    if (pair.slice(0, separatorIndex).trim() !== cookieName) {
      continue;
    }
    const value = pair.slice(separatorIndex + 1).trim();
    try {
      return value.length > 0 ? decodeURIComponent(value) : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

@Injectable()
export class WorldSocketSessionResolver {
  constructor(private readonly sessionService: SessionService) {}

  async resolve(
    cookieHeader: string | undefined,
  ): Promise<WorldSocketIdentity | null> {
    const { sessionCookieName } = this.sessionService.getCookieNames();
    const rawSid = readCookieFromHeader(cookieHeader, sessionCookieName);
    const session = await this.sessionService.getSessionByRawSid(rawSid);
    if (session?.state !== 'AUTHENTICATED') {
      return null;
    }
    return {
      accountId: session.accountId,
      username: session.username,
      role: session.role ?? 'PLAYER',
      familyId: session.familyId,
    };
  }
}
