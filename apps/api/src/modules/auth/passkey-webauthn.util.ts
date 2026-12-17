import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { type PasskeySummary, PasskeySummarySchema } from '@covenant/shared';
import {
  type AuthenticationResponseJSON,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type { ApiEnvConfig } from '../../config/env.schema';
import type { PersistedPasskeySummary } from './account.repository';
import type {
  PasskeyAssertionRecord,
  PasskeyCredentialDescriptor,
} from './passkey.repository';

export type PasskeyLoginSelector =
  { readonly accountId: string } | { readonly email: string };

export interface PasskeyLoginTarget {
  readonly email?: string;
  readonly pendingAccountId?: string;
}

export interface WebAuthnRelyingParty {
  readonly rpId: string;
  readonly origins: string[];
}

export function resolveWebAuthnRelyingParty(
  config: ConfigService<ApiEnvConfig, true>,
): WebAuthnRelyingParty {
  const primary = config.get('WEBAUTHN_ORIGIN', { infer: true }).trim();
  const cors = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return {
    rpId: config.get('WEBAUTHN_RP_ID', { infer: true }),
    origins: Array.from(new Set([primary, ...cors])),
  };
}

export function selectPasskeyLoginTarget(
  target: PasskeyLoginTarget,
): PasskeyLoginSelector | null {
  if (target.pendingAccountId) {
    return { accountId: target.pendingAccountId };
  }
  return target.email ? { email: target.email } : null;
}

const DECOY_CREDENTIAL_BYTES = 32;

/**
 * Builds a fixed fake credential for an e-mail with no passkey, so the public
 * login options look the same whether or not the account exists. The seed must
 * be a keyed HMAC of the normalized e-mail, never the e-mail itself.
 */
export function decoyPasskeyDescriptors(
  seedHex: string,
): PasskeyCredentialDescriptor[] {
  const id = Buffer.from(seedHex, 'hex')
    .subarray(0, DECOY_CREDENTIAL_BYTES)
    .toString('base64url');
  return [{ credentialId: id, transports: ['internal', 'hybrid'] }];
}

export function normalizePasskeyLoginEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function verifyPasskeyAssertion(
  authResponse: AuthenticationResponseJSON,
  expectedChallenge: string,
  passkey: PasskeyAssertionRecord,
  relyingParty: WebAuthnRelyingParty,
): Promise<number> {
  const verification = await verifyAuthenticationResponse({
    response: authResponse,
    expectedChallenge,
    expectedOrigin: relyingParty.origins,
    expectedRPID: relyingParty.rpId,
    requireUserVerification: true,
    credential: {
      id: passkey.credentialId,
      publicKey: new Uint8Array(Buffer.from(passkey.publicKey, 'base64url')),
      counter: passkey.counter,
      transports: passkey.transports,
    },
  }).catch(() => {
    throw new UnauthorizedException('Assinatura da Passkey inválida.');
  });

  if (!verification.verified) {
    throw new UnauthorizedException('Assinatura da Passkey inválida.');
  }
  return verification.authenticationInfo.newCounter;
}

export function toPasskeySummary(row: PersistedPasskeySummary): PasskeySummary {
  return PasskeySummarySchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  });
}
