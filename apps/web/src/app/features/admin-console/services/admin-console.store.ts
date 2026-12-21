import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import type {
  AccountRole,
  AdminDatabaseSummaryResponse,
  AdminKafkaSummaryResponse,
  AdminOutboxStatusFilter,
  AdminOverviewResponse,
  AdminRedisPurgeablePrefix,
  AdminRedisQuery,
  AdminRedisSummaryResponse,
  AdminTelemetryResponse,
  AdminUsersResponse,
  AsyncState,
} from '@covenant/shared';
import { type Observable, Subscription } from 'rxjs';
import { extractApiErrorMessage } from '../../../core/http/api-error.util';
import { AdminApiClient } from './admin-api.client';

export type AdminConsoleTab = 'overview' | 'users' | 'database' | 'redis' | 'kafka' | 'telemetry';

const PAGE_LIMIT = 20;

@Injectable()
export class AdminConsoleStore implements OnDestroy {
  private readonly api = inject(AdminApiClient);
  private readonly activeSubs = new Map<string, Subscription>();

  readonly activeTab = signal<AdminConsoleTab>('overview');
  readonly overviewState = signal<AsyncState<AdminOverviewResponse>>({ status: 'idle' });
  readonly usersState = signal<AsyncState<AdminUsersResponse>>({ status: 'idle' });
  readonly databaseState = signal<AsyncState<AdminDatabaseSummaryResponse>>({ status: 'idle' });
  readonly redisState = signal<AsyncState<AdminRedisSummaryResponse>>({ status: 'idle' });
  readonly kafkaState = signal<AsyncState<AdminKafkaSummaryResponse>>({ status: 'idle' });
  readonly telemetryState = signal<AsyncState<AdminTelemetryResponse>>({ status: 'idle' });

  readonly usersSearch = signal('');
  readonly usersRoleFilter = signal<AccountRole | 'ALL'>('ALL');
  readonly usersVerifiedFilter = signal<'all' | 'true' | 'false'>('all');
  readonly usersOffset = signal(0);

  readonly outboxStatusFilter = signal<AdminOutboxStatusFilter>('ALL');
  readonly outboxOffset = signal(0);
  readonly auditOffset = signal(0);
  readonly pendingOutboxRetryId = signal<string | null>(null);
  readonly retryingOutboxId = signal<string | null>(null);

  readonly redisPrefix = signal<AdminRedisQuery['prefix']>('world:');
  readonly purgePrefix = signal<AdminRedisPurgeablePrefix>('world:presence:');
  readonly confirmingPurge = signal(false);
  readonly purgingRedis = signal(false);

  readonly mutationMessage = signal<string | null>(null);
  readonly mutationError = signal<string | null>(null);

  selectTab(tab: AdminConsoleTab): void {
    this.activeTab.set(tab);
    this.mutationMessage.set(null);
    this.mutationError.set(null);
    this.loadTab(tab);
  }

  refreshActiveTab(): void {
    this.loadTab(this.activeTab());
  }

  loadTab(tab: AdminConsoleTab): void {
    switch (tab) {
      case 'overview':
        this.loadState('overview', this.overviewState, () => this.api.getOverview());
        break;
      case 'users':
        this.loadUsers();
        break;
      case 'database':
        this.loadDatabase();
        break;
      case 'redis':
        this.loadRedis();
        break;
      case 'kafka':
        this.loadState('kafka', this.kafkaState, () => this.api.getKafkaSummary());
        break;
      case 'telemetry':
        this.loadState('telemetry', this.telemetryState, () => this.api.getTelemetry());
        break;
    }
  }

  applyUsersFilter(params: {
    readonly q: string;
    readonly role: AccountRole | 'ALL';
    readonly verified: 'all' | 'true' | 'false';
  }): void {
    this.usersSearch.set(params.q.trim());
    this.usersRoleFilter.set(params.role);
    this.usersVerifiedFilter.set(params.verified);
    this.usersOffset.set(0);
    this.loadUsers();
  }

  paginateUsers(delta: -1 | 1): void {
    this.usersOffset.update((prev) => Math.max(0, prev + delta * PAGE_LIMIT));
    this.loadUsers();
  }

  applyOutboxFilter(status: AdminOutboxStatusFilter): void {
    this.outboxStatusFilter.set(status);
    this.outboxOffset.set(0);
    this.loadDatabase();
  }

  paginateOutbox(delta: -1 | 1): void {
    this.outboxOffset.update((prev) => Math.max(0, prev + delta * PAGE_LIMIT));
    this.loadDatabase();
  }

