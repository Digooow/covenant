import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  type AuthSessionResponse,
  type DisableTotpInput,
  type MfaChallengeVerifyInput,
  type TotpEnableResponse,
  TotpEnableResponseSchema,
  type TotpSetupResponse,
  TotpSetupResponseSchema,
} from '@covenant/shared';
import * as argon2 from 'argon2';
import QRCode from 'qrcode';
import { CryptoService } from '../../common/security/crypto.service';
import { RedisService } from '../../infra/redis.service';
import { AccountSessionIssuer } from './account-session-issuer.service';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import {
  MfaTotpRepository,
  type TotpDisableAccountRecord,
} from './mfa-totp.repository';
import {
  buildTotpOtpauthUri,
  findMatchingTotpStep,
  generateBackupCodes,
  generateTotpSecretBase32,
  normalizeBackupCode,
} from './totp-crypto.util';

export {
  computeTotpAtCounter,
  decodeBase32,
  encodeBase32,
} from './totp-crypto.util';

const SETUP_TTL_SEC = 600;
const MFA_MAX_FAILURES = 5;
const MFA_LOCK_WINDOW_SEC = 300;
const TOTP_REPLAY_TTL_SEC = 90;

@Injectable()
export class MfaTotpService {
  constructor(
    private readonly totpRepository: MfaTotpRepository,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
    private readonly outboxPublisher: AuthOutboxPublisher,
    private readonly sessionIssuer: AccountSessionIssuer,
  ) {}

  async initiateSetup(accountId: string): Promise<TotpSetupResponse> {
    const account = await this.totpRepository.findTotpSetupState(accountId);
    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }
    if (account.mfaEnabled && account.totpSecretEncrypted) {
      throw new BadRequestException(
        'O Authenticator (TOTP) já está ativo na sua conta.',
      );
    }

