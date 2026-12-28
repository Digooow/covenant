/**
 * Região de teste com objetos fixos: liga com `?regiao=fixa` e desliga com qualquer outro valor
 * (`?regiao=normal`). A escolha fica guardada só nesta aba, porque entrar na conta ou voltar pelo
 * menu abre `/mundo/explorar` sem o parâmetro, e o jogador perdia a região sem perceber.
 */
const REGION_PARAM = { NAME: 'regiao', VALUE: 'fixa' } as const;
const REGION_STORAGE_KEY = 'covenant.regiao-fixa';

type SwitchStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** O navegador pode bloquear o armazenamento: aí vale só o que está no endereço. */
function tabStorage(): SwitchStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch (error) {
    console.info('[FixedRegion] Sem armazenamento da aba; vale só o endereço.', error);
    return null;
  }
}

export function readFixedRegionSwitch(
  search: string | undefined = globalThis.location?.search,
  storage: SwitchStorage | null = tabStorage(),
): boolean {
  const asked = new URLSearchParams(search ?? '').get(REGION_PARAM.NAME);
  if (asked === null) return storage?.getItem(REGION_STORAGE_KEY) === REGION_PARAM.VALUE;
  const enabled = asked === REGION_PARAM.VALUE;
  if (enabled) storage?.setItem(REGION_STORAGE_KEY, REGION_PARAM.VALUE);
  else storage?.removeItem(REGION_STORAGE_KEY);
  return enabled;
}
