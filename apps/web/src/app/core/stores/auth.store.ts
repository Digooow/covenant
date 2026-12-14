import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type {
  AccessMode,
  AccountProfile,
  AuthSessionResponse,
  ForgotPasswordInput,
  LoginAccountInput,
  MfaChallengeVerifyInput,
  RegisterAccountInput,
  ResendEmailOtpInput,
  ResetPasswordOtpInput,
  SessionAuthState,
  VerifyEmailOtpInput,
} from '@covenant/shared';
import { type Observable, finalize } from 'rxjs';
import { AUTH_ACCESS_POLICY } from '../config/auth-access-policy';
import {
  AuthCrossTabSyncService,
  type OAuthCallbackParams,
  type SecurityFeedbackBanner,
  buildGoogleOAuthStartUrl,
} from './auth-cross-tab-sync.service';
import {
  type AuthDialogMode,
  type AuthMutationState,
  AuthRecoveryService,
  type GenericMessageOutcome,
  type SessionBootstrapOutcome,
  type SessionResponseOutcome,
  type VisitorPromptContext,
  resolveAuthOutcomeError,
} from './auth-recovery.service';

export type { AuthDialogMode, AuthMutationState, VisitorPromptContext };

@Injectable({ providedIn: 'root' })
export class AuthStore implements OnDestroy {
  private readonly router = inject(Router);
  private readonly recovery = inject(AuthRecoveryService);
  private readonly crossTabSync = inject(AuthCrossTabSyncService);
  private readonly accessPolicy = inject(AUTH_ACCESS_POLICY);

  private readonly sessionSignal = signal<AuthSessionResponse | null>(null);
  private readonly visitorPromptSignal = signal<VisitorPromptContext | null>(null);
  private readonly securityModalOpenSignal = signal(false);
  private readonly pendingSecurityFeedbackSignal = signal<SecurityFeedbackBanner | null>(null);
  private readonly mutationSignal = signal<AuthMutationState>({ status: 'idle' });
  private readonly providersSignal = signal<{ googleEnabled: boolean; webauthnEnabled: boolean }>({
    googleEnabled: false,
    webauthnEnabled: true,
  });
  private initialRestorePromise: Promise<void> | null = null;
  private sessionEpoch = 0;

  readonly account = computed<AccountProfile | null>(() => this.sessionSignal()?.account ?? null);
  readonly sessionState = computed(() => this.sessionSignal()?.sessionState ?? null);
  readonly mfaMethods = computed(() => this.sessionSignal()?.mfaMethods ?? []);
  readonly isMfaPending = computed(() => this.sessionState() === 'MFA_PENDING');
  readonly isAuthenticated = computed(() => this.sessionState() === 'AUTHENTICATED');
  readonly isAdmin = computed(() => this.isAuthenticated() && this.account()?.role === 'ADMIN');
  readonly devFeaturesUnlocked = computed(() => this.accessPolicy.unlockGameFeaturesWithoutLogin);
  readonly canAccessDevkit = computed(() => this.devFeaturesUnlocked() || this.isAdmin());
  readonly canAccessProtectedFeatures = computed(
    () => this.isAuthenticated() || this.devFeaturesUnlocked(),
  );
  readonly accessMode = computed<AccessMode>(() =>
    this.isAuthenticated() ? 'account' : 'visitor',
  );
  readonly visitorPrompt = this.visitorPromptSignal.asReadonly();
  readonly securityModalOpen = this.securityModalOpenSignal.asReadonly();
  readonly mutationState = this.mutationSignal.asReadonly();
  readonly providers = this.providersSignal.asReadonly();

  constructor() {
    this.crossTabSync.connect((msg) =>
      msg.type === 'logout' ? this.clearLocalSessionState() : this.sessionSignal.set(msg.session),
    );
  }

  restoreSession(): Promise<void> {
    const promise = new Promise<void>((resolve) => {
      const oauthReturn = this.crossTabSync.consumeOAuthCallbackParams();
      this.loadProviders();
      this.recovery.fetchSessionBootstrap().subscribe({
        next: (parsed) => this.applyBootstrapResult(parsed, oauthReturn, resolve),
        error: () => resolve(),
      });
    });
    this.initialRestorePromise ??= promise;
    return promise;
  }

  restoreInitialSession = (): Promise<void> => this.initialRestorePromise ?? this.restoreSession();

