import { signal } from '@angular/core';
import type { SecurityFeedbackBanner } from './auth-cross-tab-sync.service';
import type {
  AuthDialogMode,
  AuthMutationState,
  VisitorPromptContext,
} from './auth-recovery.service';

/** Estado de diálogo do login: prompt de acesso, mutação em curso e modal de segurança. */
export class AuthDialogState {
  private readonly visitorPromptSignal = signal<VisitorPromptContext | null>(null);
  private readonly securityModalOpenSignal = signal(false);
  private readonly pendingSecurityFeedbackSignal = signal<SecurityFeedbackBanner | null>(null);
  private readonly mutationSignal = signal<AuthMutationState>({ status: 'idle' });

  readonly visitorPrompt = this.visitorPromptSignal.asReadonly();
  readonly securityModalOpen = this.securityModalOpenSignal.asReadonly();
  readonly mutationState = this.mutationSignal.asReadonly();

  targetRoute = (): string | undefined => this.visitorPromptSignal()?.targetRoute;

  /** Marca a mutação como em curso; devolve `false` se já havia outra rodando. */
  beginSubmitting(): boolean {
    if (this.mutationSignal().status === 'submitting') return false;
    this.mutationSignal.set({ status: 'submitting' });
    return true;
  }

  fail = (message: string) => this.mutationSignal.set({ status: 'error', message });
  succeed = (message: string) => this.mutationSignal.set({ status: 'success', message });
  settle = () => this.mutationSignal.set({ status: 'idle' });

  clearFeedback(): void {
    const status = this.mutationSignal().status;
    if (status === 'error' || status === 'success') this.settle();
  }

  requestAccess(
    title: string,
    description: string,
    targetRoute?: string,
    initialMode?: AuthDialogMode,
  ): void {
    this.settle();
    this.visitorPromptSignal.set({ title, description, targetRoute, initialMode });
  }

  closePrompt = () => this.visitorPromptSignal.set(null);

  dismissPrompt(): void {
    this.settle();
    this.closePrompt();
  }

  openSecurity = () => this.securityModalOpenSignal.set(true);
  closeSecurity = () => this.securityModalOpenSignal.set(false);

  queueSecurityFeedback(feedback: SecurityFeedbackBanner): void {
    this.pendingSecurityFeedbackSignal.set(feedback);
    this.openSecurity();
  }

  consumeSecurityFeedback(): SecurityFeedbackBanner | null {
    const current = this.pendingSecurityFeedbackSignal();
    this.pendingSecurityFeedbackSignal.set(null);
    return current;
  }

  /** Fecha prompt e modal ao sair da conta. */
  reset(): void {
    this.closePrompt();
    this.closeSecurity();
  }
}
