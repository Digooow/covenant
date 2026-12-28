import { type SwitchStorage, type TabSwitchSpec, readTabSwitch } from './tab-switch.util';

/** Região de teste com objetos fixos: `?regiao=fixa` liga, `?regiao=normal` desliga. */
const FIXED_REGION_SWITCH: TabSwitchSpec = {
  param: 'regiao',
  value: 'fixa',
  storageKey: 'covenant.regiao-fixa',
};

export function readFixedRegionSwitch(search?: string, storage?: SwitchStorage | null): boolean {
  return readTabSwitch(FIXED_REGION_SWITCH, search, storage);
}
