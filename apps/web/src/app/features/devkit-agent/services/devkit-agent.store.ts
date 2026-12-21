import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import type {
  AsyncState,
  DevkitAgentCatalogResponse,
  DevkitAgentThreadDetail,
  DevkitAgentThreadSummary,
  DevkitPreferredTool,
} from '@covenant/shared';
import { type Observable, type Subscription, forkJoin } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { createAccountEpoch, resetOnAccountChange } from '../../../core/stores/account-scope.util';
import { AuthStore } from '../../../core/stores/auth.store';
import { PrivacyConsentStore } from '../../../core/stores/privacy-consent.store';
import { DevkitAgentApiClient } from './devkit-agent-api.client';

@Injectable({ providedIn: 'root' })
export class DevkitAgentStore implements OnDestroy {
  private readonly api = inject(DevkitAgentApiClient);
  private readonly auth = inject(AuthStore);
  private readonly privacy = inject(PrivacyConsentStore);
  private readonly epoch = createAccountEpoch();
  private workspaceSub: Subscription | null = null;
  private threadSub: Subscription | null = null;
  private metaSub: Subscription | null = null;
  private actionSub: Subscription | null = null;

  private readonly workspaceState = signal<
    AsyncState<{
      readonly catalog: DevkitAgentCatalogResponse;
      readonly threads: readonly DevkitAgentThreadSummary[];
    }>
  >({ status: 'idle' });
  private readonly activeThreadState = signal<DevkitAgentThreadDetail | null>(null);
  private readonly mutatingState = signal(false);
  private readonly mutationErrorState = signal<string | null>(null);

  readonly state = this.workspaceState.asReadonly();
  readonly activeThread = this.activeThreadState.asReadonly();
  readonly mutating = this.mutatingState.asReadonly();
  readonly mutationError = this.mutationErrorState.asReadonly();
  readonly aiConsentAccepted = this.privacy.aiAssistantOptIn;

  constructor() {
    resetOnAccountChange(() => this.resetAccountState());
  }

  readonly catalog = computed(() => {
    const current = this.workspaceState();
    return current.status === 'success' ? current.data.catalog : null;
  });

  readonly threads = computed(() => {
    const current = this.workspaceState();
    return current.status === 'success' ? current.data.threads : [];
  });

  readonly loadError = computed(() => {
    const current = this.workspaceState();
    return current.status === 'error' ? current.error.message : null;
  });

