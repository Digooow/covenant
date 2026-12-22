import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import {
  AccountDataExportSchema,
  ActiveSessionsResponseSchema,
  type DeleteAccountInput,
  type DisableTotpInput,
  GenericMessageResponseSchema,
  PasskeyChallengeObjectSchema,
  PasskeySummarySchema,
  RevokeOtherSessionsResponseSchema,
  SecurityOverviewResponseSchema,
  TotpEnableResponseSchema,
  TotpSetupResponseSchema,
} from '@covenant/shared';
import { firstValueFrom } from 'rxjs';
import { extractApiErrorMessage } from '../http/api-error.util';
import { downloadAccountExport } from './account-export-download.util';
import { buildGoogleOAuthStartUrl } from './auth-cross-tab-sync.service';
import { createAccountEpoch, resetOnAccountChange } from './account-scope.util';
import { AuthStore } from './auth.store';
import {
  type ActiveSessionsState,
  DEFAULT_SEC_ERROR,
  type SecurityFeedback,
  type SecurityOverviewState,
  type TotpSetupUiState,
  isPasskeyCreationOptions,
} from './security-iam.models';

export type { ActiveSessionsState, SecurityOverviewState, TotpSetupUiState };

@Injectable({ providedIn: 'root' })
export class SecurityIamStore {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthStore);
  private readonly epoch = createAccountEpoch();

  private readonly dialogOpenSignal = signal(false);
  private readonly overviewSignal = signal<SecurityOverviewState>({ status: 'idle' });
  private readonly sessionsSignal = signal<ActiveSessionsState>({ status: 'idle' });
  private readonly totpStateSignal = signal<TotpSetupUiState>({ status: 'idle' });
  private readonly busyActionSignal = signal<string | null>(null);
  private readonly feedbackSignal = signal<SecurityFeedback | null>(null);

  readonly dialogOpen = this.dialogOpenSignal.asReadonly();
  readonly overviewState = this.overviewSignal.asReadonly();
  readonly sessionsState = this.sessionsSignal.asReadonly();
  readonly totpState = this.totpStateSignal.asReadonly();
  readonly busyAction = this.busyActionSignal.asReadonly();
  readonly feedback = this.feedbackSignal.asReadonly();

  constructor() {
    resetOnAccountChange(() => this.resetAccountState());
  }

  openDialog(): void {
    const pendingFeedback = this.auth.consumeSecurityFeedback();
    if (pendingFeedback !== null) this.feedbackSignal.set(pendingFeedback);
    else if (!this.dialogOpenSignal()) this.feedbackSignal.set(null);
    this.totpStateSignal.set({ status: 'idle' });
    this.dialogOpenSignal.set(true);
    this.auth.openSecuritySettings();
    void this.loadOverview();
  }

  closeDialog(): void {
    this.dialogOpenSignal.set(false);
    this.totpStateSignal.set({ status: 'idle' });
    this.feedbackSignal.set(null);
    this.auth.closeSecuritySettings();
  }

  async loadOverview(): Promise<void> {
    const epoch = this.epoch.current();
    this.overviewSignal.set({ status: 'loading' });
    try {
      const res = await firstValueFrom(this.http.get<unknown>('/api/v1/auth/security/overview'));
      if (!this.epoch.isCurrent(epoch)) return;
      const parsed = SecurityOverviewResponseSchema.safeParse(res);
      this.overviewSignal.set(
        parsed.success
          ? { status: 'ready', data: parsed.data }
          : { status: 'error', message: 'Resposta de segurança inválida.' },
      );
    } catch (err) {
      if (!this.epoch.isCurrent(epoch)) return;
      this.overviewSignal.set({
        status: 'error',
        message: extractApiErrorMessage(err, DEFAULT_SEC_ERROR),
      });
    }
  }

  async startTotpSetup(): Promise<void> {
    if (this.busyActionSignal()) return;
    const epoch = this.epoch.current();
    this.busyActionSignal.set('totp-setup');
    this.totpStateSignal.set({ status: 'loading' });
    try {
      const res = await firstValueFrom(this.http.post<unknown>('/api/v1/auth/mfa/totp/setup', {}));
      if (!this.epoch.isCurrent(epoch)) return;
      const parsed = TotpSetupResponseSchema.safeParse(res);
      this.totpStateSignal.set(
        parsed.success
          ? { status: 'qr-ready', data: parsed.data }
          : { status: 'error', message: 'Não foi possível gerar QR Code TOTP.' },
      );
    } catch (err) {
      if (!this.epoch.isCurrent(epoch)) return;
      this.totpStateSignal.set({
        status: 'error',
        message: extractApiErrorMessage(err, DEFAULT_SEC_ERROR),
      });
    } finally {
      if (this.epoch.isCurrent(epoch)) this.busyActionSignal.set(null);
    }
  }

  async confirmTotpEnable(code: string): Promise<void> {
    await this.runBusyAction('totp-enable', async (isCurrent) => {
      const res = await firstValueFrom(
        this.http.post<unknown>('/api/v1/auth/mfa/totp/enable', { code }),
      );
      if (!isCurrent()) return;
      const parsed = TotpEnableResponseSchema.safeParse(res);
      if (!parsed.success) {
        this.feedbackSignal.set({ tone: 'error', text: 'Resposta TOTP inesperada.' });
        return;
      }
      this.totpStateSignal.set({ status: 'enabled', backupCodes: parsed.data.backupCodes });
      this.feedbackSignal.set({ tone: 'ok', text: parsed.data.message });
      void this.auth.restoreSession();
      await this.loadOverview();
    });
  }

  async disableTotp(input: DisableTotpInput): Promise<void> {
    await this.runBusyAction('totp-disable', async (isCurrent) => {
      const res = await firstValueFrom(
        this.http.post<unknown>('/api/v1/auth/mfa/totp/disable', input),
      );
      if (!isCurrent()) return;
      const parsed = GenericMessageResponseSchema.safeParse(res);
      this.feedbackSignal.set({
        tone: 'ok',
        text: parsed.success ? parsed.data.message : '2FA TOTP desativado.',
      });
      this.totpStateSignal.set({ status: 'idle' });
      void this.auth.restoreSession();
      await this.loadOverview();
    });
  }

  async registerPasskey(label?: string): Promise<void> {
    if (this.busyActionSignal()) return;
    const epoch = this.epoch.current();
    this.busyActionSignal.set('passkey-add');
    this.feedbackSignal.set(null);
    try {
      const rawOptions = await firstValueFrom(
        this.http.post<unknown>('/api/v1/auth/passkeys/register/options', {}),
      );
      if (!this.epoch.isCurrent(epoch)) return;
      const parsedOptions = PasskeyChallengeObjectSchema.safeParse(rawOptions);
      if (!parsedOptions.success || !isPasskeyCreationOptions(parsedOptions.data)) {
        this.feedbackSignal.set({ tone: 'error', text: 'Opções WebAuthn inválidas.' });
        return;
      }
      const { startRegistration } = await import('@simplewebauthn/browser');
      const attestation = await startRegistration({ optionsJSON: parsedOptions.data });
      if (!this.epoch.isCurrent(epoch)) return;
      const saved = PasskeySummarySchema.safeParse(
        await firstValueFrom(
          this.http.post<unknown>('/api/v1/auth/passkeys/register/verify', {
            label: label?.trim() || undefined,
            response: attestation,
          }),
        ),
      );
      if (!this.epoch.isCurrent(epoch)) return;
      this.feedbackSignal.set({
        tone: 'ok',
        text: saved.success ? `Passkey "${saved.data.label}" cadastrada.` : 'Passkey cadastrada.',
      });
      await this.loadOverview();
    } catch (err) {
      if (!this.epoch.isCurrent(epoch)) return;
      const text =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Cadastro de Passkey cancelado no dispositivo.'
          : extractApiErrorMessage(err, DEFAULT_SEC_ERROR);
      this.feedbackSignal.set({ tone: 'error', text });
    } finally {
      if (this.epoch.isCurrent(epoch)) this.busyActionSignal.set(null);
    }
  }

  async removePasskey(id: string): Promise<void> {
    await this.runBusyAction(`passkey-del-${id}`, async (isCurrent) => {
      await firstValueFrom(this.http.delete(`/api/v1/auth/passkeys/${encodeURIComponent(id)}`));
      if (!isCurrent()) return;
      this.feedbackSignal.set({ tone: 'ok', text: 'Passkey removida.' });
      await this.loadOverview();
    });
  }

  linkGoogle(): void {
    globalThis.location.assign(buildGoogleOAuthStartUrl(globalThis.location?.pathname));
  }

  async unlinkGoogle(): Promise<void> {
    await this.runBusyAction('google-unlink', async (isCurrent) => {
      await firstValueFrom(this.http.delete('/api/v1/auth/google'));
      if (!isCurrent()) return;
      this.feedbackSignal.set({ tone: 'ok', text: 'Conta Google desvinculada.' });
      await this.loadOverview();
    });
  }

  async loadSessions(): Promise<void> {
    const epoch = this.epoch.current();
    this.sessionsSignal.set({ status: 'loading' });
    try {
      const res = await firstValueFrom(this.http.get<unknown>('/api/v1/auth/sessions'));
      if (!this.epoch.isCurrent(epoch)) return;
      const parsed = ActiveSessionsResponseSchema.safeParse(res);
      this.sessionsSignal.set(
        parsed.success
          ? { status: 'ready', sessions: parsed.data.sessions }
          : { status: 'error', message: 'Resposta de sessões inválida.' },
      );
    } catch (err) {
      if (!this.epoch.isCurrent(epoch)) return;
      this.sessionsSignal.set({
        status: 'error',
        message: extractApiErrorMessage(err, DEFAULT_SEC_ERROR),
      });
    }
  }

  async revokeOtherSessions(): Promise<void> {
    await this.runBusyAction('sessions-revoke-others', async (isCurrent) => {
      const res = await firstValueFrom(
        this.http.post<unknown>('/api/v1/auth/sessions/revoke-others', {}),
      );
      if (!isCurrent()) return;
      const parsed = RevokeOtherSessionsResponseSchema.safeParse(res);
      this.feedbackSignal.set({
        tone: 'ok',
        text: parsed.success ? parsed.data.message : 'Outras sessões encerradas.',
      });
      await this.loadSessions();
    });
  }

  async exportAccountData(): Promise<void> {
    await this.runBusyAction('lgpd-export', async (isCurrent) => {
      const res = await firstValueFrom(this.http.get<unknown>('/api/v1/auth/me/export'));
      if (!isCurrent()) return;
      const parsed = AccountDataExportSchema.safeParse(res);
      if (!parsed.success) {
        this.feedbackSignal.set({
          tone: 'error',
          text: 'Não foi possível validar o arquivo de exportação.',
        });
        return;
      }
      downloadAccountExport(parsed.data);
      this.feedbackSignal.set({
        tone: 'ok',
        text: 'Arquivo JSON com seus dados exportado com sucesso (LGPD).',
      });
    });
  }

  /** Exclusão LGPD: a API exige nome de jogador + senha, TOTP ou login recente. */
  async deleteAccount(input: DeleteAccountInput): Promise<void> {
    await this.runBusyAction('lgpd-delete', async (isCurrent) => {
      await firstValueFrom(this.http.delete<unknown>('/api/v1/auth/me', { body: input }));
      if (!isCurrent()) return;
      this.closeDialog();
      this.auth.logout();
    });
  }

  private async runBusyAction(
    actionKey: string,
    work: (isCurrent: () => boolean) => Promise<void>,
  ): Promise<void> {
    if (this.busyActionSignal()) return;
    const epoch = this.epoch.current();
    const isCurrent = () => this.epoch.isCurrent(epoch);
    this.busyActionSignal.set(actionKey);
    this.feedbackSignal.set(null);
    try {
      await work(isCurrent);
    } catch (err) {
      if (isCurrent())
        this.feedbackSignal.set({
          tone: 'error',
          text: extractApiErrorMessage(err, DEFAULT_SEC_ERROR),
        });
    } finally {
      if (isCurrent()) this.busyActionSignal.set(null);
    }
  }

  /** Descarta tudo que pertence à conta que saiu (segredo TOTP, códigos, sessões). */
  private resetAccountState(): void {
    this.epoch.bump();
    this.dialogOpenSignal.set(false);
    this.overviewSignal.set({ status: 'idle' });
    this.sessionsSignal.set({ status: 'idle' });
    this.totpStateSignal.set({ status: 'idle' });
    this.busyActionSignal.set(null);
    this.feedbackSignal.set(null);
  }
}
