import {
  type SwitchStorage,
  type TabSwitchSpec,
  readTabSwitch,
} from '../../../core/engine-ports/tab-switch.util';

/**
 * Modo vista (`?visual=vista` liga, `?visual=normal` desliga): outro acabamento para ver a paisagem
 * voando, com profundidade azul em camadas, sombra das árvores no chão, copas 3D até o horizonte e
 * paleta curta. Sem o parâmetro nenhum shader, luz ou malha muda. Só no WebGL2, o motor padrão.
 */
const VISTA_SWITCH: TabSwitchSpec = {
  param: 'visual',
  value: 'vista',
  storageKey: 'covenant.visual-vista',
};

/** A aba lembra da escolha: entrar na conta ou voltar pelo menu abre o mundo sem o parâmetro. */
export function readVistaSwitch(search?: string, storage?: SwitchStorage | null): boolean {
  return readTabSwitch(VISTA_SWITCH, search, storage);
}

/** Lido uma vez ao abrir a página: os shaders são montados na carga dos módulos. */
export const VISTA_ENABLED = readVistaSwitch();
