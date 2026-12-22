import { BadRequestException, Injectable } from '@nestjs/common';
import type {
  ForgotPasswordInput,
  ResendEmailOtpInput,
  ResetPasswordOtpInput,
  VerifyEmailOtpInput,
} from '@covenant/shared';
import * as argon2 from 'argon2';
import { AccountRepository } from './account.repository';
import { AuthOutboxPublisher } from './auth-outbox-publisher.service';
import { OtpService } from './otp.service';
import { SessionService } from './session.service';

@Injectable()
export class AccountRecoveryService {
  constructor(
    private readonly accountRepository: AccountRepository,
    private readonly sessionService: SessionService,
    private readonly otpService: OtpService,
    private readonly outboxPublisher: AuthOutboxPublisher,
  ) {}

  async verifyEmailOtp(
    input: VerifyEmailOtpInput,
    traceId: string | null,
  ): Promise<{ readonly message: string }> {
    const valid = await this.otpService.verifyAndConsumeOtp(
      'verify',
      input.email,
      input.code,
    );
    if (!valid) {
      throw new BadRequestException(
        'Código de verificação inválido, expirado ou tentativas esgotadas.',
      );
    }

    // Trava por e-mail antes da busca: existindo ou não a conta, o trabalho é o mesmo.
    const canIssue = await this.otpService.reserveIssuance(
      'verify',
      input.email,
    );
    const account =
      await this.accountRepository.findVerificationIdentityByEmail(input.email);

    if (canIssue && account?.emailVerifiedAt === null) {
      const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
        aggregateId: account.id,
        template: 'welcome',
        toEmail: account.email,
        username: account.username,
        subject: 'Covenant — Conta verificada!',
        traceId,
      });
      await this.accountRepository.markEmailVerifiedWithOutbox(
        account.id,
        outboxEvent,
      );
    }

    return { message: 'E-mail verificado com sucesso.' };
  }

  async resendVerificationOtp(
    input: ResendEmailOtpInput,
    traceId: string | null,
  ): Promise<{ readonly message: string }> {
    // Trava por e-mail antes da busca: existindo ou não a conta, o trabalho é o mesmo.
    const canIssue = await this.otpService.reserveIssuance(
      'verify',
      input.email,
    );
    const account =
      await this.accountRepository.findVerificationIdentityByEmail(input.email);

    if (canIssue && account?.emailVerifiedAt === null) {
      const { code: otpCode } = await this.otpService.issueOtp(
        'verify',
        account.email,
      );
      const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
        aggregateId: account.id,
        template: 'email_verification_otp',
        toEmail: account.email,
        username: account.username,
        subject: 'Covenant — Novo código de verificação',
        otpCode,
        traceId,
      });
      await this.accountRepository.enqueueOutboxEvent(outboxEvent);
    }

    return {
      message:
        'Se o e-mail existir e ainda não estiver verificado, enviaremos um código de 6 dígitos.',
    };
  }

  async forgotPassword(
    input: ForgotPasswordInput,
    traceId: string | null,
  ): Promise<{ readonly message: string }> {
    const canIssue = await this.otpService.reserveIssuance(
      'reset',
      input.email,
    );
    const account = await this.accountRepository.findBasicIdentityByEmail(
      input.email,
    );

    if (canIssue && account) {
      const { code: otpCode } = await this.otpService.issueOtp(
        'reset',
        account.email,
      );
      const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
        aggregateId: account.id,
        template: 'password_reset_otp',
        toEmail: account.email,
        username: account.username,
        subject: 'Covenant — Código de recuperação de senha',
        otpCode,
        traceId,
      });
      await this.accountRepository.enqueueOutboxEvent(outboxEvent);
    }

    return {
      message:
        'Se o e-mail estiver cadastrado, enviaremos um código de 6 dígitos válido por 10 minutos.',
    };
  }

  async resetPasswordWithOtp(
    input: ResetPasswordOtpInput,
    traceId: string | null,
  ): Promise<{ readonly message: string }> {
    const valid = await this.otpService.verifyAndConsumeOtp(
      'reset',
      input.email,
      input.code,
    );
    if (!valid) {
      throw new BadRequestException(
        'Código de recuperação inválido, expirado ou tentativas esgotadas.',
      );
    }

    const account = await this.accountRepository.findBasicIdentityByEmail(
      input.email,
    );

    if (!account) {
      throw new BadRequestException('Solicitação de recuperação inválida.');
    }

    const newHash = await argon2.hash(input.newPassword, {
      type: argon2.argon2id,
    });
    const outboxEvent = this.outboxPublisher.buildEncryptedEmailEvent({
      aggregateId: account.id,
      template: 'security_alert',
      toEmail: account.email,
      username: account.username,
      subject: 'Covenant — Senha alterada com sucesso',
      detail:
        'Sua senha foi redefinida com sucesso e todas as sessões ativas foram encerradas.',
      traceId,
    });

    await this.accountRepository.resetPasswordAndRevokeTokensWithOutbox(
      account.id,
      newHash,
      outboxEvent,
    );

    await this.sessionService.revokeAllForAccount(account.id);

    return {
      message: 'Senha redefinida com sucesso. Faça login com a nova senha.',
    };
  }
}