  loadWorkspace(): void {
    if (!this.auth.isAuthenticated()) {
      this.workspaceState.set({ status: 'idle' });
      this.activeThreadState.set(null);
      return;
    }

    this.workspaceSub?.unsubscribe();
    this.workspaceState.set({ status: 'loading' });
    this.mutationErrorState.set(null);
    const epoch = this.epoch.current();

    this.workspaceSub = forkJoin({
      catalog: this.api.getCatalog(),
      threadsRes: this.api.listThreads(20, 0),
    }).subscribe({
      next: ({ catalog, threadsRes }) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.workspaceState.set({
          status: 'success',
          data: { catalog, threads: threadsRes.items },
        });
        const firstThread = threadsRes.items[0];
        if (!this.activeThreadState() && firstThread) {
          this.selectThread(firstThread.threadId);
        }
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.workspaceState.set({
          status: 'error',
          error: {
            code: 'DEVKIT_LOAD_FAILED',
            message: extractApiErrorMessage(
              err,
              'Não foi possível carregar o Assistente Devkit MCP.',
            ),
            retryable: true,
          },
        });
      },
    });
  }

  setAiConsent(enabled: boolean): void {
    this.privacy.setAiAssistantOptIn(enabled);
    this.mutationErrorState.set(null);
  }

  startNewThread(): void {
    this.activeThreadState.set(null);
    this.mutationErrorState.set(null);
  }

  selectThread(threadId: string): void {
    this.threadSub?.unsubscribe();
    this.mutationErrorState.set(null);
    this.mutatingState.set(true);
    const epoch = this.epoch.current();
    this.threadSub = this.api.getThread(threadId).subscribe({
      next: (detail) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.activeThreadState.set(detail);
        this.mutatingState.set(false);
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.mutatingState.set(false);
        this.mutationErrorState.set(
          extractApiErrorMessage(err, 'Não foi possível abrir a thread selecionada.'),
        );
      },
    });
  }

  sendPrompt(prompt: string, preferredTool: DevkitPreferredTool): void {
    if (this.mutatingState()) {
      return;
    }
    if (!this.aiConsentAccepted()) {
      this.mutationErrorState.set(
        'Confirme o termo LGPD do Assistente IA antes de enviar o prompt.',
      );
      return;
    }

    const activeId = this.activeThreadState()?.threadId;
    this.runThreadMutation(
      this.api.runPrompt({
        ...(activeId ? { threadId: activeId } : {}),
        prompt,
        preferredTool,
        aiConsentAccepted: true,
      }),
      'Falha ao executar o grafo LangGraph.',
    );
  }

  resolveApproval(approved: boolean, note?: string): void {
    const active = this.activeThreadState();
    if (!active || this.mutatingState()) {
      return;
    }
    if (!this.aiConsentAccepted()) {
      this.mutationErrorState.set(
        'Confirme o termo LGPD do Assistente IA para aprovar ou rejeitar a etapa.',
      );
      return;
    }
    this.runThreadMutation(
      this.api.resumeApproval(active.threadId, {
        approved,
        ...(note?.trim() ? { note: note.trim() } : {}),
        aiConsentAccepted: true,
      }),
      'Falha ao retomar execução do checkpoint PostgreSQL.',
    );
  }

  private runThreadMutation(
    request$: Observable<DevkitAgentThreadDetail>,
    fallbackMessage: string,
  ): void {
    this.mutatingState.set(true);
    this.mutationErrorState.set(null);
    const epoch = this.epoch.current();
    this.actionSub?.unsubscribe();
    this.actionSub = request$.subscribe({
      next: (detail) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.activeThreadState.set(detail);
        this.mutatingState.set(false);
        this.refreshSidebarMetadata();
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.mutatingState.set(false);
        this.mutationErrorState.set(extractApiErrorMessage(err, fallbackMessage));
      },
    });
  }

  removeThread(threadId: string): void {
    if (this.mutatingState()) {
      return;
    }
    this.mutatingState.set(true);
    this.mutationErrorState.set(null);
    const epoch = this.epoch.current();
    this.actionSub?.unsubscribe();
    this.actionSub = this.api.deleteThread(threadId).subscribe({
      next: () => {
        if (!this.epoch.isCurrent(epoch)) return;
        if (this.activeThreadState()?.threadId === threadId) {
          this.activeThreadState.set(null);
        }
        this.mutatingState.set(false);
        this.refreshSidebarMetadata();
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.mutatingState.set(false);
        this.mutationErrorState.set(
          extractApiErrorMessage(err, 'Não foi possível remover a thread.'),
        );
      },
    });
  }

  ngOnDestroy(): void {
    this.cancelInFlight();
  }

  /** Cancela requisições em voo e descarta threads da conta que saiu. */
  private resetAccountState(): void {
    this.epoch.bump();
    this.cancelInFlight();
    this.workspaceState.set({ status: 'idle' });
    this.activeThreadState.set(null);
    this.mutatingState.set(false);
    this.mutationErrorState.set(null);
  }

  private cancelInFlight(): void {
    this.workspaceSub?.unsubscribe();
    this.threadSub?.unsubscribe();
    this.metaSub?.unsubscribe();
    this.actionSub?.unsubscribe();
  }

  private refreshSidebarMetadata(): void {
    this.metaSub?.unsubscribe();
    const epoch = this.epoch.current();
    this.metaSub = forkJoin({
      catalog: this.api.getCatalog(),
      threadsRes: this.api.listThreads(20, 0),
    }).subscribe({
      next: ({ catalog, threadsRes }) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.workspaceState.set({
          status: 'success',
          data: { catalog, threads: threadsRes.items },
        });
      },
      error: (err: unknown) => {
        if (!this.epoch.isCurrent(epoch)) return;
        this.mutationErrorState.set(
          extractApiErrorMessage(err, 'Não foi possível atualizar a lista de sessões Devkit.'),
        );
      },
    });
  }
}