  consumeSecurityFeedback(): SecurityFeedbackBanner | null {
    const current = this.pendingSecurityFeedbackSignal();
    this.pendingSecurityFeedbackSignal.set(null);
    return current;
  }

  loadProviders = () =>
    this.recovery.fetchProviders().subscribe((parsed) => {
      if (parsed?.success) this.providersSignal.set(parsed.data);
    });

  login = (input: LoginAccountInput) => this.submitSessionPost('/api/v1/auth/login', input);
  register = (input: RegisterAccountInput) =>
    this.submitSessionPost('/api/v1/auth/register', input);
  verifyMfaChallenge = (input: MfaChallengeVerifyInput) =>
    this.submitSessionPost('/api/v1/auth/mfa/verify', input);

  async loginWithPasskey(email?: string): Promise<void> {
    if (!this.beginSubmitting()) return;
    const outcome = await this.recovery.authenticateWithPasskey(email);
    if ('customError' in outcome) {
      this.setMutationError(outcome.customError);
      return;
    }
    this.handleSessionOutcome(outcome);
  }

  signInWithGoogle = () => {
    if (this.providersSignal().googleEnabled)
      globalThis.location.assign(this.resolveGoogleStartUrl());
  };

  resolveGoogleStartUrl = () =>
    buildGoogleOAuthStartUrl(
      this.visitorPromptSignal()?.targetRoute ?? globalThis.location?.pathname,
    );

  verifyEmailOtp(input: VerifyEmailOtpInput): void {
    if (!this.beginSubmitting()) return;
    const targetRoute = this.visitorPromptSignal()?.targetRoute;

    this.recovery.verifyEmailOtp(input).subscribe((outcome) => {
      const errorMsg = resolveAuthOutcomeError(outcome, 'Resposta inválida do servidor.');
      if (errorMsg) {
        this.setMutationError(errorMsg);
        return;
      }
      const current = this.sessionSignal();
      if (current?.account.email.toLowerCase() === input.email.trim().toLowerCase()) {
        this.sessionSignal.set({
          ...current,
          account: { ...current.account, emailVerifiedAt: new Date().toISOString() },
        });
      }
      this.mutationSignal.set({ status: 'idle' });
      this.visitorPromptSignal.set(null);
      if (targetRoute) void this.router.navigateByUrl(targetRoute);
    });
  }

  resendVerificationOtp = (input: ResendEmailOtpInput) =>
    this.runMessageMutation(this.recovery.resendVerificationOtp(input));

  requestPasswordReset = (input: ForgotPasswordInput) =>
    this.runMessageMutation(this.recovery.requestPasswordReset(input));

  resetPasswordWithOtp = (input: ResetPasswordOtpInput) =>
    this.runMessageMutation(this.recovery.resetPasswordWithOtp(input), () => {
      this.sessionSignal.set(null);
      this.crossTabSync.broadcast({ type: 'logout' });
    });

  refreshSession = (): Observable<boolean> =>
    this.crossTabSync.createSingleflightRefresh(() => this.executeRefresh());

  logout(): void {
    const epoch = ++this.sessionEpoch;
    this.clearLocalSessionState();
    this.mutationSignal.set({ status: 'idle' });
    this.crossTabSync.broadcast({ type: 'logout' });
    this.recovery.postLogout().subscribe({
      next: () => (this.sessionEpoch === epoch ? this.sessionSignal.set(null) : undefined),
      error: () => undefined,
    });
  }

  ngOnDestroy = () => this.crossTabSync.ngOnDestroy();

  openMfaChallengePrompt = () =>
    this.requestAccountAccess(
      'Verificação em 2 Etapas (2FA)',
      'Sua sessão está em estado MFA_PENDING. Confirme com seu Authenticator App, código de backup ou Passkey.',
      this.visitorPromptSignal()?.targetRoute,
      'mfa-challenge',
    );

  requestAccountAccess(
    title: string,
    description: string,
    targetRoute?: string,
    initialMode?: AuthDialogMode,
  ): void {
    this.mutationSignal.set({ status: 'idle' });
    this.visitorPromptSignal.set({ title, description, targetRoute, initialMode });
  }

  dismissVisitorPrompt(): void {
    this.mutationSignal.set({ status: 'idle' });
    this.visitorPromptSignal.set(null);
  }

  openSecuritySettings = () => this.securityModalOpenSignal.set(true);
  closeSecuritySettings = () => this.securityModalOpenSignal.set(false);

