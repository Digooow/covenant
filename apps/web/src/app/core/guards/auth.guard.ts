import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { PLATFORM_MODULES, SAFE_INTERNAL_ROUTE_PATTERN } from '@covenant/shared';
import { AuthStore } from '../stores/auth.store';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthStore);
  if (auth.canAccessProtectedFeatures()) {
    return true;
  }

  const router = inject(Router);
  const safeTarget = SAFE_INTERNAL_ROUTE_PATTERN.test(state.url) ? state.url : undefined;
  const matchedModule = PLATFORM_MODULES.find((mod) => mod.route === safeTarget);

  auth.requestAccountAccess(
    matchedModule ? `${matchedModule.label} (Conta Covenant)` : 'Área Exclusiva Covenant',
    matchedModule?.summary ??
      'Este módulo sincroniza progresso em nuvem e sessões em tempo real para contas autenticadas.',
    safeTarget,
  );

  return router.navigated ? false : router.createUrlTree(['/']);
};
