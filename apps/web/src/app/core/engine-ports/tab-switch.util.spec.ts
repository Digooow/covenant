import { describe, expect, it } from 'vitest';
import { type SwitchStorage, type TabSwitchSpec, readTabSwitch } from './tab-switch.util';

const SPEC: TabSwitchSpec = { param: 'desenho', value: 'placa', storageKey: 'chave' };

function memory(initial?: string): SwitchStorage & { readonly saved: Map<string, string> } {
  const saved = new Map<string, string>(initial === undefined ? [] : [['chave', initial]]);
  return {
    saved,
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
    removeItem: (key: string) => {
      saved.delete(key);
    },
  } as SwitchStorage & { readonly saved: Map<string, string> };
}

describe('readTabSwitch', () => {
  it('liga pela barra de endereço e a aba lembra', () => {
    const storage = memory();
    expect(readTabSwitch(SPEC, '?desenho=placa', storage)).toBe(true);
    expect(readTabSwitch(SPEC, '', storage)).toBe(true);
  });

  it('desliga com outro valor e esquece', () => {
    const storage = memory();
    readTabSwitch(SPEC, '?desenho=placa', storage);
    expect(readTabSwitch(SPEC, '?desenho=normal', storage)).toBe(false);
    expect(readTabSwitch(SPEC, '', storage)).toBe(false);
  });

  it('nasce desligada e aceita ficar sem memória', () => {
    expect(readTabSwitch(SPEC, '', memory())).toBe(false);
    expect(readTabSwitch(SPEC, '?desenho=placa', null)).toBe(true);
    expect(readTabSwitch(SPEC, undefined, null)).toBe(false);
  });
});