  paginateAudit(delta: -1 | 1): void {
    this.auditOffset.update((prev) => Math.max(0, prev + delta * PAGE_LIMIT));
    this.loadDatabase();
  }

  requestOutboxRetry(eventId: string): void {
    this.pendingOutboxRetryId.set(eventId);
    this.mutationError.set(null);
  }

  cancelOutboxRetry(): void {
    this.pendingOutboxRetryId.set(null);
  }

  confirmOutboxRetry(eventId: string): void {
    if (this.retryingOutboxId()) {
      return;
    }
    this.retryingOutboxId.set(eventId);
    this.mutationMessage.set(null);
    this.mutationError.set(null);
    const sub = this.api.retryOutboxEvent(eventId).subscribe({
      next: () => {
        this.retryingOutboxId.set(null);
        this.pendingOutboxRetryId.set(null);
        this.mutationMessage.set('Evento Outbox reenfileirado como PENDING.');
        this.loadDatabase();
      },
      error: (err: unknown) => {
        this.retryingOutboxId.set(null);
        this.mutationError.set(
          extractApiErrorMessage(err, 'Não foi possível reenfileirar o evento Outbox.'),
        );
      },
    });
    this.trackSubscription('retryOutbox', sub);
  }

  selectRedisPrefix(prefix: AdminRedisQuery['prefix']): void {
    this.redisPrefix.set(prefix);
    this.loadRedis();
  }

  selectPurgePrefix(prefix: AdminRedisPurgeablePrefix): void {
    this.purgePrefix.set(prefix);
    this.confirmingPurge.set(false);
  }

  requestRedisPurge(): void {
    this.confirmingPurge.set(true);
    this.mutationError.set(null);
  }

  cancelRedisPurge(): void {
    this.confirmingPurge.set(false);
  }

  confirmRedisPurge(): void {
    if (this.purgingRedis()) {
      return;
    }
    this.purgingRedis.set(true);
    this.mutationMessage.set(null);
    this.mutationError.set(null);
    const prefix = this.purgePrefix();
    const sub = this.api.purgeRedisCache({ confirm: true, prefix }).subscribe({
      next: (res) => {
        this.purgingRedis.set(false);
        this.confirmingPurge.set(false);
        this.mutationMessage.set(`${res.unlinkedCount} chave(s) removidas em ${res.prefix}.`);
        this.loadRedis();
      },
      error: (err: unknown) => {
        this.purgingRedis.set(false);
        this.mutationError.set(
          extractApiErrorMessage(err, 'Não foi possível invalidar o namespace de cache.'),
        );
      },
    });
    this.trackSubscription('purgeRedis', sub);
  }

  ngOnDestroy(): void {
    for (const sub of this.activeSubs.values()) {
      sub.unsubscribe();
    }
    this.activeSubs.clear();
  }

  private loadUsers(): void {
    const role = this.usersRoleFilter();
    this.loadState('users', this.usersState, () =>
      this.api.listUsers({
        limit: PAGE_LIMIT,
        offset: this.usersOffset(),
        q: this.usersSearch() || undefined,
        role: role === 'ALL' ? undefined : role,
        verified: this.usersVerifiedFilter(),
      }),
    );
  }

  private loadDatabase(): void {
    this.loadState('database', this.databaseState, () =>
      this.api.getDatabaseSummary({
        outboxStatus: this.outboxStatusFilter(),
        limit: PAGE_LIMIT,
        offset: this.outboxOffset(),
        auditOffset: this.auditOffset(),
      }),
    );
  }

  private loadRedis(): void {
    this.loadState('redis', this.redisState, () =>
      this.api.getRedisSummary({ prefix: this.redisPrefix(), limit: 25 }),
    );
  }

  private loadState<T>(
    key: string,
    target: ReturnType<typeof signal<AsyncState<T>>>,
    loader: () => Observable<T>,
  ): void {
    target.set({ status: 'loading' });
    const sub = loader().subscribe({
      next: (data) => target.set({ status: 'success', data }),
      error: (err: unknown) => {
        target.set({
          status: 'error',
          error: {
            code: 'ADMIN_FETCH_FAILED',
            message: extractApiErrorMessage(err, 'Falha ao consultar dados administrativos.'),
            retryable: true,
          },
        });
      },
    });
    this.trackSubscription(key, sub);
  }

  private trackSubscription(key: string, sub: Subscription): void {
    this.activeSubs.get(key)?.unsubscribe();
    this.activeSubs.set(key, sub);
  }
}
