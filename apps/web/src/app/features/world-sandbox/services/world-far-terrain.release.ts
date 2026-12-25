import type { FarTerrainRing } from './world-far-terrain.ring';

/**
 * O que saiu de um anel some quando o anel de fora (que passa a cobrir a área) assentou, quando o
 * tile de fora que cobre a área dele ganhou malha, ou depois de alguns segundos. Voando o anel de
 * fora nunca assenta, então só a primeira regra deixava centenas de malhas velhas na tela.
 */
export function releaseRetiredFarTiles(rings: readonly FarTerrainRing[]): void {
  const applied = rings.map((ring) => ring.appliedKeys.splice(0));
  rings.forEach((ring, index) => {
    const outer = rings[index + 1];
    if (!outer || outer.isSettled()) {
      ring.retired.release();
      return;
    }
    for (const key of applied[index + 1] ?? []) {
      ring.retired.releaseWithin(key, outer.tileChunks, ring.tileChunks);
    }
    ring.retired.releaseExpired();
  });
}
