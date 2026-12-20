import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  AuthSessionResponse,
  MfaMethod,
  PasskeyLoginVerifyInput,
  PasskeyRegisterVerifyInput,
  PasskeySummary,
} from '@covenant/shared';
import {
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { RedisService } from '../../infra/redis.service';
import { webauthnRegistrationKey } from './account-redis-keys';
import { AccountSessionIssuer } from './account-session-issuer.service';
import {
  type PasskeyAssertionRecord,
  PasskeyRepository,
} from './passkey.repository';
import {
  type PasskeyLoginTarget,
  type WebAuthnRelyingParty,
  decoyPasskeyDescriptors,
  normalizePasskeyLoginEmail,
  resolveWebAuthnRelyingParty,
  selectPasskeyLoginTarget,
  toPasskeySummary,
  verifyPasskeyAssertion,
} from './passkey-webauthn.util';
import { SessionService } from './session.service';

const CHALLENGE_TTL_SEC = 120;

interface StoredAuthChallenge {
  readonly challenge: string;
  readonly expectedAccountId: string | null;
}

interface PasskeyLoginResult {
  readonly session: AuthSessionResponse;
  readonly sessionSid: string;
  readonly refreshToken: string;
}

@Injectable()
export class PasskeyService {
  private readonly relyingParty: WebAuthnRelyingParty;

  constructor(
    private readonly passkeyRepository: PasskeyRepository,
    private readonly redis: RedisService,
    private readonly sessionService: SessionService,
    private readonly sessionIssuer: AccountSessionIssuer,
    private readonly config: ConfigService<ApiEnvConfig, true>,
    private readonly crypto: CryptoService,
  ) {
    this.relyingParty = resolveWebAuthnRelyingParty(config);
  }

  async listPasskeys(accountId: string): Promise<PasskeySummary[]> {
    const rows = await this.passkeyRepository.listPasskeysByAccount(accountId);
    return rows.map((row) => toPasskeySummary(row));
  }

  async deletePasskey(accountId: string, passkeyId: string): Promise<void> {
    const outcome = await this.passkeyRepository.deletePasskeyForAccount(
      accountId,
      passkeyId,
    );

    if (outcome === 'not_found') {
      throw new NotFoundException('Passkey não encontrada para esta conta.');
    }
    if (outcome === 'last_login_method') {
      throw new BadRequestException(
        'Defina uma senha ou vincule o Google antes de remover sua última Passkey.',
      );
    }
  }

  async generateRegisterOptions(accountId: string) {
    const account =
      await this.passkeyRepository.findAccountForRegistration(accountId);

    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    const options = await generateRegistrationOptions({
      rpName: this.config.get('WEBAUTHN_RP_NAME', { infer: true }),
      rpID: this.relyingParty.rpId,
      userName: account.email,
      userDisplayName: account.username,
      userID: new Uint8Array(Buffer.from(account.id, 'utf8')),
      attestationType: 'none',
      excludeCredentials: account.passkeys.map((pk) => ({
        id: pk.credentialId,
        transports: pk.transports,
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required',
      },
    });

    await this.redis.setStringEx(
      webauthnRegistrationKey(accountId),
      CHALLENGE_TTL_SEC,
      options.challenge,
    );
    return options;
  }

  async verifyAndSaveRegistration(
    accountId: string,
    input: PasskeyRegisterVerifyInput,
  ): Promise<PasskeySummary> {
    const expectedChallenge = await this.redis.consumeString(
      webauthnRegistrationKey(accountId),
    );
    if (!expectedChallenge) {
      throw new BadRequestException(
        'Desafio de Passkey expirado. Tente registrar novamente.',
      );
    }

    const response = input.response as unknown as RegistrationResponseJSON;
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: this.relyingParty.origins,
      expectedRPID: this.relyingParty.rpId,
      requireUserVerification: true,
    }).catch(() => {
      throw new BadRequestException(
        'Falha na verificação criptográfica da Passkey.',
      );
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException(
        'Falha na verificação criptográfica da Passkey.',
      );
    }

    const { credential, credentialDeviceType, credentialBackedUp } =
      verification.registrationInfo;

    const saved = await this.passkeyRepository.createPasskey({
      accountId,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: credential.transports ?? [],
      label: input.label ?? 'Passkey do Dispositivo',
    });

    return toPasskeySummary(saved);
  }

  async generateLoginOptions(params: PasskeyLoginTarget) {
    const targetAccountId = params.pendingAccountId ?? null;
    const selector = selectPasskeyLoginTarget(params);
    const found = selector
      ? await this.passkeyRepository.findPasskeyDescriptorsForLogin(selector)
      : [];
    const descriptors =
      found.length === 0 && selector && 'email' in selector
        ? decoyPasskeyDescriptors(
            this.crypto.hmacSha256Hex(
              'passkey-login-decoy',
              normalizePasskeyLoginEmail(selector.email),
            ),
          )
        : found;

    const allowCredentials =
      descriptors.length > 0
        ? descriptors.map((pk) => ({
            id: pk.credentialId,
            transports: pk.transports,
          }))
        : undefined;

    const options = await generateAuthenticationOptions({
      rpID: this.relyingParty.rpId,
      userVerification: 'required',
      ...(allowCredentials ? { allowCredentials } : {}),
    });

    const challengeToken = randomBytes(24).toString('base64url');
    await this.redis.setJsonEx(
      `webauthn_auth:${challengeToken}`,
      CHALLENGE_TTL_SEC,
      { challenge: options.challenge, expectedAccountId: targetAccountId },
    );

    return { challengeToken, options };
  }

  async verifyLoginAssertion(
    input: PasskeyLoginVerifyInput,
    currentRawSid?: string,
  ): Promise<PasskeyLoginResult> {
    const challengeRecord = await this.redis.consumeJson<StoredAuthChallenge>(
      `webauthn_auth:${input.challengeToken}`,
    );
    if (!challengeRecord) {
      throw new UnauthorizedException(
        'Desafio de Passkey expirado ou já utilizado.',
      );
    }

    const authResponse =
      input.response as unknown as AuthenticationResponseJSON;
    if (typeof authResponse.id !== 'string' || !authResponse.id) {
      throw new BadRequestException('Credencial WebAuthn ausente.');
    }

    const passkey = await this.passkeyRepository.findByCredentialIdWithAccount(
      authResponse.id,
    );
    if (
      !passkey ||
      (challengeRecord.expectedAccountId &&
        passkey.accountId !== challengeRecord.expectedAccountId)
    ) {
      throw new UnauthorizedException('Passkey não reconhecida.');
    }

    const newCounter = await verifyPasskeyAssertion(
      authResponse,
      challengeRecord.challenge,
      passkey,
      this.relyingParty,
    );
    const updated = await this.passkeyRepository.updateUsage(
      passkey.id,
      newCounter,
      new Date(),
    );
    if (!updated) {
      throw new UnauthorizedException(
        'Assinatura da Passkey fora de sequência.',
      );
    }

    return this.issuePasskeyLoginSession(
      passkey.account,
      challengeRecord.expectedAccountId,
      currentRawSid,
    );
  }

  private async issuePasskeyLoginSession(
    account: PasskeyAssertionRecord['account'],
    expectedAccountId: string | null,
    currentRawSid?: string,
  ): Promise<PasskeyLoginResult> {
    let activeSid: string | undefined;
    let familyId: string = randomUUID();
    let mfaMethods: readonly MfaMethod[] = ['passkey'];

    if (currentRawSid && expectedAccountId === account.id) {
      const promoted = await this.sessionService.promoteVerifiedSession(
        currentRawSid,
        account.id,
      );
      activeSid = promoted ? (promoted.rawSid ?? currentRawSid) : undefined;
      if (promoted) {
        familyId = promoted.familyId;
        mfaMethods = promoted.mfaMethods;
      }
    } else if (currentRawSid) {
      await this.sessionService.revokeByRawSid(currentRawSid);
    }

    if (!activeSid) {
      const created = await this.sessionService.createSession({
        accountId: account.id,
        username: account.username,
        role: account.role ?? 'PLAYER',
        familyId,
        state: 'AUTHENTICATED',
        mfaMethods: ['passkey'],
      });
      activeSid = created.rawSid;
    }

    const refreshToken = await this.sessionIssuer.createRefreshTokenRecord(
      account.id,
      familyId,
    );
    const session = this.sessionService.buildAuthSessionResponse(
      account,
      'AUTHENTICATED',
      mfaMethods,
    );
    this.sessionIssuer.recordLogin('passkey', expectedAccountId !== null);
    return { session, sessionSid: activeSid, refreshToken };
  }
}
