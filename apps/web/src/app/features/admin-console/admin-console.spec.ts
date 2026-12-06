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
});
