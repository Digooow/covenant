import { effect, inject, untracked } from '@angular/core';
import { AuthStore } from './auth.store';

/**
 * Roda `reset` quando a conta autenticada sai (logout, sessão expirada, volta
 * para `MFA_PENDING`) ou é trocada por outra. Stores `providedIn: 'root'` vivem
 * enquanto a aba existir; sem esse gancho, dados privados da conta anterior
 * (segredo TOTP, sessões, rascunhos, threads) ficam em memória para quem entrar
 * depois no mesmo navegador.
 *
 * Só reage a uma conta que existia e mudou: um visitante que nunca entrou não
 * perde o que carregou. Chame em contexto de injeção (construtor ou campo).
 */
export function resetOnAccountChange(reset: () => void): void {
  const auth = inject(AuthStore);
  let previousAccountId: string | null = null;
  effect(() => {
    const accountId = auth.isAuthenticated() ? (auth.account()?.id ?? null) : null;
    if (previousAccountId !== null && accountId !== previousAccountId) {
      untracked(reset);
    }
    previousAccountId = accountId;
  });
}
