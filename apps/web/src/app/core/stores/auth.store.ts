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
import { AuthDialogState } from './auth-dialog.state';
import {
  AuthCrossTabSyncService,
  type OAuthCallbackParams,
  type SecurityFeedbackBanner,
  buildGoogleOAuthStartUrl,
} from './auth-cross-tab-sync.service';
import {
  type AuthDialogMode,
  AuthRecoveryService,
  type GenericMessageOutcome,
  type SessionBootstrapOutcome,
  type SessionResponseOutcome,
  resolveAuthOutcomeError,
} from './auth-recovery.service';

export type { AuthDialogMode };
export type { AuthMutationState, VisitorPromptContext } from './auth-recovery.service';

@Injectable({ providedIn: 'root' })
export class AuthStore implements OnDestroy {
  private readonly router = inject(Router);
  private readonly recovery = inject(AuthRecoveryService);
  private readonly crossTabSync = inject(AuthCrossTabSyncService);
  private readonly accessPolicy = inject(AUTH_ACCESS_POLICY);

  private readonly sessionSignal = signal<AuthSessionResponse | null>(null);
  private readonly dialog = new AuthDialogState();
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
  readonly canModerateBooks = computed(() => {
    const role = this.account()?.role;
    return this.isAuthenticated() && (role === 'MODERATOR' || role === 'ADMIN');
  });
  readonly devFeaturesUnlocked = computed(() => this.accessPolicy.unlockGameFeaturesWithoutLogin);
  readonly canAccessDevkit = computed(() => this.devFeaturesUnlocked() || this.isAdmin());
  readonly canAccessProtectedFeatures = computed(
    () => this.isAuthenticated() || this.devFeaturesUnlocked(),
  );
  readonly accessMode = computed<AccessMode>(() =>
    this.isAuthenticated() ? 'account' : 'visitor',
  );
  readonly visitorPrompt = this.dialog.visitorPrompt;
  readonly securityModalOpen = this.dialog.securityModalOpen;
  readonly mutationState = this.dialog.mutationState;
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

  consumeSecurityFeedback = (): SecurityFeedbackBanner | null =>
    this.dialog.consumeSecurityFeedback();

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
    if (!this.dialog.beginSubmitting()) return;
    const outcome = await this.recovery.authenticateWithPasskey(email);
    if ('customError' in outcome) {
      this.dialog.fail(outcome.customError);
      return;
    }
    this.handleSessionOutcome(outcome);
  }

  signInWithGoogle = () => {
    if (this.providersSignal().googleEnabled)
      globalThis.location.assign(this.resolveGoogleStartUrl());
  };

  resolveGoogleStartUrl = () =>
    buildGoogleOAuthStartUrl(this.dialog.targetRoute() ?? globalThis.location?.pathname);

  verifyEmailOtp(input: VerifyEmailOtpInput): void {
    if (!this.dialog.beginSubmitting()) return;
    const targetRoute = this.dialog.targetRoute();

    this.recovery.verifyEmailOtp(input).subscribe((outcome) => {
      const errorMsg = resolveAuthOutcomeError(outcome, 'Resposta inválida do servidor.');
      if (errorMsg) {
        this.dialog.fail(errorMsg);
        return;
      }
      const current = this.sessionSignal();
      if (current?.account.email.toLowerCase() === input.email.trim().toLowerCase()) {
        this.sessionSignal.set({
          ...current,
          account: { ...current.account, emailVerifiedAt: new Date().toISOString() },
        });
      }
      this.dialog.dismissPrompt();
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
    this.dialog.settle();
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
      this.dialog.targetRoute(),
      'mfa-challenge',
    );

  requestAccountAccess = (
    title: string,
    description: string,
    targetRoute?: string,
    initialMode?: AuthDialogMode,
  ): void => this.dialog.requestAccess(title, description, targetRoute, initialMode);

  dismissVisitorPrompt = () => this.dialog.dismissPrompt();
  openSecuritySettings = () => this.dialog.openSecurity();
  closeSecuritySettings = () => this.dialog.closeSecurity();
  clearMutationFeedback = () => this.dialog.clearFeedback();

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
    this.dialog.reset();
  }

  private submitSessionPost(url: string, body: unknown): void {
    if (!this.dialog.beginSubmitting()) return;
    this.recovery.postSession(url, body).subscribe((outcome) => this.handleSessionOutcome(outcome));
  }

  private runMessageMutation(obs: Observable<GenericMessageOutcome>, onSuccess?: () => void): void {
    if (!this.dialog.beginSubmitting()) return;
    obs.subscribe((outcome) => {
      const errorMsg = resolveAuthOutcomeError(outcome, 'Resposta inválida do servidor.');
      if (errorMsg || 'httpError' in outcome || !outcome.success) {
        this.dialog.fail(errorMsg ?? 'Resposta inválida do servidor.');
        return;
      }
      this.dialog.succeed(outcome.data.message);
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
    if (feedback) this.dialog.queueSecurityFeedback(feedback);
  }

  private handleSessionOutcome(outcome: SessionResponseOutcome): void {
    const errorMsg = resolveAuthOutcomeError(
      outcome,
      'Resposta de sessão inválida recebida do servidor.',
    );
    if (errorMsg || 'httpError' in outcome || !outcome.success) {
      this.dialog.fail(errorMsg ?? 'Resposta de sessão inválida recebida do servidor.');
      return;
    }

    const targetRoute = this.dialog.targetRoute();
    this.applySessionAndBroadcast(outcome.data);
    this.dialog.settle();
    if (outcome.data.sessionState === 'MFA_PENDING') {
      this.openMfaChallengePrompt();
      return;
    }
    this.dialog.closePrompt();
    if (targetRoute) void this.router.navigateByUrl(targetRoute);
  }

  private openGoogleAuthErrorPrompt(errorCode: string): void {
    this.requestAccountAccess(
      'Entrar com Google',
      'Não foi possível concluir o login OIDC com sua conta Google.',
      undefined,
      'login',
    );
    this.dialog.fail(this.crossTabSync.mapOAuthErrorCode(errorCode));
  }

  private async executeRefresh(): Promise<boolean> {
    const epoch = this.sessionEpoch;
    const parsed = await this.recovery.postRefreshToken();
    if (this.sessionEpoch !== epoch) {
      return false;
    }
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