  clearMutationFeedback(): void {
    const status = this.mutationSignal().status;
    if (status === 'error' || status === 'success') this.mutationSignal.set({ status: 'idle' });
  }

  private beginSubmitting(): boolean {
    if (this.mutationSignal().status === 'submitting') return false;
    this.mutationSignal.set({ status: 'submitting' });
    return true;
  }

  private readonly setMutationError = (message: string) =>
    this.mutationSignal.set({ status: 'error', message });

  private applyBootstrapResult(
    parsed: SessionBootstrapOutcome,
    oauthReturn: OAuthCallbackParams,
    done: () => void,
  ): void {
    const session = parsed?.success ? parsed.data : null;
    if (session?.authenticated) {
      this.sessionSignal.set(session);
      this.handleAuthenticatedOAuthReturn(session.sessionState, oauthReturn);
      done();
      return;
    }
    this.sessionSignal.set(null);
    if (oauthReturn.authError) this.openGoogleAuthErrorPrompt(oauthReturn.authError);
    if (!session?.canRefresh) {
      done();
      return;
    }
    this.refreshSession().pipe(finalize(done)).subscribe();
  }

  private clearLocalSessionState(): void {
    this.sessionSignal.set(null);
    this.visitorPromptSignal.set(null);
    this.securityModalOpenSignal.set(false);
  }

  private submitSessionPost(url: string, body: unknown): void {
    if (!this.beginSubmitting()) return;
    this.recovery.postSession(url, body).subscribe((outcome) => this.handleSessionOutcome(outcome));
  }

  private runMessageMutation(obs: Observable<GenericMessageOutcome>, onSuccess?: () => void): void {
    if (!this.beginSubmitting()) return;
    obs.subscribe((outcome) => {
      const errorMsg = resolveAuthOutcomeError(outcome, 'Resposta inválida do servidor.');
      if (errorMsg || 'httpError' in outcome || !outcome.success) {
        this.setMutationError(errorMsg ?? 'Resposta inválida do servidor.');
        return;
      }
      this.mutationSignal.set({ status: 'success', message: outcome.data.message });
      onSuccess?.();
    });
  }

  private handleAuthenticatedOAuthReturn(
    sessionState: SessionAuthState,
    oauthReturn: OAuthCallbackParams,
  ): void {
    if (sessionState === 'MFA_PENDING') {
      this.openMfaChallengePrompt();
      return;
    }
    const feedback = this.crossTabSync.resolveAuthenticatedOAuthFeedback(oauthReturn);
    if (feedback) {
      this.pendingSecurityFeedbackSignal.set(feedback);
      this.openSecuritySettings();
    }
  }

  private handleSessionOutcome(outcome: SessionResponseOutcome): void {
    const errorMsg = resolveAuthOutcomeError(
      outcome,
      'Resposta de sessão inválida recebida do servidor.',
    );
    if (errorMsg || 'httpError' in outcome || !outcome.success) {
      this.setMutationError(errorMsg ?? 'Resposta de sessão inválida recebida do servidor.');
      return;
    }

    const targetRoute = this.visitorPromptSignal()?.targetRoute;
    this.applySessionAndBroadcast(outcome.data);
    this.mutationSignal.set({ status: 'idle' });
    if (outcome.data.sessionState === 'MFA_PENDING') {
      this.openMfaChallengePrompt();
      return;
    }
    this.visitorPromptSignal.set(null);
    if (targetRoute) void this.router.navigateByUrl(targetRoute);
  }

  private openGoogleAuthErrorPrompt(errorCode: string): void {
    this.requestAccountAccess(
      'Entrar com Google',
      'Não foi possível concluir o login OIDC com sua conta Google.',
      undefined,
      'login',
    );
    this.setMutationError(this.crossTabSync.mapOAuthErrorCode(errorCode));
  }

  private async executeRefresh(): Promise<boolean> {
    const parsed = await this.recovery.postRefreshToken();
    if (!parsed?.success) {
      this.sessionSignal.set(null);
      this.crossTabSync.broadcast({ type: 'logout' });
      return false;
    }
    this.applySessionAndBroadcast(parsed.data);
    return true;
  }

  private applySessionAndBroadcast(session: AuthSessionResponse): void {
    this.sessionEpoch += 1;
    this.sessionSignal.set(session);
    this.crossTabSync.broadcast({ type: 'session', session });
  }
}
