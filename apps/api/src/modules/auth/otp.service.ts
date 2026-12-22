import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '../../common/security/crypto.service';
import type { ApiEnvConfig } from '../../config/env.schema';
import { OTP_STORE, type OtpStore } from './auth-storage.ports';

export type OtpPurpose = 'verify' | 'reset';

/** Intervalo mínimo entre dois códigos para o mesmo (finalidade, e-mail). */
export const OTP_ISSUE_COOLDOWN_SEC = 60;
/** Teto de códigos por (finalidade, e-mail) a cada 24 h. */
export const OTP_DAILY_ISSUE_CAP = 10;
const OTP_DAILY_WINDOW_SEC = 86_400;

interface StoredOtpRecord {
  readonly codeHash: string;
  readonly attempts: number;
  readonly expiresAtMs: number;
}

export interface OtpDraft {
  readonly purpose: OtpPurpose;
  readonly normalizedEmail: string;
  readonly code: string;
  readonly expiresInSec: number;
  readonly record: StoredOtpRecord;
}

@Injectable()
export class OtpService {
  constructor(
    @Inject(OTP_STORE)
    private readonly redis: OtpStore,
    private readonly crypto: CryptoService,
    private readonly config: ConfigService<ApiEnvConfig, true>,
  ) {}

  createOtpDraft(purpose: OtpPurpose, normalizedEmail: string): OtpDraft {
    const ttlSec = this.config.get('OTP_TTL_SEC', { infer: true });
    const code = String(randomInt(100_000, 1_000_000));
    const codeHash = this.crypto.hmacSha256Hex(
      this.hmacContext(purpose, normalizedEmail),
      code,
    );

    const record: StoredOtpRecord = {
      codeHash,
      attempts: 0,
      expiresAtMs: Date.now() + ttlSec * 1000,
    };

    return {
      purpose,
      normalizedEmail,
      code,
      expiresInSec: ttlSec,
      record,
    };
  }

  async persistOtpDraft(
    draft: OtpDraft,
  ): Promise<{ readonly code: string; readonly expiresInSec: number }> {
    // O contador de tentativas NÃO é zerado aqui: reemitir o código não pode
    // devolver palpites. Ele some no acerto ou quando expira sozinho.
    await this.redis.setJsonEx(
      this.redisKey(draft.purpose, draft.normalizedEmail),
      draft.expiresInSec,
      draft.record,
    );

    return { code: draft.code, expiresInSec: draft.expiresInSec };
  }

  /**
   * Libera (ou não) um novo código para o e-mail, por (finalidade, e-mail) e
   * não por IP: no máximo um a cada 60 s e 10 por dia. As duas travas são
   * INCR+EXPIRE atômicos (Lua) da porta OtpStore: na janela de 60 s só o
   * primeiro pedido recebe 1, o mesmo efeito de um SET NX EX. Chame antes de saber se a conta existe, para os dois caminhos
   * fazerem o mesmo trabalho; `false` significa pular o envio em silêncio.
   */
  async reserveIssuance(
    purpose: OtpPurpose,
    normalizedEmail: string,
  ): Promise<boolean> {
    const emailHash = this.crypto.sha256Hex(normalizedEmail);
    const maxAttempts = this.config.get('OTP_MAX_ATTEMPTS', { infer: true });
    const spentAttempts = Number(
      (await this.redis.getString(
        this.attemptsKey(purpose, normalizedEmail),
      )) ?? '0',
    );
    // Tentativas esgotadas ainda valem: um código novo chegaria já inútil.
    if (spentAttempts >= maxAttempts) {
      return false;
    }
    const requestsInCooldown = await this.redis.incrementCounterWithTtl(
      `otp_cooldown:${purpose}:${emailHash}`,
      OTP_ISSUE_COOLDOWN_SEC,
    );
    if (requestsInCooldown > 1) {
      return false;
    }
    const issuedToday = await this.redis.incrementCounterWithTtl(
      `otp_daily:${purpose}:${emailHash}`,
      OTP_DAILY_WINDOW_SEC,
    );
    return issuedToday <= OTP_DAILY_ISSUE_CAP;
  }

  async issueOtp(
    purpose: OtpPurpose,
    normalizedEmail: string,
  ): Promise<{ readonly code: string; readonly expiresInSec: number }> {
    const draft = this.createOtpDraft(purpose, normalizedEmail);
    return this.persistOtpDraft(draft);
  }

  async verifyAndConsumeOtp(
    purpose: OtpPurpose,
    normalizedEmail: string,
    candidateCode: string,
  ): Promise<boolean> {
    const key = this.redisKey(purpose, normalizedEmail);
    const attemptsKey = this.attemptsKey(purpose, normalizedEmail);
    const maxAttempts = this.config.get('OTP_MAX_ATTEMPTS', { infer: true });
    const record = await this.redis.getJson<StoredOtpRecord>(key);

    if (!record) {
      // Sem código não há o que contar; o contador antigo expira sozinho
      // (apagá-lo aqui zeraria as tentativas antes de um reenvio).
      return false;
    }
    if (Date.now() > record.expiresAtMs) {
      await this.redis.delKeys(key, attemptsKey);
      return false;
    }

    const remainingSec = Math.max(
      1,
      Math.ceil((record.expiresAtMs - Date.now()) / 1000),
    );
    const attemptNumber = await this.redis.incrementCounterWithTtl(
      attemptsKey,
      remainingSec,
    );
    if (attemptNumber > maxAttempts || record.attempts >= maxAttempts) {
      await this.redis.delKeys(key);
      return false;
    }

    const expectedHash = this.crypto.hmacSha256Hex(
      this.hmacContext(purpose, normalizedEmail),
      candidateCode,
    );

    if (this.crypto.safeEqualHex(record.codeHash, expectedHash)) {
      const deleted = await this.redis.delKeys(key);
      await this.redis.delKeys(attemptsKey);
      return deleted > 0;
    }

    if (attemptNumber >= maxAttempts) {
      await this.redis.delKeys(key);
    }
    return false;
  }

  private hmacContext(purpose: OtpPurpose, email: string): string {
    return `otp:${purpose}:${email}`;
  }

  private redisKey(purpose: OtpPurpose, email: string): string {
    return `otp:${purpose}:${this.crypto.sha256Hex(email)}`;
  }

  private attemptsKey(purpose: OtpPurpose, email: string): string {
    return `otp_attempts:${purpose}:${this.crypto.sha256Hex(email)}`;
  }
}
