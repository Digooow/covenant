import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AUTH_ACCESS_POLICY } from '../config/auth-access-policy';
import { AuthStore } from '../stores/auth.store';
import {
  UNUSED_HOLOGRAM_MOUNTER_PROVIDER,
  UNUSED_WORLD_MOUNTER_PROVIDER,
  createAccountFixture,
  flushInitialRequests,
  resetBrowserPreferencesState,
} from '../../testing/test-fixtures.spec-helper';
import { bookModeratorGuard, devkitGuard } from './admin.guard';

async function setupShellWithPolicy(unlockGameFeaturesWithoutLogin: boolean) {
  resetBrowserPreferencesState();
  await TestBed.configureTestingModule({
    imports: [App],
    providers: [
      provideRouter(routes),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AUTH_ACCESS_POLICY, useValue: { unlockGameFeaturesWithoutLogin } },
      UNUSED_HOLOGRAM_MOUNTER_PROVIDER,
      UNUSED_WORLD_MOUNTER_PROVIDER,
    ],
  }).compileComponents();

  const router = TestBed.inject(Router);
  const httpMock = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(App);
  fixture.detectChanges();
  flushInitialRequests(httpMock);
  return { router, httpMock, fixture, compiled: fixture.nativeElement as HTMLElement };
}

describe('Shell footer visibility and Devkit dev/admin gating', () => {
  afterEach(() => {
    resetBrowserPreferencesState();
  });

  it('shows footer only on / and hides footer + privacy banner on /inicio and /mundo/explorar', async () => {
    const { router, httpMock, fixture, compiled } = await setupShellWithPolicy(false);

    await router.navigateByUrl('/');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(compiled.querySelector('.app-footer')).not.toBeNull();
    expect(compiled.querySelector('.privacy-banner')).not.toBeNull();

    for (const route of ['/inicio', '/personagem']) {
      await router.navigateByUrl(route);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(router.url).toBe(route);
      expect(compiled.querySelector('.app-footer')).toBeNull();
    }
    expect(compiled.querySelector('.privacy-banner')).toBeNull();

    const auth = TestBed.inject(AuthStore);
    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'PLAYER' }),
    });
    httpMock
      .match((req) => req.url.startsWith('/api/v1/characters'))
      .forEach((req) => req.flush({ items: [], total: 0, limit: 20, offset: 0 }));

    await router.navigateByUrl('/mundo/explorar');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(router.url).toBe('/mundo/explorar');
    expect(compiled.querySelector('.app-footer')).toBeNull();
    expect(compiled.querySelector('.privacy-banner')).toBeNull();
  });

  it('hides Devkit IA links for visitors/PLAYER and shows them for ADMIN', async () => {
    const { router, httpMock, fixture, compiled } = await setupShellWithPolicy(false);
    const auth = TestBed.inject(AuthStore);

    await router.navigateByUrl('/inicio');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(compiled.textContent).not.toContain('Devkit IA');

    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'PLAYER' }),
    });
    httpMock
      .match((req) => req.url.startsWith('/api/v1/characters'))
      .forEach((req) => req.flush({ items: [], total: 0, limit: 20, offset: 0 }));
    fixture.detectChanges();
    expect(compiled.textContent).not.toContain('Devkit IA');

    const denied = TestBed.runInInjectionContext(() =>
      devkitGuard({} as never, { url: '/devkit' } as never),
    );
    expect(router.serializeUrl(denied as ReturnType<Router['createUrlTree']>)).toBe('/inicio');

    void auth.restoreSession();
    flushInitialRequests(httpMock, {
      authenticated: true,
      account: createAccountFixture({ role: 'ADMIN' }),
    });
    fixture.detectChanges();
    expect(compiled.textContent).toContain('Devkit IA');
    expect(
      TestBed.runInInjectionContext(() => devkitGuard({} as never, { url: '/devkit' } as never)),
    ).toBe(true);
  });

  it('allows bookModeratorGuard only for MODERATOR and ADMIN roles', async () => {
    const { router, httpMock } = await setupShellWithPolicy(false);
    const auth = TestBed.inject(AuthStore);

    for (const [role, expected] of [
      ['PLAYER', '/inicio'],
      ['MODERATOR', true],
      ['ADMIN', true],
    ] as const) {
      void auth.restoreSession();
      flushInitialRequests(httpMock, {
        authenticated: true,
        account: createAccountFixture({ role }),
      });
      httpMock
        .match((req) => req.url.startsWith('/api/v1/characters'))
        .forEach((req) => req.flush({ items: [], total: 0, limit: 20, offset: 0 }));

      const result = TestBed.runInInjectionContext(() =>
        bookModeratorGuard({} as never, { url: '/biblioteca/moderacao' } as never),
      );
      if (expected === true) {
        expect(result).toBe(true);
      } else {
        expect(router.serializeUrl(result as ReturnType<Router['createUrlTree']>)).toBe(expected);
      }
    }
  });

  it('unlocks Devkit IA in topbar and modules menu when dev policy is active', async () => {
    const { router, fixture, compiled } = await setupShellWithPolicy(true);

    await router.navigateByUrl('/inicio');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(compiled.textContent).toContain('Devkit IA');
    expect(compiled.textContent).toContain('Assistente Devkit IA');
  });
});
