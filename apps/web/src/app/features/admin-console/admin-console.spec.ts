import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { adminGuard } from '../../core/guards/admin.guard';
import { AuthStore } from '../../core/stores/auth.store';
import {
  createAccountFixture,
  flushInitialRequests,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { AdminConsolePageComponent } from './admin-console-page.component';
import { AdminConsoleStore } from './services/admin-console.store';

describe('AdminConsole & adminGuard (MEL-09)', () => {
  beforeEach(async () => {
    resetBrowserPreferencesState();
    await TestBed.configureTestingModule({
      imports: [AdminConsolePageComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('redirects non-ADMIN accounts away from /admin', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    const router = TestBed.inject(Router);
    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'PLAYER' }),
    });

    const denied = TestBed.runInInjectionContext(() =>
      adminGuard({} as never, { url: '/admin' } as never),
    );
    expect(router.serializeUrl(denied as ReturnType<Router['createUrlTree']>)).toBe('/inicio');

    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'ADMIN', mfaEnabled: true }),
    });
    const allowed = TestBed.runInInjectionContext(() =>
      adminGuard({} as never, { url: '/admin' } as never),
    );
    expect(allowed).toBe(true);
  });

  it('renders loading, error with retry, and overview KPIs + tabs in AdminConsolePageComponent', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'ADMIN', mfaEnabled: true }),
    });

    const fixture = TestBed.createComponent(AdminConsolePageComponent);
    fixture.detectChanges();

    const firstReq = httpMock.expectOne('/api/v1/admin/overview');
    expect(fixture.nativeElement.textContent).toContain('Carregando KPIs');

    firstReq.flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();

    const store = fixture.debugElement.injector.get(AdminConsoleStore);
    store.loadTab('overview');
    fixture.detectChanges();
    httpMock.expectOne('/api/v1/admin/overview').flush({
      accounts: {
        total: 12,
        verified: 10,
        mfaEnabled: 5,
        privileged: 1,
        new24h: 2,
        new7d: 4,
        new30d: 12,
      },
      charactersTotal: 15,
      booksTotal: 3,
      devkitThreadsTotal: 6,
      outbox: { pending: 0, published: 22, failed: 1 },
      redis: { available: true, usedMemoryHuman: '2M', dbSize: 18 },
      kafka: { available: true, topicsCount: 4, totalLag: 0 },
      apiUptimeSec: 45,
      error5xxCount: 0,
      dailySignups: [{ day: '2026-12-05', count: 2 }],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('12');
    expect(fixture.nativeElement.textContent).toContain('2M');

    store.selectTab('users');
    fixture.detectChanges();
    httpMock
      .expectOne((req) => req.url === '/api/v1/admin/users')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nenhuma conta encontrada');
    httpMock.verify();
  });

  it('paginates Outbox events and lets admins recover from an empty page beyond offset 0', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthStore);
    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'ADMIN', mfaEnabled: true }),
    });

    const fixture = TestBed.createComponent(AdminConsolePageComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/v1/admin/overview').flush({
      accounts: {
        total: 1,
        verified: 1,
        mfaEnabled: 1,
        privileged: 1,
        new24h: 1,
        new7d: 1,
        new30d: 1,
      },
      charactersTotal: 0,
      booksTotal: 0,
      devkitThreadsTotal: 0,
      outbox: { pending: 25, published: 0, failed: 0 },
      redis: { available: true, usedMemoryHuman: '1M', dbSize: 1 },
      kafka: { available: true, topicsCount: 1, totalLag: 0 },
      apiUptimeSec: 10,
      error5xxCount: 0,
      dailySignups: [],
    });

    const store = fixture.debugElement.injector.get(AdminConsoleStore);
    store.selectTab('database');
    fixture.detectChanges();

    const makeItem = (idx: number) => ({
      id: `550e8400-e29b-41d4-a716-4466554400${String(idx).padStart(2, '0')}`,
      aggregateType: 'Account',
      aggregateId: `agg-${idx}`,
      eventType: 'account.registered',
      status: 'PENDING',
      retryCount: 0,
      lastError: null,
      createdAt: '2026-12-22T00:00:00.000Z',
      processedAt: null,
    });

    const firstDbReq = httpMock.expectOne((req) => req.url === '/api/v1/admin/database/summary');
    expect(firstDbReq.request.params.get('offset')).toBe('0');
    firstDbReq.flush({
      tables: [{ table: 'OutboxEvent', rows: 25 }],
      outboxItems: Array.from({ length: 20 }, (_, i) => makeItem(i)),
      outboxTotal: 25,
      auditLogs: [],
      auditTotal: 0,
      auditOffset: 0,
      limit: 20,
      offset: 0,
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Fila Transactional Outbox (25)');
    expect(fixture.nativeElement.textContent).toContain('Exibindo 1–20 de 25');

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.admin-pager button'),
    ) as HTMLButtonElement[];
    const prevBtn = buttons.find((btn) => btn.textContent?.trim() === 'Anterior');
    const nextBtn = buttons.find((btn) => btn.textContent?.trim() === 'Próxima');
    expect(prevBtn?.disabled).toBe(true);
    expect(nextBtn?.disabled).toBe(false);

    nextBtn?.click();
    fixture.detectChanges();

    const secondDbReq = httpMock.expectOne((req) => req.url === '/api/v1/admin/database/summary');
    expect(secondDbReq.request.params.get('offset')).toBe('20');
    secondDbReq.flush({
      tables: [{ table: 'OutboxEvent', rows: 25 }],
      outboxItems: [],
      outboxTotal: 20,
      auditLogs: [],
      auditTotal: 0,
      auditOffset: 0,
      limit: 20,
      offset: 20,
    });
    fixture.detectChanges();

    const backBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (btn) => (btn as HTMLButtonElement).textContent?.trim() === 'Voltar para página anterior',
    ) as HTMLButtonElement | undefined;
    expect(backBtn).toBeDefined();
    backBtn?.click();
    fixture.detectChanges();

    const thirdDbReq = httpMock.expectOne((req) => req.url === '/api/v1/admin/database/summary');
    expect(thirdDbReq.request.params.get('offset')).toBe('0');
    thirdDbReq.flush({
      tables: [{ table: 'OutboxEvent', rows: 20 }],
      outboxItems: [],
      outboxTotal: 0,
      auditLogs: [],
      auditTotal: 0,
      auditOffset: 0,
      limit: 20,
      offset: 0,
    });
    httpMock.verify();
  });
});
