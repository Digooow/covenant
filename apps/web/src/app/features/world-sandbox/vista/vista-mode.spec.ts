import { afterEach, describe, expect, it } from 'vitest';
import { VISTA_ENABLED, readVistaSwitch } from './vista-mode';

describe('modo vista', () => {
  afterEach(() => sessionStorage.clear());

  it('só liga com o valor exato do parâmetro', () => {
    expect(readVistaSwitch('?visual=vista&clima=clear', null)).toBe(true);
    expect(readVistaSwitch('?visual=outro', null)).toBe(false);
    expect(readVistaSwitch('', null)).toBe(false);
  });

  it('continua ligado quando o endereço perde o parâmetro e desliga com ?visual=normal', () => {
    readVistaSwitch('?visual=vista');
    expect(readVistaSwitch('')).toBe(true);
    expect(readVistaSwitch('?visual=normal')).toBe(false);
    expect(readVistaSwitch('')).toBe(false);
  });

  it('fica desligado quando a página abre sem o parâmetro', () => {
    expect(VISTA_ENABLED).toBe(false);
  });
});