    const secretBase32 = generateTotpSecretBase32();
    const otpauthUri = buildTotpOtpauthUri(account.email, secretBase32);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      width: 220,
      margin: 1,
    });

    await this.redis.setStringEx(
      this.setupKey(accountId),
      SETUP_TTL_SEC,
      this.crypto.encryptString(secretBase32),
    );

    return TotpSetupResponseSchema.parse({
      secretBase32,
      otpauthUri,
      qrDataUrl,
    });
  }

  async confirmEnable(
    accountId: string,
    code: string,
    traceId: string | null,
  ): Promise<TotpEnableResponse> {
    const encryptedPending = await this.redis.getString(
      this.setupKey(accountId),
    );
    if (!encryptedPending) {
      throw new BadRequestException(
        'Configuração TOTP expirada ou não iniciada. Gere um novo QR Code.',
      );
    }

    const secretBase32 = this.crypto.decryptString(encryptedPending);
    const matchedStep = await this.verifyTotpWithReplayGuard(
      accountId,
      secretBase32,
      code,
    );
    if (matchedStep === null) {
      throw new BadRequestException('Código TOTP de 6 dígitos inválido.');
    }

    const account = await this.totpRepository.findAccountContact(accountId);
    if (!account) {
      throw new UnauthorizedException('Conta não encontrada.');
    }

    const backupCodes = generateBackupCodes();
    const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
      aggregateId: accountId,
      template: 'security_alert',
      toEmail: account.email,
      username: account.username,
      subject: 'Covenant — Autenticação em 2 etapas (TOTP) ativada',
      detail:
        'Um Authenticator App (2FA TOTP) e 8 códigos de backup foram vinculados à sua conta.',
      traceId,
    });

    await this.totpRepository.enableTotpWithBackupCodesAndOutbox({
      accountId,
      secretEncrypted: this.crypto.encryptString(secretBase32),
      codeHashes: backupCodes.map((plain) =>
        this.hashBackupCode(accountId, plain),
      ),
      outboxEvent,
    });

    await this.redis.delKeys(this.setupKey(accountId));

    return TotpEnableResponseSchema.parse({
      message:
        'Autenticação em 2 etapas (TOTP) ativada. Guarde seus 8 códigos de backup em local seguro.',
      backupCodes,
    });
  }

  async verifyChallengeAndPromote(
    rawSid: string | undefined,
    accountId: string,
    input: MfaChallengeVerifyInput,
  ): Promise<{
    readonly session: AuthSessionResponse;
    readonly refreshToken: string;
    readonly sessionSid?: string;
  }> {
    if (!rawSid) {
      throw new UnauthorizedException('Sessão pendente ausente.');
    }

    const { failKey, failCount } = await this.checkMfaLockout(accountId);

    const account = await this.totpRepository.findForMfaChallenge(accountId);
    if (!account?.mfaEnabled || !account.totpSecretEncrypted) {
      throw new UnauthorizedException('Desafio 2FA não configurado.');
    }

    const verified =
      input.method === 'totp'
        ? (await this.verifyTotpWithReplayGuard(
            account.id,
            this.crypto.decryptString(account.totpSecretEncrypted),
            input.code,
          )) !== null
        : await this.consumeBackupCode(account.id, input.code);

    if (!verified) {
      await this.recordMfaFailure(failKey, failCount);
      throw new UnauthorizedException(
        'Código 2FA ou código de backup inválido.',
      );
    }

    await this.redis.delKeys(failKey);
    return this.sessionIssuer.promoteMfaPendingSession(rawSid, account);
  }

  async disableTotp(
    accountId: string,
    input: DisableTotpInput,
    traceId: string | null,
  ): Promise<{ readonly message: string }> {
    const { failKey, failCount } = await this.checkMfaLockout(accountId);
    const account = await this.totpRepository.findForTotpDisable(accountId);
    if (!account?.totpSecretEncrypted) {
      throw new BadRequestException('O Authenticator TOTP não está ativado.');
    }

    const authorized = await this.isDisableAuthorized(
      account,
      account.totpSecretEncrypted,
      input,
    );
    if (!authorized) {
      await this.recordMfaFailure(failKey, failCount);
      throw new UnauthorizedException(
        'Credencial ou código TOTP/backup inválido para desativar 2FA.',
      );
    }

    await this.redis.delKeys(failKey);
    const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
      aggregateId: accountId,
      template: 'security_alert',
      toEmail: account.email,
      username: account.username,
      subject: 'Covenant — 2FA TOTP desativado',
      detail: 'A proteção via Authenticator App foi removida da sua conta.',
      traceId,
    });

    await this.totpRepository.disableTotpAndOutbox({ accountId, outboxEvent });

    return { message: '2FA TOTP desativado com sucesso.' };
  }

  private async isDisableAuthorized(
    account: TotpDisableAccountRecord,
    totpSecretEncrypted: string,
    input: DisableTotpInput,
  ): Promise<boolean> {
    if (
      input.currentPassword &&
      account.passwordHash &&
      (await argon2.verify(account.passwordHash, input.currentPassword))
    ) {
      return true;
    }

    if (!input.code) {
      return false;
    }

    const cleaned = input.code.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      return this.consumeBackupCode(account.id, cleaned);
    }

    const secretBase32 = this.crypto.decryptString(totpSecretEncrypted);
    const step = await this.verifyTotpWithReplayGuard(
      account.id,
      secretBase32,
      cleaned,
    );
    return step !== null;
  }

  private async checkMfaLockout(accountId: string): Promise<{
    readonly failKey: string;
    readonly failCount: number;
  }> {
    const failKey = `mfa_fail:${accountId}`;
    const failCount = Number((await this.redis.getString(failKey)) ?? '0');
    if (failCount >= MFA_MAX_FAILURES) {
      throw new HttpException(
        'Muitas tentativas de 2FA falharam. Aguarde 5 minutos antes de tentar novamente.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return { failKey, failCount };
  }

  private async recordMfaFailure(
    failKey: string,
    failCount: number,
  ): Promise<void> {
    if (typeof this.redis.incrementCounterWithTtl === 'function') {
      await this.redis.incrementCounterWithTtl(failKey, MFA_LOCK_WINDOW_SEC);
      return;
    }
    await this.redis.setStringEx(
      failKey,
      MFA_LOCK_WINDOW_SEC,
      String(failCount + 1),
    );
  }

  private async verifyTotpWithReplayGuard(
    accountId: string,
    secretBase32: string,
    candidateCode: string,
  ): Promise<number | null> {
    const matchedStep = findMatchingTotpStep({
      secretBase32,
      candidateCode,
      safeEqualHex: (a, b) => this.crypto.safeEqualHex(a, b),
    });
    if (matchedStep === null) {
      return null;
    }

    const freshStep = await this.redis.setStringNxEx(
      `totp_used:${accountId}:${matchedStep}`,
      TOTP_REPLAY_TTL_SEC,
      '1',
    );
    return freshStep ? matchedStep : null;
  }

  private consumeBackupCode(
    accountId: string,
    rawCode: string,
  ): Promise<boolean> {
    const codeHash = this.hashBackupCode(accountId, rawCode);
    return this.totpRepository.consumeUnusedBackupCode(accountId, codeHash);
  }

  private hashBackupCode(accountId: string, rawCode: string): string {
    return this.crypto.hmacSha256Hex(
      `backup:${accountId}`,
      normalizeBackupCode(rawCode),
    );
  }

  private setupKey(accountId: string): string {
    return `totp_setup:${accountId}`;
  }
}
