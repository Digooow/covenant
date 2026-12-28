/**
 * Chave de teste ligada pelo endereço (`?nome=valor`) e desligada com qualquer outro valor. A
 * escolha fica guardada só nesta aba, porque entrar na conta ou voltar pelo menu abre
 * `/mundo/explorar` sem o parâmetro, e o jogador perdia o teste sem perceber.
 */
export interface TabSwitchSpec {
  readonly param: string;
  readonly value: string;
  readonly storageKey: string;
}

export type SwitchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** O navegador pode bloquear o armazenamento: aí vale só o que está no endereço. */
function tabStorage(): SwitchStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch (error) {
    console.info('[TabSwitch] Sem armazenamento da aba; vale só o endereço.', error);
    return null;
  }
}

export function readTabSwitch(
  spec: TabSwitchSpec,
  search: string | undefined = globalThis.location?.search,
  storage: SwitchStorage | null = tabStorage(),
): boolean {
  const asked = new URLSearchParams(search ?? '').get(spec.param);
  if (asked === null) return storage?.getItem(spec.storageKey) === spec.value;
  const enabled = asked === spec.value;
  if (enabled) storage?.setItem(spec.storageKey, spec.value);
  else storage?.removeItem(spec.storageKey);
  return enabled;
}
