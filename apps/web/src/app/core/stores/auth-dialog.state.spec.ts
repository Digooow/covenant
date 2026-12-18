import { describe, expect, it } from 'vitest';
import { AuthDialogState } from './auth-dialog.state';

describe('AuthDialogState', () => {
  it('lets only one mutation run at a time and records its outcome', () => {
    const dialog = new AuthDialogState();
    expect(dialog.beginSubmitting()).toBe(true);
    expect(dialog.beginSubmitting()).toBe(false);
    dialog.fail('Senha incorreta.');
    expect(dialog.mutationState()).toEqual({ status: 'error', message: 'Senha incorreta.' });
    expect(dialog.beginSubmitting()).toBe(true);
    dialog.succeed('Código enviado.');
    expect(dialog.mutationState()).toEqual({ status: 'success', message: 'Código enviado.' });
  });

  it('clears only finished feedback, never a mutation in flight', () => {
    const dialog = new AuthDialogState();
    dialog.beginSubmitting();
    dialog.clearFeedback();
    expect(dialog.mutationState().status).toBe('submitting');
    dialog.fail('Erro.');
    dialog.clearFeedback();
    expect(dialog.mutationState().status).toBe('idle');
  });

  it('opens the access prompt with its target route and resets the mutation', () => {
    const dialog = new AuthDialogState();
    dialog.fail('antigo');
    dialog.requestAccess('Entrar', 'Faça login', '/personagem', 'login');
    expect(dialog.mutationState().status).toBe('idle');
    expect(dialog.targetRoute()).toBe('/personagem');
    expect(dialog.visitorPrompt()?.initialMode).toBe('login');
    dialog.dismissPrompt();
    expect(dialog.visitorPrompt()).toBeNull();
    expect(dialog.targetRoute()).toBeUndefined();
  });

  it('queues security feedback once and opens the security modal', () => {
    const dialog = new AuthDialogState();
    const feedback = { tone: 'success', message: 'Google vinculado.' } as never;
    dialog.queueSecurityFeedback(feedback);
    expect(dialog.securityModalOpen()).toBe(true);
    expect(dialog.consumeSecurityFeedback()).toBe(feedback);
    expect(dialog.consumeSecurityFeedback()).toBeNull();
  });

  it('closes the prompt and the security modal on reset', () => {
    const dialog = new AuthDialogState();
    dialog.requestAccess('Entrar', 'Faça login');
    dialog.openSecurity();
    dialog.reset();
    expect(dialog.visitorPrompt()).toBeNull();
    expect(dialog.securityModalOpen()).toBe(false);
  });
});
