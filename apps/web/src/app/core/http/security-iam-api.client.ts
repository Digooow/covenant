import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { DeleteAccountInput, DisableTotpInput } from '@covenant/shared';
import { firstValueFrom } from 'rxjs';

/**
 * Chamadas HTTP da tela de segurança (TOTP, passkeys, Google, sessões e LGPD).
 * Devolve a resposta crua: quem valida com o schema e decide a mensagem é o
 * `SecurityIamStore`.
 */
@Injectable({ providedIn: 'root' })
export class SecurityIamApiClient {
  private readonly http = inject(HttpClient);

  getOverview(): Promise<unknown> {
    return firstValueFrom(this.http.get<unknown>('/api/v1/auth/security/overview'));
  }

  startTotpSetup(): Promise<unknown> {
    return firstValueFrom(this.http.post<unknown>('/api/v1/auth/mfa/totp/setup', {}));
  }

  enableTotp(code: string): Promise<unknown> {
    return firstValueFrom(this.http.post<unknown>('/api/v1/auth/mfa/totp/enable', { code }));
  }

  disableTotp(input: DisableTotpInput): Promise<unknown> {
    return firstValueFrom(this.http.post<unknown>('/api/v1/auth/mfa/totp/disable', input));
  }

  passkeyRegistrationOptions(): Promise<unknown> {
    return firstValueFrom(this.http.post<unknown>('/api/v1/auth/passkeys/register/options', {}));
  }

  verifyPasskeyRegistration(label: string | undefined, response: unknown): Promise<unknown> {
    return firstValueFrom(
      this.http.post<unknown>('/api/v1/auth/passkeys/register/verify', { label, response }),
    );
  }

  removePasskey(id: string): Promise<unknown> {
    return firstValueFrom(this.http.delete(`/api/v1/auth/passkeys/${encodeURIComponent(id)}`));
  }

  unlinkGoogle(): Promise<unknown> {
    return firstValueFrom(this.http.delete('/api/v1/auth/google'));
  }

  listSessions(): Promise<unknown> {
    return firstValueFrom(this.http.get<unknown>('/api/v1/auth/sessions'));
  }

  revokeOtherSessions(): Promise<unknown> {
    return firstValueFrom(this.http.post<unknown>('/api/v1/auth/sessions/revoke-others', {}));
  }

  exportAccountData(): Promise<unknown> {
    return firstValueFrom(this.http.get<unknown>('/api/v1/auth/me/export'));
  }

  deleteAccount(input: DeleteAccountInput): Promise<unknown> {
    return firstValueFrom(this.http.delete<unknown>('/api/v1/auth/me', { body: input }));
  }
}
