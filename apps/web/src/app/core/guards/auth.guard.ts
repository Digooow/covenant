import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { PLATFORM_MODULES } from '@covenant/shared';
import { AuthStore } from '../stores/auth.store';

const SAFE_INTERNAL_ROUTE = /^\/[a-zA-Z0-9/_-]*$/;

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthStore);
  if (auth.canAccessProtectedFeatures()) {
    return true;
  }

  const router = inject(Router);
  const safeTarget = SAFE_INTERNAL_ROUTE.test(state.url) ? state.url : undefined;
  const matchedModule = PLATFORM_MODULES.find((mod) => mod.route === safeTarget);

  auth.requestAccountAccess(
    matchedModule ? `${matchedModule.label} (Conta Covenant)` : 'Área Exclusiva Covenant',
    matchedModule?.summary ??
      'Este módulo sincroniza progresso em nuvem e sessões em tempo real para contas autenticadas.',
    safeTarget,
  );

  return router.navigated ? false : router.createUrlTree(['/']);
};
