import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { type CanActivateFn, Router, type UrlTree } from '@angular/router';
import { PLATFORM_MODULES } from '@covenant/shared';
import { filter, map, take } from 'rxjs';
import { AuthStore } from '../stores/auth.store';

const SAFE_INTERNAL_ROUTE = /^\/[a-zA-Z0-9/_-]*$/;

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthStore);
  const router = inject(Router);
  const decide = (): boolean | UrlTree => resolveAccess(auth, router, state.url);

  if (!auth.canAccessProtectedFeatures() && auth.sessionRestoring()) {
    return toObservable(auth.sessionRestoring).pipe(
      filter((restoring) => !restoring),
      take(1),
      map(decide),
    );
  }
  return decide();
};

function resolveAccess(auth: AuthStore, router: Router, url: string): boolean | UrlTree {
  if (auth.canAccessProtectedFeatures()) {
    return true;
  }

  const safeTarget = SAFE_INTERNAL_ROUTE.test(url) ? url : undefined;
  const matchedModule = PLATFORM_MODULES.find((mod) => mod.route === safeTarget);

  auth.requestAccountAccess(
    matchedModule ? `${matchedModule.label} (Conta Covenant)` : 'Área Exclusiva Covenant',
    matchedModule?.summary ??
      'Este módulo sincroniza progresso em nuvem e sessões em tempo real para contas autenticadas.',
    safeTarget,
  );

  return router.navigated ? false : router.createUrlTree(['/']);
}
