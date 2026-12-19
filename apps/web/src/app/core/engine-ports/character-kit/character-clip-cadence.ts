import type { CharacterKitClip } from '@covenant/shared';

/** Clipes de ciclo de passos: o ritmo deles acompanha a velocidade real do personagem. */
export type LocomotionCycleClip = 'walk' | 'run' | 'sprint';

export interface ClipCadence {
  /** Velocidade (m/s) em que o pé de apoio não desliza com o clipe tocando a 1x. */
  readonly naturalMps: number;
  /** Quantos ciclos completos (dois passos) cabem no clipe. */
  readonly cycles: number;
  /** Fase do ciclo (0 a 1) em que o pé esquerdo está no alto. */
  readonly leftLiftPhase: number;
}

export type ClipCadenceTable = Readonly<Record<LocomotionCycleClip, ClipCadence>>;

/**
 * Medido por cinemática direta nos GLBs (caminho do pé de apoio por ciclo / duração).
 * Corpo do kit: `chr_kit_animations_base.glb`.
 */
export const KIT_CLIP_CADENCE: ClipCadenceTable = {
  walk: { naturalMps: 0.85, cycles: 1, leftLiftPhase: 0.75 },
  run: { naturalMps: 2.6, cycles: 1, leftLiftPhase: 0.64 },
  sprint: { naturalMps: 3.6, cycles: 1, leftLiftPhase: 0.5 },
};

/**
 * Herói do Tripo com rig próprio (`chr_heroi_aventureiro-a.glb`): `walk` nativo do Tripo tem
 * dois ciclos em 2,33 s; `run` e `sprint` vieram do kit por retarget, com passada um pouco menor.
 */
export const TRIPO_OWN_RIG_CLIP_CADENCE: ClipCadenceTable = {
  walk: { naturalMps: 1.2, cycles: 2, leftLiftPhase: 0.43 },
  run: { naturalMps: 2.5, cycles: 1, leftLiftPhase: 0.64 },
  sprint: { naturalMps: 3.1, cycles: 1, leftLiftPhase: 0.5 },
};

export function isLocomotionCycleClip(clip: CharacterKitClip): clip is LocomotionCycleClip {
  return clip === 'walk' || clip === 'run' || clip === 'sprint';
}

function fraction(value: number): number {
  return value - Math.floor(value);
}

/**
 * Ponto (0 a 1) do clipe de destino com o mesmo pé no ar que o clipe de origem, para a troca
 * andar/correr/super corrida não reiniciar a passada no meio do passo.
 */
export function phaseMatchedProgress(
  from: ClipCadence,
  fromProgress: number,
  to: ClipCadence,
): number {
  const cycleProgress = fraction(fraction(fromProgress) * from.cycles);
  const phase = fraction(cycleProgress - from.leftLiftPhase);
  return fraction(phase + to.leftLiftPhase) / to.cycles;
}
