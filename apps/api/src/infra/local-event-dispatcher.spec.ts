import { LocalEventDispatcher } from './local-event-dispatcher';

describe('LocalEventDispatcher', () => {
  it('entrega a mensagem ao consumidor registrado no tópico', async () => {
    const dispatcher = new LocalEventDispatcher();
    const handler = jest.fn().mockResolvedValue(undefined);
    dispatcher.register('covenant.alpha.v1', handler);

    await dispatcher.dispatch('covenant.alpha.v1', '{"ok":true}');

    expect(handler).toHaveBeenCalledWith('{"ok":true}');
    expect(dispatcher.hasHandler('covenant.alpha.v1')).toBe(true);
    expect(dispatcher.hasHandler('covenant.beta.v1')).toBe(false);
  });

  it('recusa um segundo consumidor no mesmo tópico', () => {
    const dispatcher = new LocalEventDispatcher();
    dispatcher.register('covenant.alpha.v1', jest.fn());

    expect(() => dispatcher.register('covenant.alpha.v1', jest.fn())).toThrow(
      'Consumidor local já registrado para covenant.alpha.v1',
    );
  });

  it('lança sem consumidor e propaga o erro do consumidor, para o outbox tentar de novo', async () => {
    const dispatcher = new LocalEventDispatcher();
    await expect(dispatcher.dispatch('covenant.beta.v1', '{}')).rejects.toThrow(
      'Nenhum consumidor local registrado para covenant.beta.v1',
    );

    dispatcher.register('covenant.beta.v1', () =>
      Promise.reject(new Error('Resend fora do ar')),
    );
    await expect(dispatcher.dispatch('covenant.beta.v1', '{}')).rejects.toThrow(
      'Resend fora do ar',
    );
  });
});
